package notify

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"sync/atomic"
	"time"
	"unicode/utf8"
)

const (
	weComHost                    = "qyapi.weixin.qq.com"
	weComWebhookPath             = "/cgi-bin/webhook/send"
	maxWeComWebhookMarkdownBytes = 4096
)

type WeComMode string

const (
	WeComModeWebhook WeComMode = "webhook"
	WeComModeMCP     WeComMode = "mcp"
)

func ParseWeComMode(raw string) (WeComMode, error) {
	switch WeComMode(strings.ToLower(strings.TrimSpace(raw))) {
	case WeComModeWebhook:
		return WeComModeWebhook, nil
	case WeComModeMCP:
		return WeComModeMCP, nil
	default:
		return "", errors.New("企业微信通知方式仅支持 webhook 或 mcp")
	}
}

type WeComClient struct {
	httpClient *http.Client
	logger     *slog.Logger
	location   *time.Location
	nextID     atomic.Int64
}

func NewWeComClient(timeout time.Duration, timezone string, logger *slog.Logger) *WeComClient {
	if timeout <= 0 {
		timeout = 15 * time.Second
	}
	if logger == nil {
		logger = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	loc, err := time.LoadLocation(timezone)
	if err != nil {
		loc = time.Local
	}
	return &WeComClient{
		httpClient: &http.Client{Timeout: timeout, CheckRedirect: checkWeComRedirect},
		logger:     logger,
		location:   loc,
	}
}

func ParseWeComEndpoint(rawURL string) (*url.URL, error) {
	endpoint, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || endpoint.Host == "" {
		return nil, errors.New("必须提供有效的企业微信接口地址")
	}
	if !isWeComEndpoint(endpoint) {
		return nil, errors.New("企业微信接口地址必须使用 HTTPS 和 qyapi.weixin.qq.com（443 端口），且不能包含用户名或密码")
	}
	return endpoint, nil
}

func ParseWeComWebhookEndpoint(rawURL string) (*url.URL, error) {
	endpoint, err := ParseWeComEndpoint(rawURL)
	if err != nil {
		return nil, err
	}
	if endpoint.Path != weComWebhookPath || strings.TrimSpace(endpoint.Query().Get("key")) == "" {
		return nil, errors.New("企业微信 Webhook 地址必须为 https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...")
	}
	return endpoint, nil
}

func ParseWeComMCPEndpoint(rawURL string) (*url.URL, error) {
	endpoint, err := ParseWeComEndpoint(rawURL)
	if err != nil {
		return nil, err
	}
	if endpoint.Path == weComWebhookPath {
		return nil, errors.New("企业微信 MCP 接口地址不能使用群机器人 Webhook 地址")
	}
	return endpoint, nil
}

func ValidateWeComConfig(mode WeComMode, rawURL, chatID string) error {
	parsedMode, err := ParseWeComMode(string(mode))
	if err != nil {
		return err
	}
	switch parsedMode {
	case WeComModeWebhook:
		_, err = ParseWeComWebhookEndpoint(rawURL)
		return err
	case WeComModeMCP:
		if _, err := ParseWeComMCPEndpoint(rawURL); err != nil {
			return err
		}
		if strings.TrimSpace(chatID) == "" {
			return errors.New("启用企业微信 MCP 通知时必须提供会话 ID (chat_id)")
		}
		return nil
	default:
		return errors.New("不支持的企业微信通知方式")
	}
}

func isWeComEndpoint(endpoint *url.URL) bool {
	return endpoint.Scheme == "https" && endpoint.User == nil && endpoint.Opaque == "" &&
		(strings.EqualFold(endpoint.Host, weComHost) || strings.EqualFold(endpoint.Host, weComHost+":443"))
}

func checkWeComRedirect(req *http.Request, via []*http.Request) error {
	if len(via) >= 10 || req.Method != http.MethodPost || !isWeComEndpoint(req.URL) {
		return http.ErrUseLastResponse
	}
	req.Header.Del("Referer") // The original query contains the API key.
	return nil
}

func (c *WeComClient) Location() *time.Location { return c.location }

func (c *WeComClient) SendTest(ctx context.Context, mode WeComMode, endpoint, chatID string) error {
	return c.SendMarkdown(ctx, mode, endpoint, chatID, FormatTestMessage(time.Now(), c.location))
}

func (c *WeComClient) SendMarkdown(ctx context.Context, mode WeComMode, endpoint, chatID, content string) error {
	parsedMode, err := ParseWeComMode(string(mode))
	if err != nil {
		return err
	}
	switch parsedMode {
	case WeComModeWebhook:
		return c.sendWebhookMarkdown(ctx, endpoint, content)
	case WeComModeMCP:
		return c.sendMCPMarkdown(ctx, endpoint, chatID, content)
	default:
		return errors.New("不支持的企业微信通知方式")
	}
}

func (c *WeComClient) sendWebhookMarkdown(ctx context.Context, endpoint, content string) error {
	parsed, err := ParseWeComWebhookEndpoint(endpoint)
	if err != nil {
		return err
	}
	payload := map[string]any{
		"msgtype": "markdown",
		"markdown": map[string]string{
			"content": truncateUTF8Bytes(content, maxWeComWebhookMarkdownBytes),
		},
	}
	rawBody, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("构造企业微信 Webhook 通知请求失败: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, parsed.String(), bytes.NewReader(rawBody))
	if err != nil {
		return errors.New("创建企业微信 Webhook 通知请求失败")
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	return c.doWebhook(req)
}

func truncateUTF8Bytes(text string, limit int) string {
	if limit <= 0 || len(text) <= limit {
		return text
	}
	const suffix = "…"
	if limit <= len(suffix) {
		return ""
	}
	end := limit - len(suffix)
	for end > 0 && !utf8.RuneStart(text[end]) {
		end--
	}
	return text[:end] + suffix
}

func (c *WeComClient) sendMCPMarkdown(ctx context.Context, endpoint, chatID, content string) error {
	parsed, err := ParseWeComMCPEndpoint(endpoint)
	if err != nil {
		return err
	}
	chatID = strings.TrimSpace(chatID)
	if chatID == "" {
		return errors.New("企业微信会话 ID 不能为空")
	}
	id := c.nextID.Add(1)
	payload := map[string]any{
		"jsonrpc": "2.0",
		"id":      id,
		"method":  "tools/call",
		"params": map[string]any{
			"name": "message_aibot_send",
			"arguments": map[string]any{
				"chat_id":  chatID,
				"msg_type": "markdown",
				"markdown": map[string]string{"content": content},
			},
		},
	}
	rawBody, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("构造企业微信通知请求失败: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, parsed.String(), bytes.NewReader(rawBody))
	if err != nil {
		return errors.New("创建企业微信通知请求失败")
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	return c.do(req, id)
}
