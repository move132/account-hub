package job

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"time"

	"account-hub/internal/idempotency"
	"account-hub/pkg/apperror"
	"account-hub/pkg/security"
)

// Submission is the application-facing command shared by HTTP and scheduling.
type Submission struct {
	TargetKind, Action, ActorID, Route, IdempotencyKey, RequestHash string
	Targets                                                         []Target
	// OnEnqueued persists a caller-specific receipt before this transaction commits.
	OnEnqueued func(context.Context, *sql.Tx, Job) error
}

func (m *Manager) Submit(ctx context.Context, command Submission) (Job, bool, error) {
	receipt, replay, err := m.Enqueue(ctx, command)
	if err != nil {
		return Job{}, false, err
	}
	detail, err := m.Get(ctx, receipt.ID)
	return detail, replay, err
}

type Target struct {
	ID      string
	Label   string
	Payload any
}

func RequestHash(value any) string {
	body, _ := json.Marshal(value)
	hash := sha256.Sum256(body)
	return hex.EncodeToString(hash[:])
}

func (m *Manager) Create(ctx context.Context, targetKind, action, actorID, route, idempotencyKey, requestHash string, targets []Target) (Job, bool, error) {
	return m.Submit(ctx, Submission{TargetKind: targetKind, Action: action, ActorID: actorID,
		Route: route, IdempotencyKey: idempotencyKey, RequestHash: requestHash, Targets: targets})
}

// Enqueue returns a receipt once the job and its items are committed.
func (m *Manager) Enqueue(ctx context.Context, command Submission) (Job, bool, error) {
	targetKind, action, actorID := command.TargetKind, command.Action, command.ActorID
	route, idempotencyKey, requestHash, targets := command.Route, command.IdempotencyKey, command.RequestHash, command.Targets
	if len(targets) == 0 {
		return Job{}, false, apperror.New(apperror.Validation, "至少选择一个目标")
	}
	if _, found := m.executor(targetKind, action); !found {
		return Job{}, false, apperror.New(apperror.Validation, fmt.Sprintf("不支持的批量动作: %s", action))
	}
	key, err := idempotency.NormalizeKey(idempotencyKey)
	if err != nil {
		return Job{}, false, err
	}
	idempotencyKey = key
	request := idempotency.Request{ActorID: actorID, Route: route, Key: key, Hash: requestHash}

	jobID, err := security.RandomID("job")
	if err != nil {
		return Job{}, false, err
	}
	now := time.Now().UTC().UnixMilli()
	tx, err := m.db.BeginTx(ctx, nil)
	if err != nil {
		return Job{}, false, err
	}
	defer tx.Rollback()
	store := idempotency.NewStore(m.db)
	if idempotencyKey != "" {
		if _, err := tx.ExecContext(ctx, `DELETE FROM idempotency_keys WHERE actor_id=? AND route=? AND key=? AND expires_at<=?`, actorID, route, key, now); err != nil {
			return Job{}, false, err
		}
		existing, found, err := store.LookupTx(ctx, tx, request)
		if err != nil {
			return Job{}, false, err
		}
		if found {
			if existing.ResourceType != "job" || existing.ResourceID == "" {
				return Job{}, false, idempotency.ErrUncertain
			}
			// Release the single SQLite connection before reading the committed job.
			if err := tx.Rollback(); err != nil {
				return Job{}, false, err
			}
			result, err := m.GetSummary(ctx, existing.ResourceID)
			return result, true, err
		}
	}
	var actor any
	if actorID != "" {
		actor = actorID
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO jobs
        (id, target_kind, action, state, total, pending, created_by, created_at, trigger_kind)
        VALUES(?, ?, ?, 'queued', ?, ?, ?, ?, ?)`, jobID, targetKind, action, len(targets), len(targets), actor, now, triggerForActor(actorID)); err != nil {
		return Job{}, false, err
	}
	created := 0
	preemptedJobs := make(map[string]struct{})
	for _, target := range targets {
		if target.ID != "" {
			if m.isSingleInFlight(targetKind, action, target.ID) {
				continue
			}
			manual := actorID != ""
			blocked, err := targetBlockedTx(ctx, tx, target.ID, targetKind, action, manual)
			if err != nil {
				return Job{}, false, err
			}
			if blocked {
				continue
			}
			if manual {
				if err := preemptAutoQueuedTx(ctx, tx, target.ID, targetKind, action, now, preemptedJobs); err != nil {
					return Job{}, false, err
				}
			}
		}
		itemID, err := security.RandomID("item")
		if err != nil {
			return Job{}, false, err
		}
		payload, err := json.Marshal(target.Payload)
		if err != nil {
			return Job{}, false, fmt.Errorf("encode job payload: %w", err)
		}
		if target.Payload == nil {
			payload = []byte("{}")
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO job_items
            (id, job_id, target_id, target_label, payload_json, state) VALUES(?, ?, NULLIF(?, ''), ?, ?, 'queued')`,
			itemID, jobID, target.ID, target.Label, string(payload)); err != nil {
			return Job{}, false, err
		}
		created++
	}
	if created == 0 {
		return Job{}, false, apperror.New(apperror.Conflict, "所选目标已有相同的执行中任务")
	}
	for autoJobID := range preemptedJobs {
		if err := reconcileJob(ctx, tx, autoJobID, now); err != nil {
			return Job{}, false, err
		}
	}
	if created != len(targets) {
		if _, err := tx.ExecContext(ctx, "UPDATE jobs SET total = ?, pending = ? WHERE id = ?", created, created, jobID); err != nil {
			return Job{}, false, err
		}
	}
	if idempotencyKey != "" {
		if err := store.PutTx(ctx, tx, request, idempotency.Result{Status: 202, ResourceType: "job", ResourceID: jobID}); err != nil {
			return Job{}, false, err
		}
	}
	receipt := Job{ID: jobID, TargetKind: targetKind, Action: action, State: "queued", Total: created,
		Pending: created, CreatedBy: actorID, Trigger: triggerForActor(actorID), CreatedAt: now}
	if command.OnEnqueued != nil {
		if err := command.OnEnqueued(ctx, tx, receipt); err != nil {
			return Job{}, false, err
		}
	}

	if err := tx.Commit(); err != nil {
		return Job{}, false, err
	}
	m.signal(targetKind)
	return receipt, false, nil
}

// Replay is intentionally called before resolving current target state. A
// completed delete command remains replayable after its targets cease to exist.
func (m *Manager) Replay(ctx context.Context, actor, route, key, hash string) (Job, bool, error) {
	key, err := idempotency.NormalizeKey(key)
	if err != nil {
		return Job{}, false, err
	}
	if key == "" {
		return Job{}, false, nil
	}
	record, found, err := idempotency.NewStore(m.db).Lookup(ctx, idempotency.Request{ActorID: actor, Route: route, Key: key, Hash: hash})
	if err != nil || !found {
		return Job{}, false, err
	}
	if record.ResourceType != "job" || record.ResourceID == "" {
		return Job{}, false, idempotency.ErrUncertain
	}
	result, err := m.Get(ctx, record.ResourceID)
	return result, true, err
}
