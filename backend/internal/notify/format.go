package notify

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"time"
)

func (c *WeComClient) do(req *http.Request, id int64) error {
	started := time.Now()
	resp, err := c.httpClient.Do(req)
	if err != nil {
		err = safeIOError("请求企业微信通知接口失败", err)
		c.logger.Warn("企业微信通知发送失败", "elapsed_ms", time.Since(started).Milliseconds(), "error", err)
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("企业微信接口返回 HTTP %d", resp.StatusCode)
	}
	if err := parseMCPResponse(resp.Header.Get("Content-Type"), resp.Body, id); err != nil {
		c.logger.Warn("企业微信通知响应失败", "status", resp.StatusCode, "error", err)
		return err
	}
	c.logger.Info("企业微信通知发送成功", "mode", WeComModeMCP, "elapsed_ms", time.Since(started).Milliseconds())
	return nil
}

func (c *WeComClient) doWebhook(req *http.Request) error {
	started := time.Now()
	resp, err := c.httpClient.Do(req)
	if err != nil {
		err = safeIOError("请求企业微信 Webhook 失败", err)
		c.logger.Warn("企业微信通知发送失败", "mode", WeComModeWebhook, "elapsed_ms", time.Since(started).Milliseconds(), "error", err)
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("企业微信 Webhook 返回 HTTP %d", resp.StatusCode)
	}
	if err := parseWebhookResponse(resp.Body); err != nil {
		c.logger.Warn("企业微信 Webhook 响应失败", "status", resp.StatusCode, "error", err)
		return err
	}
	c.logger.Info("企业微信通知发送成功", "mode", WeComModeWebhook, "elapsed_ms", time.Since(started).Milliseconds())
	return nil
}

type webhookResponse struct {
	ErrCode *int   `json:"errcode"`
	ErrMsg  string `json:"errmsg"`
}

func parseWebhookResponse(body io.Reader) error {
	payload, err := io.ReadAll(io.LimitReader(body, maxWeComResponseBytes+1))
	if err != nil {
		return safeIOError("读取企业微信 Webhook 响应失败", err)
	}
	if len(payload) > maxWeComResponseBytes {
		return errors.New("企业微信 Webhook 响应超过大小限制")
	}
	var resp webhookResponse
	if err := json.Unmarshal(payload, &resp); err != nil {
		return errors.New("解析企业微信 Webhook 响应失败")
	}
	if resp.ErrCode == nil {
		return errors.New("企业微信 Webhook 响应缺少 errcode 字段")
	}
	if *resp.ErrCode != 0 {
		msg := strings.TrimSpace(resp.ErrMsg)
		if idx := strings.Index(msg, ", hint:"); idx >= 0 {
			msg = strings.TrimSpace(msg[:idx])
		}
		if runes := []rune(msg); len(runes) > 120 {
			msg = string(runes[:120]) + "…"
		}
		if msg != "" {
			return fmt.Errorf("企业微信 Webhook 返回错误（%d）：%s", *resp.ErrCode, msg)
		}
		return fmt.Errorf("企业微信 Webhook 返回错误（%d）", *resp.ErrCode)
	}
	return nil
}

func safeIOError(message string, err error) error {
	// HTTP errors can contain the original request URL and API key.
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		return fmt.Errorf("%s（超时）: %w", message, context.DeadlineExceeded)
	case errors.Is(err, context.Canceled):
		return fmt.Errorf("%s（已取消）: %w", message, context.Canceled)
	default:
		return errors.New(message)
	}
}

const maxWeComResponseBytes = 64 * 1024

var errMissingMCPResult = errors.New("企业微信响应缺少与本次请求匹配的工具结果")

func parseMCPResponse(contentType string, body io.Reader, id int64) error {
	mediaType, _, _ := mime.ParseMediaType(contentType)
	if mediaType == "text/event-stream" {
		return parseSSEResponse(body, id)
	}
	payload, err := io.ReadAll(io.LimitReader(body, maxWeComResponseBytes+1))
	if err != nil {
		return safeIOError("读取企业微信响应失败", err)
	}
	if len(payload) > maxWeComResponseBytes {
		return errors.New("企业微信响应超过大小限制")
	}
	payload = bytes.TrimLeft(payload, " \t\r\n")
	if bytes.HasPrefix(payload, []byte("event:")) || bytes.HasPrefix(payload, []byte("data:")) {
		return parseSSEResponse(bytes.NewReader(payload), id)
	}
	_, err = parseJSONRPC(payload, id)
	return err
}

func parseSSEResponse(body io.Reader, id int64) error {
	limited := &io.LimitedReader{R: body, N: maxWeComResponseBytes}
	scanner := bufio.NewScanner(limited)
	var data strings.Builder
	for scanner.Scan() {
		line := scanner.Text()
		if field, ok := strings.CutPrefix(line, "data:"); ok {
			data.WriteString(strings.TrimPrefix(field, " "))
			data.WriteByte('\n')
		}
		if line != "" || data.Len() == 0 {
			continue
		}
		payload := data.String()
		data.Reset()
		if matched, err := parseJSONRPC([]byte(payload), id); matched {
			return err
		}
	}
	if limited.N == 0 {
		return errors.New("企业微信 SSE 响应达到大小限制")
	}
	if err := scanner.Err(); err != nil {
		return safeIOError("读取企业微信 SSE 响应失败", err)
	}
	return errMissingMCPResult
}

type jsonRPCResponse struct {
	Version string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Method  json.RawMessage `json:"method"`
	Error   *struct {
		Code int `json:"code"`
	} `json:"error"`
	Result *struct {
		IsError           *bool                      `json:"isError"`
		Content           []json.RawMessage          `json:"content"`
		StructuredContent map[string]json.RawMessage `json:"structuredContent"`
	} `json:"result"`
}

func parseJSONRPC(payload []byte, id int64) (matched bool, err error) {
	var resp jsonRPCResponse
	decodeErr := json.Unmarshal(payload, &resp)
	matched = resp.Method == nil && string(resp.ID) == strconv.FormatInt(id, 10)
	if decodeErr != nil {
		return matched, errors.New("解析企业微信 JSON-RPC 响应失败")
	}
	if !matched {
		return false, errMissingMCPResult
	}
	if resp.Version != "2.0" {
		return true, errors.New("企业微信响应的 JSON-RPC 版本无效")
	}
	if resp.Error != nil {
		return true, fmt.Errorf("企业微信接口返回 JSON-RPC 错误（%d）", resp.Error.Code)
	}
	result := resp.Result
	if result == nil || (result.IsError == nil && result.Content == nil && result.StructuredContent == nil) {
		return true, errMissingMCPResult
	}
	if result.IsError != nil && *result.IsError {
		return true, errors.New("企业微信工具返回发送失败")
	}
	return true, nil
}

var markdownText = strings.NewReplacer(
	"\r\n", " ", "\r", " ", "\n", " ", "\v", " ", "\f", " ",
	"\u0085", " ", "\u2028", " ", "\u2029", " ",
	"\\", "\\\\", "`", "\\`", "*", "\\*", "_", "\\_", "~", "\\~",
	"[", "\\[", "]", "\\]", "(", "\\(", ")", "\\)", "<", "\\<", ">", "\\>",
	"&", "\\&", "#", "\\#", "!", "\\!", "|", "\\|",
)

func formatFailureDetails(targetKind, targetLabel, targetID, errorCode, errorMessage string) (kindLabel, account, code, reason string) {
	kindLabel = targetKind
	switch targetKind {
	case "token":
		kindLabel = "GPT 账号"
	case "dreamina":
		kindLabel = "即梦账号"
	}
	account = strings.TrimSpace(targetLabel)
	if account == "" {
		account = targetID
	}
	reason = strings.TrimSpace(errorMessage)
	if reason == "" {
		reason = "未知错误"
	}
	code = strings.TrimSpace(errorCode)
	if code == "" {
		code = "EXECUTION_FAILED"
	}
	return markdownText.Replace(kindLabel), markdownText.Replace(account), markdownText.Replace(code), markdownText.Replace(reason)
}

func FormatOperationFailure(targetKind, operation, targetLabel, targetID, errorCode, errorMessage string, at time.Time, loc *time.Location) string {
	kindLabel, account, code, reason := formatFailureDetails(targetKind, targetLabel, targetID, errorCode, errorMessage)
	if loc == nil {
		loc = time.Local
	}
	opLabel := operation
	switch operation {
	case "check":
		opLabel = "检查"
	case "refresh":
		opLabel = "刷新"
	}
	opLabel = markdownText.Replace(opLabel)
	return fmt.Sprintf(
		"**账号%s失败**\n> 账号类型：%s\n> 操作类型：%s\n> 账号标识：%s\n> 错误代码：`%s`\n> 失败原因：`%s`\n> 操作时间：%s",
		opLabel, kindLabel, opLabel, account, code, reason, at.In(loc).Format("2006-01-02 15:04:05"),
	)
}

func FormatTestMessage(at time.Time, loc *time.Location) string {
	if loc == nil {
		loc = time.Local
	}
	return fmt.Sprintf(
		"**Account Hub 通知测试**\n> 状态：连接成功\n> 时间：%s\n> 说明：当账号检查或刷新失败时，将通过此通道发送告警通知。",
		at.In(loc).Format("2006-01-02 15:04:05"),
	)
}
