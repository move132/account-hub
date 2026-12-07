package notify

import (
	"context"
	"io"
	"log/slog"
	"sync"
	"time"
)

type WeComConfig struct {
	Enabled bool
	URL     string
	ChatID  string
}

type ConfigLoader func(context.Context) (WeComConfig, error)

type OperationFailure struct {
	TargetKind   string
	Operation    string
	TargetID     string
	TargetLabel  string
	ErrorCode    string
	ErrorMessage string
	CompletedAt  time.Time
}

type Dispatcher struct {
	client     *WeComClient
	loadConfig ConfigLoader
	timeout    time.Duration
	logger     *slog.Logger
	ctx        context.Context
	cancel     context.CancelFunc
	mu         sync.Mutex
	closed     bool
	sends      sync.WaitGroup
}

func NewDispatcher(client *WeComClient, loadConfig ConfigLoader, timeout time.Duration, logger *slog.Logger) *Dispatcher {
	if timeout <= 0 {
		timeout = 15 * time.Second
	}
	if logger == nil {
		logger = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	ctx, cancel := context.WithCancel(context.Background())
	return &Dispatcher{
		client: client, loadConfig: loadConfig, timeout: timeout,
		logger: logger, ctx: ctx, cancel: cancel,
	}
}

func (d *Dispatcher) DispatchFailure(failure OperationFailure) {
	if d == nil || d.client == nil || d.loadConfig == nil || d.ctx.Err() != nil {
		return
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.closed {
		return
	}
	d.sends.Go(func() { d.sendFailure(failure) })
}

func (d *Dispatcher) Cancel() {
	if d != nil {
		d.cancel()
	}
}

func (d *Dispatcher) Drain() {
	if d == nil {
		return
	}
	d.mu.Lock()
	d.closed = true
	d.mu.Unlock()
	d.sends.Wait()
	d.cancel()
}

func (d *Dispatcher) sendFailure(failure OperationFailure) {
	defer func() {
		if recovered := recover(); recovered != nil {
			d.logger.Error("企业微信通知发送异常", "target_kind", failure.TargetKind, "operation", failure.Operation, "target_id", failure.TargetID, "panic", recovered)
		}
	}()
	notifyCtx, cancel := context.WithTimeout(d.ctx, d.timeout)
	defer cancel()
	cfg, err := d.loadConfig(notifyCtx)
	if err != nil {
		d.logger.Warn("读取企业微信通知配置失败", "target_kind", failure.TargetKind, "operation", failure.Operation, "target_id", failure.TargetID, "error", err)
		return
	}
	if !cfg.Enabled || cfg.URL == "" || cfg.ChatID == "" {
		return
	}
	content := FormatOperationFailure(
		failure.TargetKind, failure.Operation, failure.TargetLabel, failure.TargetID,
		failure.ErrorCode, failure.ErrorMessage, failure.CompletedAt, d.client.Location(),
	)
	if err := d.client.SendMarkdown(notifyCtx, cfg.URL, cfg.ChatID, content); err != nil {
		d.logger.Warn("账号操作失败企业微信通知发送失败", "target_kind", failure.TargetKind, "operation", failure.Operation, "target_id", failure.TargetID, "error", err)
	}
}
