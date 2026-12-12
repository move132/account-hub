package job

import (
	"context"
	"database/sql"
	"encoding/json"
	"log/slog"
	"strings"
	"sync"
	"time"

	"account-hub/internal/idempotency"
	"account-hub/pkg/apperror"
)

var (
	ErrNotFound            = apperror.New(apperror.NotFound, "任务不存在")
	ErrActive              = apperror.New(apperror.Conflict, "任务状态不允许此操作")
	ErrTargetActive        = apperror.New(apperror.Conflict, "该账号已有相同的执行中任务")
	ErrNoSelection         = apperror.New(apperror.Validation, "至少选择一个任务")
	ErrIdempotencyConflict = idempotency.ErrConflict
)

type Job struct {
	ID              string `json:"id"`
	TargetKind      string `json:"target_kind"`
	Action          string `json:"action"`
	State           string `json:"state"`
	CancelRequested bool   `json:"cancel_requested,omitempty"`
	Total           int    `json:"total"`
	Pending         int    `json:"pending"`
	Running         int    `json:"running"`
	Succeeded       int    `json:"succeeded"`
	Failed          int    `json:"failed"`
	Cancelled       int    `json:"cancelled"`
	CreatedBy       string `json:"created_by,omitempty"`
	Trigger         string `json:"trigger,omitempty"`
	CreatedAt       int64  `json:"created_at"`
	StartedAt       *int64 `json:"started_at,omitempty"`
	CompletedAt     *int64 `json:"completed_at,omitempty"`
	TargetID        string `json:"target_id,omitempty"`
	TargetLabel     string `json:"target_label,omitempty"`
	Items           []Item `json:"items,omitempty"`
}

type Item struct {
	ID           string `json:"id"`
	JobID        string `json:"job_id"`
	TargetID     string `json:"target_id,omitempty"`
	TargetLabel  string `json:"target_label"`
	PayloadJSON  string `json:"-"`
	State        string `json:"state"`
	Attempts     int    `json:"attempts"`
	ErrorCode    string `json:"error_code,omitempty"`
	ErrorMessage string `json:"error_message,omitempty"`
	StartedAt    *int64 `json:"started_at,omitempty"`
	CompletedAt  *int64 `json:"completed_at,omitempty"`
	cooldown     time.Duration
	targetKind   string
	action       string
	scheduled    bool
}

type Executor func(context.Context, string, json.RawMessage) error
type Delay func(context.Context) time.Duration

type registeredExecutor struct {
	execute Executor
	delay   Delay
}

type Manager struct {
	db                *sql.DB
	logger            *slog.Logger
	mu                sync.RWMutex
	executors         map[string]registeredExecutor
	wake              map[string]chan struct{}
	runMu             sync.Mutex
	running           bool
	ready             bool
	singleMu          sync.Mutex
	singleInFlight    map[string]struct{}
	completionTimeout time.Duration
}

func NewManager(db *sql.DB, logger *slog.Logger) *Manager {
	return &Manager{db: db, logger: logger, executors: make(map[string]registeredExecutor), wake: make(map[string]chan struct{}), singleInFlight: make(map[string]struct{}), completionTimeout: 5 * time.Second}
}

func (m *Manager) Register(targetKind, action string, executor Executor, delay Delay) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.executors[targetKind+":"+action] = registeredExecutor{execute: executor, delay: delay}
	if _, ok := m.wake[targetKind]; !ok {
		m.wake[targetKind] = make(chan struct{}, 1)
	}
}

func (m *Manager) executor(kind, action string) (registeredExecutor, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	executor, found := m.executors[kind+":"+action]
	return executor, found
}

func triggerForActor(createdBy string) string {
	if strings.TrimSpace(createdBy) != "" {
		return "manual"
	}
	return "auto"
}

func (m *Manager) signal(targetKind string) {
	m.mu.RLock()
	wake, found := m.wake[targetKind]
	m.mu.RUnlock()
	if !found {
		return
	}
	select {
	case wake <- struct{}{}:
	default:
	}
}
