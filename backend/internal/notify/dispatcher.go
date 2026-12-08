package notify

import (
	"context"
	"io"
	"log/slog"
	"strings"
	"sync"
	"time"
)

type WeComConfig struct {
	Enabled bool
	Mode    WeComMode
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

const (
	defaultNotificationQueueSize = 128
	defaultNotificationWorkers   = 4
)

type Dispatcher struct {
	client     *WeComClient
	loadConfig ConfigLoader
	timeout    time.Duration
	workers    int
	logger     *slog.Logger
	ctx        context.Context
	cancel     context.CancelFunc
	mu         sync.Mutex
	started    bool
	closed     bool
	queue      chan OperationFailure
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
		client: client, loadConfig: loadConfig, timeout: timeout, workers: defaultNotificationWorkers,
		logger: logger, ctx: ctx, cancel: cancel,
		queue: make(chan OperationFailure, defaultNotificationQueueSize),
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
	if !d.started {
		d.started = true
		workers := d.workers
		if workers < 1 {
			workers = 1
		}
		for range workers {
			d.sends.Go(d.run)
		}
	}
	select {
	case d.queue <- failure:
	default:
		d.logger.Warn("企业微信通知队列已满，已丢弃告警", "target_kind", failure.TargetKind, "operation", failure.Operation, "target_id", failure.TargetID)
	}
}

func (d *Dispatcher) run() {
	for failure := range d.queue {
		if d.ctx.Err() != nil {
			return
		}
		d.sendFailure(failure)
	}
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
	if !d.closed {
		d.closed = true
		close(d.queue)
	}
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
	mode := cfg.Mode
	if mode == "" {
		mode = WeComModeWebhook
	}
	if !cfg.Enabled || strings.TrimSpace(cfg.URL) == "" {
		return
	}
	if mode == WeComModeMCP && strings.TrimSpace(cfg.ChatID) == "" {
		return
	}
	content := FormatOperationFailure(
		failure.TargetKind, failure.Operation, failure.TargetLabel, failure.TargetID,
		failure.ErrorCode, failure.ErrorMessage, failure.CompletedAt, d.client.Location(),
	)
	if err := d.client.SendMarkdown(notifyCtx, mode, cfg.URL, cfg.ChatID, content); err != nil {
		d.logger.Warn("账号操作失败企业微信通知发送失败", "mode", mode, "target_kind", failure.TargetKind, "operation", failure.Operation, "target_id", failure.TargetID, "error", err)
	}
}
