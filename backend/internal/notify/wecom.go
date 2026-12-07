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
)

const weComHost = "qyapi.weixin.qq.com"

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

func (c *WeComClient) SendTest(ctx context.Context, endpoint, chatID string) error {
	return c.SendMarkdown(ctx, endpoint, chatID, FormatTestMessage(time.Now(), c.location))
}

func (c *WeComClient) SendMarkdown(ctx context.Context, endpoint, chatID, content string) error {
	parsed, err := ParseWeComEndpoint(endpoint)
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
