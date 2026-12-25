package auth

import (
	"context"
	"errors"
	"fmt"
	"hash/fnv"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"

	"account-hub/internal/audit"
	"account-hub/pkg/apperror"
	"account-hub/pkg/httpserver"
	"account-hub/pkg/principal"
	"account-hub/pkg/security"
)

const (
	sessionCookie = "account_session"
	csrfCookie    = "account_csrf"
)

type principalKey string

const sessionKey principalKey = "auth_session"

type attemptBucket struct {
	Key         string
	Count       int
	WindowStart time.Time
}

type attemptLimiter struct {
	mu       sync.Mutex
	buckets  map[string]attemptBucket
	overflow []attemptBucket
	now      func() time.Time
}

type Handler struct {
	service         *Service
	audit           *audit.Repository
	trustedProxies  []netip.Prefix
	accountAttempts attemptLimiter
	ipAttempts      attemptLimiter
}

func NewHandler(service *Service, auditRepository *audit.Repository) *Handler {
	return &Handler{service: service, audit: auditRepository}
}

func (h *Handler) WithTrustedProxies(raw []string) (*Handler, error) {
	prefixes, err := parseTrustedProxies(raw)
	if err != nil {
		return nil, err
	}
	h.trustedProxies = prefixes
	return h, nil
}

func SessionFromContext(ctx context.Context) (Session, bool) {
	session, ok := ctx.Value(sessionKey).(Session)
	return session, ok
}

func (h *Handler) Require(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cookie, err := r.Cookie(sessionCookie)
		if err != nil {
			httpserver.Error(w, r, http.StatusUnauthorized, "AUTH_REQUIRED", "请先登录", nil)
			return
		}
		session, err := h.service.Authenticate(r.Context(), cookie.Value)
		if err != nil {
			if apperror.KindOf(err) == apperror.Unauthenticated {
				clearCookies(w, h.isSecureRequest(r))
				httpserver.Error(w, r, http.StatusUnauthorized, "SESSION_INVALID", "登录已失效", nil)
			} else {
				httpserver.ReportError(w, r, err, "AUTH_UNAVAILABLE", "暂时无法验证登录状态")
			}
			return
		}
		ctx := context.WithValue(r.Context(), sessionKey, session)
		ctx = principal.WithContext(ctx, principal.Identity{Kind: principal.Admin, ID: session.AdminID})
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func (h *Handler) RequireMutation(next http.Handler) http.Handler {
	return h.Require(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		session, _ := SessionFromContext(r.Context())
		csrf, err := r.Cookie(csrfCookie)
		if err != nil || !h.service.VerifyCSRF(session, valueOrEmpty(csrf), r.Header.Get("X-CSRF-Token")) {
			httpserver.Error(w, r, http.StatusForbidden, "CSRF_INVALID", "安全校验失败，请刷新页面后重试", nil)
			return
		}
		next.ServeHTTP(w, r)
	}))
}

func (h *Handler) Login(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if !httpserver.DecodeJSON(w, r, &body) {
		return
	}
	ip := h.clientIP(r)
	accountKey := ip + "|" + security.HashToken(body.Username)
	if h.accountAttempts.rateLimited(accountKey, 5) || h.ipAttempts.rateLimited(ip, 20) {
		_ = h.audit.Log(r.Context(), audit.Entry{Action: "login_rate_limited", TargetKind: "auth", Summary: "登录触发限流", RequestID: httpserver.RequestID(r.Context()), RemoteAddr: ip})
		httpserver.Error(w, r, http.StatusTooManyRequests, "LOGIN_RATE_LIMITED", "登录尝试过于频繁，请稍后重试", nil)
		return
	}
	sessionToken, csrfToken, session, err := h.service.Login(r.Context(), body.Username, body.Password)
	if err != nil {
		if errors.Is(err, ErrInvalidCredentials) {
			h.accountAttempts.recordFailure(accountKey)
			h.ipAttempts.recordFailure(ip)
		}
		_ = h.audit.Log(r.Context(), audit.Entry{Action: "login_failed", TargetKind: "auth", Summary: "管理员登录失败", RequestID: httpserver.RequestID(r.Context()), RemoteAddr: ip})
		if errors.Is(err, ErrInvalidCredentials) {
			httpserver.Error(w, r, http.StatusUnauthorized, "AUTH_INVALID_CREDENTIALS", "用户名或密码错误", nil)
			return
		}
		httpserver.ReportError(w, r, err, "LOGIN_FAILED", "登录失败")
		return
	}
	h.accountAttempts.clearFailures(accountKey)
	setCookies(w, sessionToken, csrfToken, time.UnixMilli(session.ExpiresAt), h.isSecureRequest(r))
	_ = h.audit.Log(r.Context(), audit.Entry{AdminID: session.AdminID, Action: "login", TargetKind: "auth", Summary: "管理员登录", RequestID: httpserver.RequestID(r.Context()), RemoteAddr: ip})
	httpserver.Write(w, http.StatusOK, map[string]any{
		"username": session.Username, "expires_at": session.ExpiresAt,
	}, "登录成功")
}

func remoteHost(address string) string {
	host, _, err := net.SplitHostPort(address)
	if err == nil {
		return host
	}
	return address
}

func parseTrustedProxies(raw []string) ([]netip.Prefix, error) {
	prefixes := make([]netip.Prefix, 0, len(raw))
	for _, entry := range raw {
		entry = strings.TrimSpace(entry)
		if entry == "" {
			continue
		}
		if strings.Contains(entry, "/") {
			prefix, err := netip.ParsePrefix(entry)
			if err != nil {
				return nil, fmt.Errorf("invalid trusted proxy CIDR %q: %w", entry, err)
			}
			if prefix.Addr().Is4In6() {
				if prefix.Bits() < 96 {
					return nil, fmt.Errorf("invalid trusted proxy CIDR %q: IPv4-mapped prefix needs at least 96 bits", entry)
				}
				prefix = netip.PrefixFrom(prefix.Addr().Unmap(), prefix.Bits()-96)
			}
			prefixes = append(prefixes, prefix.Masked())
			continue
		}
		addr, err := netip.ParseAddr(entry)
		if err != nil {
			return nil, fmt.Errorf("invalid trusted proxy IP %q: %w", entry, err)
		}
		addr = addr.Unmap()
		prefixes = append(prefixes, netip.PrefixFrom(addr, addr.BitLen()))
	}
	return prefixes, nil
}

func (h *Handler) isTrustedProxy(addr netip.Addr) bool {
	addr = addr.Unmap()
	for _, prefix := range h.trustedProxies {
		if prefix.Contains(addr) {
			return true
		}
	}
	return false
}

func (h *Handler) clientIP(r *http.Request) string {
	peer := remoteHost(r.RemoteAddr)
	peerAddr, err := netip.ParseAddr(peer)
	if err != nil {
		return peer
	}
	peerAddr = peerAddr.WithZone("").Unmap()
	peer = peerAddr.String()
	if !h.isTrustedProxy(peerAddr) {
		return peer
	}
	// Each trusted proxy must append its observed peer to the chain.
	headers := r.Header.Values("X-Forwarded-For")
	for i := len(headers) - 1; i >= 0; i-- {
		hops := strings.Split(headers[i], ",")
		for j := len(hops) - 1; j >= 0; j-- {
			hop := strings.TrimSpace(hops[j])
			addr, err := netip.ParseAddr(hop)
			if err != nil {
				endpoint, err := netip.ParseAddrPort(hop)
				if err != nil {
					return peer
				}
				addr = endpoint.Addr()
			}
			if addr.Zone() != "" {
				return peer
			}
			if !h.isTrustedProxy(addr) {
				return addr.Unmap().String()
			}
		}
	}
	return peer
}

func (h *Handler) isSecureRequest(r *http.Request) bool {
	if r.TLS != nil {
		return true
	}
	peerAddr, err := netip.ParseAddr(remoteHost(r.RemoteAddr))
	if err != nil || !h.isTrustedProxy(peerAddr.WithZone("").Unmap()) {
		return false
	}
	proto := strings.TrimSpace(strings.Split(r.Header.Get("X-Forwarded-Proto"), ",")[0])
	return strings.EqualFold(proto, "https")
}

func (h *Handler) Logout(w http.ResponseWriter, r *http.Request) {
	session, _ := SessionFromContext(r.Context())
	if err := h.service.Logout(r.Context(), session.IDHash); err != nil {
		httpserver.ReportError(w, r, err, "LOGOUT_FAILED", "服务端会话撤销失败，请重试")
		return
	}
	clearCookies(w, h.isSecureRequest(r))
	_ = h.audit.Log(r.Context(), audit.Entry{AdminID: session.AdminID, Action: "logout", TargetKind: "auth", Summary: "管理员退出", RequestID: httpserver.RequestID(r.Context()), RemoteAddr: h.clientIP(r)})
	httpserver.Write(w, http.StatusOK, nil, "退出成功")
}

func (h *Handler) CurrentSession(w http.ResponseWriter, r *http.Request) {
	session, _ := SessionFromContext(r.Context())
	httpserver.Write(w, http.StatusOK, map[string]any{
		"username": session.Username, "expires_at": session.ExpiresAt,
	}, "查询成功")
}

func (h *Handler) ChangePassword(w http.ResponseWriter, r *http.Request) {
	var body struct {
		CurrentPassword string `json:"current_password"`
		NewPassword     string `json:"new_password"`
		ConfirmPassword string `json:"confirm_password"`
	}
	if !httpserver.DecodeJSON(w, r, &body) {
		return
	}
	session, _ := SessionFromContext(r.Context())
	ctx := audit.WithEntry(r.Context(), audit.Entry{AdminID: session.AdminID, Action: "password_change", TargetKind: "auth", Summary: "修改管理员密码", RequestID: httpserver.RequestID(r.Context()), RemoteAddr: h.clientIP(r)})
	if err := h.service.ChangePassword(ctx, session, body.CurrentPassword, body.NewPassword, body.ConfirmPassword); err != nil {
		switch {
		case errors.Is(err, ErrInvalidCredentials):
			httpserver.Error(w, r, http.StatusUnauthorized, "CURRENT_PASSWORD_INVALID", "当前密码错误", nil)
		default:
			httpserver.ReportError(w, r, err, "PASSWORD_CHANGE_FAILED", "密码修改失败")
		}
		return
	}
	httpserver.Write(w, http.StatusOK, nil, "密码修改成功")
}

func valueOrEmpty(cookie *http.Cookie) string {
	if cookie == nil {
		return ""
	}
	return cookie.Value
}

func setCookies(w http.ResponseWriter, sessionToken, csrfToken string, expires time.Time, secure bool) {
	http.SetCookie(w, &http.Cookie{Name: sessionCookie, Value: sessionToken, Path: "/", HttpOnly: true, Secure: secure, SameSite: http.SameSiteLaxMode, Expires: expires})
	http.SetCookie(w, &http.Cookie{Name: csrfCookie, Value: csrfToken, Path: "/", HttpOnly: false, Secure: secure, SameSite: http.SameSiteLaxMode, Expires: expires})
}

func clearCookies(w http.ResponseWriter, secure bool) {
	expired := time.Unix(0, 0)
	http.SetCookie(w, &http.Cookie{Name: sessionCookie, Value: "", Path: "/", HttpOnly: true, Secure: secure, SameSite: http.SameSiteLaxMode, Expires: expired, MaxAge: -1})
	http.SetCookie(w, &http.Cookie{Name: csrfCookie, Value: "", Path: "/", HttpOnly: false, Secure: secure, SameSite: http.SameSiteLaxMode, Expires: expired, MaxAge: -1})
}

const (
	loginWindow            = 15 * time.Minute
	maxAttemptBuckets      = 1024 // Per limiter.
	fallbackAttemptBuckets = 256  // Bounded overflow slots when active buckets are full.
)

func (l *attemptLimiter) currentTime() time.Time {
	if l.now != nil {
		return l.now()
	}
	return time.Now()
}

func overflowBucketIndex(key string) int {
	h := fnv.New32a()
	_, _ = h.Write([]byte(key))
	return int(h.Sum32() % fallbackAttemptBuckets)
}

func (l *attemptLimiter) rateLimited(key string, limit int) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.currentTime()
	if bucket, ok := l.buckets[key]; ok {
		if now.Sub(bucket.WindowStart) > loginWindow {
			delete(l.buckets, key)
			return false
		}
		return bucket.Count >= limit
	}
	if len(l.overflow) == 0 {
		return false
	}
	idx := overflowBucketIndex(key)
	bucket := l.overflow[idx]
	if bucket.Count == 0 {
		return false
	}
	if now.Sub(bucket.WindowStart) > loginWindow {
		l.overflow[idx] = attemptBucket{}
		return false
	}
	return bucket.Count >= limit
}

func (l *attemptLimiter) recordFailure(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.currentTime()
	if bucket, exists := l.buckets[key]; exists {
		if now.Sub(bucket.WindowStart) > loginWindow {
			bucket = attemptBucket{WindowStart: now}
		}
		bucket.Count++
		l.buckets[key] = bucket
		return
	}
	if len(l.buckets) >= maxAttemptBuckets {
		for k, b := range l.buckets {
			if now.Sub(b.WindowStart) > loginWindow {
				delete(l.buckets, k)
			}
		}
		if len(l.buckets) >= maxAttemptBuckets {
			if l.overflow == nil {
				l.overflow = make([]attemptBucket, fallbackAttemptBuckets)
			}
			idx := overflowBucketIndex(key)
			bucket := l.overflow[idx]
			if bucket.Count == 0 || now.Sub(bucket.WindowStart) > loginWindow {
				bucket = attemptBucket{Key: key, WindowStart: now}
			} else if bucket.Key != key {
				// A collision is shared and cannot be cleared by either key.
				bucket.Key = ""
			}
			bucket.Count++
			l.overflow[idx] = bucket
			return
		}
	}
	bucket := attemptBucket{WindowStart: now}
	if len(l.overflow) > 0 {
		idx := overflowBucketIndex(key)
		if fallback := l.overflow[idx]; fallback.Count > 0 && fallback.Key == key && now.Sub(fallback.WindowStart) <= loginWindow {
			bucket = fallback
		}
	}
	bucket.Count++
	if l.buckets == nil {
		l.buckets = make(map[string]attemptBucket)
	}
	l.buckets[key] = bucket
}

func (l *attemptLimiter) clearFailures(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.buckets, key)
	if len(l.overflow) > 0 {
		idx := overflowBucketIndex(key)
		if l.overflow[idx].Key == key {
			l.overflow[idx] = attemptBucket{}
		}
	}
}
