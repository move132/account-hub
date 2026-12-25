package job

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"sync"
	"time"

	"account-hub/pkg/security"
)

type CompletedRecord struct {
	TargetKind, Action, AdminID, APIKeyID string
	TargetID, TargetLabel                 string
	ErrorCode, ErrorMessage               string
	StartedAt, CompletedAt                int64
}

func (m *Manager) BeginSingle(ctx context.Context, targetKind, action, targetID string) (func(), error) {
	targetID = strings.TrimSpace(targetID)
	if m == nil || m.db == nil || targetID == "" {
		return func() {}, nil
	}
	key := singleFlightKey(targetKind, action, targetID)
	m.singleMu.Lock()
	if _, active := m.singleInFlight[key]; active {
		m.singleMu.Unlock()
		return nil, ErrTargetActive
	}
	m.singleInFlight[key] = struct{}{}
	m.singleMu.Unlock()

	var once sync.Once
	release := func() {
		once.Do(func() {
			m.singleMu.Lock()
			delete(m.singleInFlight, key)
			m.singleMu.Unlock()
			m.signal(targetKind)
		})
	}
	tx, err := m.db.BeginTx(ctx, nil)
	if err != nil {
		release()
		return nil, err
	}
	defer tx.Rollback()
	blocked, err := targetBlockedTx(ctx, tx, targetID, targetKind, action, true)
	if err != nil {
		release()
		return nil, err
	}
	if blocked {
		release()
		return nil, ErrTargetActive
	}
	now := time.Now().UTC().UnixMilli()
	preempted := make(map[string]struct{})
	if err := preemptAutoQueuedTx(ctx, tx, targetID, targetKind, action, now, preempted); err != nil {
		release()
		return nil, err
	}
	for autoJobID := range preempted {
		if err := reconcileJob(ctx, tx, autoJobID, now); err != nil {
			release()
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		release()
		return nil, err
	}
	return release, nil
}

func (m *Manager) RecordCompleted(ctx context.Context, record CompletedRecord) error {
	if m == nil || m.db == nil || record.TargetID == "" {
		return nil
	}
	jobID, err := security.RandomID("job")
	if err != nil {
		return err
	}
	itemID, err := security.RandomID("item")
	if err != nil {
		return err
	}
	now := record.CompletedAt
	if now <= 0 {
		now = time.Now().UTC().UnixMilli()
	}
	started := record.StartedAt
	if started <= 0 || started > now {
		started = now
	}
	label := strings.TrimSpace(record.TargetLabel)
	if label == "" {
		label = record.TargetID
	}
	state, succeeded, failed := "succeeded", 1, 0
	code, message := strings.TrimSpace(record.ErrorCode), strings.TrimSpace(record.ErrorMessage)
	if code != "" || message != "" {
		state, succeeded, failed = "failed", 0, 1
		if code == "INTERNAL_ERROR" {
			message = "任务执行失败，请稍后重试"
		}
	}
	writeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), m.completionTimeout)
	defer cancel()
	tx, err := m.db.BeginTx(writeCtx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	trigger := triggerForActor(record.AdminID)
	if record.APIKeyID != "" {
		trigger = "api"
	}
	actor, payload := m.resolveCompletedActorTx(writeCtx, tx, record.AdminID, record.APIKeyID)
	if _, err := tx.ExecContext(writeCtx, `INSERT INTO jobs
        (id, target_kind, action, state, total, pending, running, succeeded, failed, created_by, created_at, started_at, completed_at, trigger_kind)
        VALUES(?, ?, ?, ?, 1, 0, 0, ?, ?, ?, ?, ?, ?, ?)`,
		jobID, record.TargetKind, record.Action, state, succeeded, failed, actor, started, started, now, trigger); err != nil {
		return err
	}
	if _, err := tx.ExecContext(writeCtx, `INSERT INTO job_items
        (id, job_id, target_id, target_label, payload_json, state, attempts, error_code, error_message, started_at, completed_at)
        VALUES(?, ?, ?, ?, ?, ?, 1, NULLIF(?, ''), NULLIF(?, ''), ?, ?)`,
		itemID, jobID, record.TargetID, label, payload, state, code, message, started, now); err != nil {
		return err
	}
	preempted := make(map[string]struct{})
	if err := preemptAutoQueuedTx(writeCtx, tx, record.TargetID, record.TargetKind, record.Action, now, preempted); err != nil {
		return err
	}
	for autoJobID := range preempted {
		if err := reconcileJob(writeCtx, tx, autoJobID, now); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (m *Manager) resolveCompletedActorTx(ctx context.Context, tx *sql.Tx, adminID, apiKeyID string) (any, string) {
	if adminID != "" {
		return adminID, "{}"
	}
	if apiKeyID == "" {
		return nil, "{}"
	}
	payloadBytes, _ := json.Marshal(map[string]string{"api_key_id": apiKeyID})
	var ownerID sql.NullString
	_ = tx.QueryRowContext(ctx, `SELECT a.id FROM api_keys k JOIN admins a ON a.id = k.created_by WHERE k.id = ?`, apiKeyID).Scan(&ownerID)
	if ownerID.Valid && ownerID.String != "" {
		return ownerID.String, string(payloadBytes)
	}
	return nil, string(payloadBytes)
}

func singleFlightKey(targetKind, action, targetID string) string {
	return targetKind + ":" + action + ":" + targetID
}

func (m *Manager) isSingleInFlight(targetKind, action, targetID string) bool {
	if m == nil {
		return false
	}
	m.singleMu.Lock()
	_, active := m.singleInFlight[singleFlightKey(targetKind, action, targetID)]
	m.singleMu.Unlock()
	return active
}
