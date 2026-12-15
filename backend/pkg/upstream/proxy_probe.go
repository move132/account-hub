package upstream

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"account-hub/pkg/netconfig"
)

const (
	defaultProxyProbeURL = "https://www.cloudflare.com/cdn-cgi/trace"
	maxProxyTraceBytes   = 4096
)

var errProxyAuthRequired = errors.New("代理认证失败（HTTP 407），请检查代理用户名或密码")

type ProxyProbeResult struct {
	Protocol   string `json:"protocol"`
	TargetURL  string `json:"target_url"`
	StatusCode int    `json:"status_code"`
	LatencyMs  int64  `json:"latency_ms"`
	ExitIP     string `json:"exit_ip,omitempty"`
	Location   string `json:"location,omitempty"`
}

type ProxyProber struct {
	timeout   time.Duration
	targetURL string
	logger    *slog.Logger
	tlsConfig *tls.Config
	dialer    proxyDialer
}

func NewProxyProber(timeout time.Duration, logger *slog.Logger) *ProxyProber {
	if timeout <= 0 {
		timeout = 10 * time.Second
	}
	if logger == nil {
		logger = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	return &ProxyProber{
		timeout:   timeout,
		targetURL: defaultProxyProbeURL,
		logger:    logger,
	}
}

func (p *ProxyProber) TestProxy(ctx context.Context, rawProxyURL string) (ProxyProbeResult, error) {
	parsed, err := netconfig.ParseProxyURL(rawProxyURL)
	if err != nil {
		return ProxyProbeResult{}, err
	}
	transport, err := newStandardTransportWithDialer(true, parsed.String(), p.dialer)
	if err != nil {
		return ProxyProbeResult{}, errors.New("创建代理连接失败，请检查代理地址格式")
	}
	transport.DisableKeepAlives = true
	transport.OnProxyConnectResponse = func(_ context.Context, _ *url.URL, _ *http.Request, resp *http.Response) error {
		if resp.StatusCode == http.StatusProxyAuthRequired {
			return errProxyAuthRequired
		}
		return nil
	}
	if p.tlsConfig != nil {
		transport.TLSClientConfig = p.tlsConfig.Clone()
	}
	defer transport.CloseIdleConnections()

	probeCtx, cancel := context.WithTimeout(ctx, p.timeout)
	defer cancel()

	req, err := http.NewRequestWithContext(probeCtx, http.MethodGet, p.targetURL, nil)
	if err != nil {
		return ProxyProbeResult{}, errors.New("创建代理探测请求失败")
	}
	req.Header.Set("User-Agent", "AccountHub-ProxyProbe/1.0")
	req.Header.Set("Cache-Control", "no-cache")

	client := &http.Client{Transport: transport, Timeout: p.timeout}
	started := time.Now()
	resp, err := client.Do(req)
	latencyMs := time.Since(started).Milliseconds()
	if err != nil {
		p.logger.Warn("代理连接测试失败", "proxy", netconfig.SafeProxyURL(parsed), "protocol", parsed.Scheme, "elapsed_ms", latencyMs, "error", err)
		return ProxyProbeResult{}, describeProxyProbeError(parsed.Scheme, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusProxyAuthRequired {
		return ProxyProbeResult{}, errProxyAuthRequired
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 400 {
		return ProxyProbeResult{}, fmt.Errorf("通过代理访问探测地址返回异常状态（HTTP %d）", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxProxyTraceBytes+1))
	if err != nil {
		if proxyProbeTimedOut(err) {
			return ProxyProbeResult{}, errors.New("读取代理探测响应超时，请检查网络连通性")
		}
		return ProxyProbeResult{}, errors.New("读取代理探测响应失败，请检查网络连通性")
	}
	if len(body) > maxProxyTraceBytes {
		return ProxyProbeResult{}, errors.New("代理探测响应过大，无法解析完整结果")
	}
	exitIP, location := parseCloudflareTrace(string(body))
	return ProxyProbeResult{
		Protocol:   parsed.Scheme,
		TargetURL:  p.targetURL,
		StatusCode: resp.StatusCode,
		LatencyMs:  latencyMs,
		ExitIP:     exitIP,
		Location:   location,
	}, nil
}

func parseCloudflareTrace(body string) (exitIP, location string) {
	for _, rawLine := range strings.Split(body, "\n") {
		line := strings.TrimSpace(rawLine)
		key, value, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		switch strings.TrimSpace(key) {
		case "ip":
			exitIP = strings.TrimSpace(value)
		case "loc":
			location = strings.TrimSpace(value)
		}
	}
	return exitIP, location
}

func proxyProbeTimedOut(err error) bool {
	var netErr net.Error
	return errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &netErr) && netErr.Timeout())
}

func describeProxyProbeError(scheme string, err error) error {
	if errors.Is(err, errProxyAuthRequired) {
		return errProxyAuthRequired
	}
	if proxyProbeTimedOut(err) {
		return errors.New("代理连接或请求超时，请检查代理地址与网络连通性")
	}
	msg := strings.ToLower(err.Error())
	switch {
	case (scheme == "socks5" || scheme == "socks5h") && strings.Contains(msg, "username/password authentication failed"):
		return errors.New("代理认证失败，请检查代理用户名或密码")
	case strings.Contains(msg, "connection refused"), strings.Contains(msg, "actively refused"):
		return errors.New("无法连接到代理服务器（连接被拒绝），请检查代理地址和端口")
	case strings.Contains(msg, "no such host"):
		return errors.New("无法解析代理或目标域名，请检查代理地址与 DNS 设置")
	case strings.Contains(msg, "unexpected protocol version"), strings.Contains(msg, "unknown protocol version"):
		return errors.New("SOCKS5 握手失败，请确认该端口是否为 SOCKS5 代理")
	case strings.Contains(msg, "malformed http response"):
		return errors.New("HTTP 代理握手失败，请确认该端口是否为 HTTP/HTTPS 代理")
	case strings.Contains(msg, "tls:"), strings.Contains(msg, "x509:"),
		strings.Contains(msg, "first record does not look like a tls handshake"):
		var opErr *net.OpError
		if scheme == "https" && errors.As(err, &opErr) && opErr.Op == "proxyconnect" {
			return errors.New("HTTPS 代理 TLS 握手失败，请确认代理已启用 TLS（普通 HTTP 代理请使用 http://）")
		}
		return errors.New("目标站点 TLS 握手失败，请检查代理网络环境")
	default:
		return errors.New("代理连接失败，请检查代理地址、协议和网络连通性")
	}
}
