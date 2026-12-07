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
)

const (
	sessionCookie = "account_session"
	csrfCookie    = "account_csrf"
)

type principalKey string

const sessionKey principalKey = "auth_session"

type attemptBucket struct {
	Count       int
	WindowStart time.Time
}

type Handler struct {
	service        *Service
	audit          *audit.Repository
	trustedProxies []netip.Prefix
	mu             sync.Mutex
	attempts       map[string]attemptBucket
	overflow       [overflowBuckets]attemptBucket
}

func NewHandler(service *Service, auditRepository *audit.Repository) *Handler {
	return &Handler{service: service, audit: auditRepository, attempts: make(map[string]attemptBucket)}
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
				clearCookies(w, r.TLS != nil)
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
	host := h.clientIP(r)
	accountKey := "acct|" + host + "|" + body.Username
	ipKey := "ip|" + host
	if h.rateLimited(accountKey, 5) || h.rateLimited(ipKey, 20) {
		_ = h.audit.Log(r.Context(), audit.Entry{Action: "login_rate_limited", TargetKind: "auth", Summary: "登录触发限流", RequestID: httpserver.RequestID(r.Context()), RemoteAddr: r.RemoteAddr})
		httpserver.Error(w, r, http.StatusTooManyRequests, "LOGIN_RATE_LIMITED", "登录尝试过于频繁，请稍后重试", nil)
		return
	}
	sessionToken, csrfToken, session, err := h.service.Login(r.Context(), body.Username, body.Password)
	if err != nil {
		if errors.Is(err, ErrInvalidCredentials) {
			h.recordFailure(accountKey)
			h.recordFailure(ipKey)
		}
		_ = h.audit.Log(r.Context(), audit.Entry{Action: "login_failed", TargetKind: "auth", Summary: "管理员登录失败", RequestID: httpserver.RequestID(r.Context()), RemoteAddr: r.RemoteAddr})
		if errors.Is(err, ErrInvalidCredentials) {
			httpserver.Error(w, r, http.StatusUnauthorized, "AUTH_INVALID_CREDENTIALS", "用户名或密码错误", nil)
			return
		}
		httpserver.ReportError(w, r, err, "LOGIN_FAILED", "登录失败")
		return
	}
	h.clearFailures(accountKey)
	setCookies(w, sessionToken, csrfToken, time.UnixMilli(session.ExpiresAt), r.TLS != nil)
	_ = h.audit.Log(r.Context(), audit.Entry{AdminID: session.AdminID, Action: "login", TargetKind: "auth", Summary: "管理员登录", RequestID: httpserver.RequestID(r.Context()), RemoteAddr: r.RemoteAddr})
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
	if len(h.trustedProxies) == 0 {
		return peer
	}
	peerAddr, err := netip.ParseAddr(peer)
	if err != nil || !h.isTrustedProxy(peerAddr) {
		return peer
	}
	var forwarded []netip.Addr
	for _, header := range r.Header.Values("X-Forwarded-For") {
		for _, part := range strings.Split(header, ",") {
			if addr, err := netip.ParseAddr(strings.TrimSpace(part)); err == nil {
				forwarded = append(forwarded, addr.Unmap())
			}
		}
	}
	for i := len(forwarded) - 1; i >= 0; i-- {
		if !h.isTrustedProxy(forwarded[i]) {
			return forwarded[i].String()
		}
	}
	if realIP := strings.TrimSpace(r.Header.Get("X-Real-IP")); realIP != "" {
		if addr, err := netip.ParseAddr(realIP); err == nil {
			return addr.Unmap().String()
		}
	}
	return peer
}

func (h *Handler) Logout(w http.ResponseWriter, r *http.Request) {
	session, _ := SessionFromContext(r.Context())
	if err := h.service.Logout(r.Context(), session.IDHash); err != nil {
		httpserver.ReportError(w, r, err, "LOGOUT_FAILED", "服务端会话撤销失败，请重试")
		return
	}
	clearCookies(w, r.TLS != nil)
	_ = h.audit.Log(r.Context(), audit.Entry{AdminID: session.AdminID, Action: "logout", TargetKind: "auth", Summary: "管理员退出", RequestID: httpserver.RequestID(r.Context()), RemoteAddr: r.RemoteAddr})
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
	ctx := audit.WithEntry(r.Context(), audit.Entry{AdminID: session.AdminID, Action: "password_change", TargetKind: "auth", Summary: "修改管理员密码", RequestID: httpserver.RequestID(r.Context()), RemoteAddr: r.RemoteAddr})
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
	loginWindow       = 15 * time.Minute
	maxAttemptBuckets = 2048
	overflowBuckets   = 64
)

func (h *Handler) rateLimited(key string, limit int) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	now := time.Now()
	if bucket, ok := h.attempts[key]; ok {
		if now.Sub(bucket.WindowStart) > loginWindow {
			delete(h.attempts, key)
			return false
		}
		return bucket.Count >= limit
	}
	slot := &h.overflow[overflowSlot(key)]
	if slot.WindowStart.IsZero() || now.Sub(slot.WindowStart) > loginWindow {
		return false
	}
	return slot.Count >= limit
}

func (h *Handler) recordFailure(key string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	now := time.Now()
	if len(h.attempts) >= 256 {
		for k, b := range h.attempts {
			if now.Sub(b.WindowStart) > loginWindow {
				delete(h.attempts, k)
			}
		}
		if len(h.attempts) >= maxAttemptBuckets {
			if _, exists := h.attempts[key]; !exists {
				slot := &h.overflow[overflowSlot(key)]
				if slot.WindowStart.IsZero() || now.Sub(slot.WindowStart) > loginWindow {
					*slot = attemptBucket{WindowStart: now}
				}
				slot.Count++
				return
			}
		}
	}
	bucket := h.attempts[key]
	if bucket.WindowStart.IsZero() || now.Sub(bucket.WindowStart) > loginWindow {
		bucket = attemptBucket{WindowStart: now}
	}
	bucket.Count++
	h.attempts[key] = bucket
}

func overflowSlot(key string) int {
	hasher := fnv.New64a()
	_, _ = hasher.Write([]byte(key))
	return int(hasher.Sum64() % overflowBuckets)
}

func (h *Handler) clearFailures(key string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.attempts, key)
}
