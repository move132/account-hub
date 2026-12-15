package netconfig

import (
	"errors"
	"net/url"
	"strconv"
	"strings"
)

// Proxy contains only the runtime network configuration required by an outgoing client.
type Proxy struct {
	Enabled bool
	URL     string
}

// ParseProxyURL trims and validates a proxy URL supporting http, https, socks5, and socks5h.
func ParseProxyURL(raw string) (*url.URL, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, errors.New("请输入代理地址")
	}
	if trimmed == "••••••••" {
		return nil, errors.New("代理遮罩值不能作为代理地址使用")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Opaque != "" || parsed.Host == "" || parsed.Hostname() == "" {
		return nil, errors.New("代理地址格式无效，示例：http://127.0.0.1:7890 或 socks5://127.0.0.1:1080")
	}
	if (parsed.Path != "" && parsed.Path != "/") || parsed.RawQuery != "" || parsed.Fragment != "" {
		return nil, errors.New("代理地址不能包含路径、查询参数或片段")
	}
	switch parsed.Scheme {
	case "http", "https", "socks5", "socks5h":
	case "sock5", "sock5h":
		return nil, errors.New("代理协议不支持 " + parsed.Scheme + "，请使用 socks5 或 socks5h")
	default:
		return nil, errors.New("代理地址只支持 http、https、socks5 或 socks5h")
	}
	portText := parsed.Port()
	if portText != "" {
		port, err := strconv.Atoi(portText)
		if err != nil || port < 1 || port > 65535 {
			return nil, errors.New("代理地址端口号必须在 1 到 65535 之间")
		}
	} else if parsed.Scheme == "socks5" || parsed.Scheme == "socks5h" {
		return nil, errors.New("SOCKS5 代理地址必须包含端口号，例如 socks5://127.0.0.1:1080")
	}
	if parsed.Path == "/" {
		parsed.Path = ""
	}
	return parsed, nil
}

// SafeProxyURL strips user credentials from a parsed proxy URL for logs and audit summaries.
func SafeProxyURL(parsed *url.URL) string {
	if parsed == nil {
		return ""
	}
	sanitized := *parsed
	sanitized.User = nil
	return sanitized.String()
}
