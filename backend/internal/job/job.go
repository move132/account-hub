package job

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"time"

	"account-hub/internal/idempotency"
	"account-hub/pkg/apperror"
	"account-hub/pkg/security"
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

// Submission is the application-facing command shared by HTTP and scheduling.
type Submission struct {
	TargetKind, Action, ActorID, Route, IdempotencyKey, RequestHash string
	Targets                                                         []Target
}

type CompletedRecord struct {
	TargetKind, Action, AdminID, APIKeyID string
	TargetID, TargetLabel                 string
	ErrorCode, ErrorMessage               string
	StartedAt, CompletedAt                int64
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
        (id, target_kind, action, state, total, pending, created_by, created_at)
        VALUES(?, ?, ?, 'queued', ?, ?, ?, ?)`, jobID, targetKind, action, len(targets), len(targets), actor, now); err != nil {
		return Job{}, false, err
	}
	created := 0
	preemptedJobs := make(map[string]struct{})
	for _, target := range targets {
		if target.ID != "" {
			if m.isSingleInFlight(targetKind, action, target.ID) {
				continue
			}
			if actorID == "" {
				var active int
				err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM job_items i JOIN jobs j ON j.id = i.job_id
                WHERE i.target_id = ? AND j.target_kind = ? AND j.action = ?
                AND i.state IN ('queued', 'running') AND j.state IN ('queued', 'running')`, target.ID, targetKind, action).Scan(&active)
				if err != nil {
					return Job{}, false, err
				}
				if active > 0 {
					continue
				}
			} else {
				// Recovery clears started_at but preserves attempts and the item ID.
				var blocking int
				err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM job_items i JOIN jobs j ON j.id = i.job_id
                WHERE i.target_id = ? AND j.target_kind = ? AND j.action = ?
                AND j.state IN ('queued', 'running')
                AND (i.state = 'running' OR (i.state = 'queued' AND (j.created_by IS NOT NULL OR i.attempts > 0)))`,
					target.ID, targetKind, action).Scan(&blocking)
				if err != nil {
					return Job{}, false, err
				}
				if blocking > 0 {
					continue
				}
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
	// Imports enter through HTTP idempotency. Persist their operation reference
	// with the job, before the response middleware can be interrupted.
	receipt := Job{ID: jobID, TargetKind: targetKind, Action: action, State: "queued", Total: created,
		Pending: created, CreatedBy: actorID, Trigger: triggerForActor(actorID), CreatedAt: now}
	recoveryBody, err := json.Marshal(map[string]any{"code": 202, "success": true, "data": map[string]any{
		"job":      receipt,
		"accepted": created, "idempotent_replay": true}, "msg": "任务已创建", "ts": now})
	if err != nil {
		return Job{}, false, err
	}
	if err := idempotency.AttachResourceTx(ctx, tx, "job", jobID, string(recoveryBody)); err != nil {
		return Job{}, false, err
	}

	if err := tx.Commit(); err != nil {
		return Job{}, false, err
	}
	m.signal(targetKind)
	return receipt, false, nil
}

const jobColumns = `id, target_kind, action, state, total, pending, running,
    succeeded, failed, cancelled, created_by, created_at, started_at, completed_at, cancel_requested`

type rowScanner interface{ Scan(...any) error }

func scanJob(row rowScanner) (Job, error) {
	var result Job
	var createdBy sql.NullString
	var started, completed sql.NullInt64
	err := row.Scan(&result.ID, &result.TargetKind, &result.Action, &result.State, &result.Total, &result.Pending, &result.Running,
		&result.Succeeded, &result.Failed, &result.Cancelled, &createdBy, &result.CreatedAt, &started, &completed, &result.CancelRequested)
	if errors.Is(err, sql.ErrNoRows) {
		return Job{}, ErrNotFound
	}
	if err != nil {
		return Job{}, err
	}
	result.CreatedBy = createdBy.String
	result.Trigger = triggerForActor(result.CreatedBy)
	if started.Valid {
		result.StartedAt = &started.Int64
	}
	if completed.Valid {
		result.CompletedAt = &completed.Int64
	}
	return result, nil
}
func (m *Manager) GetSummary(ctx context.Context, id string) (Job, error) {
	return scanJob(m.db.QueryRowContext(ctx, "SELECT "+jobColumns+" FROM jobs WHERE id=?", id))
}

func (m *Manager) Get(ctx context.Context, id string) (Job, error) {
	detail, err := m.readDetail(ctx, id, 1, 0)
	return detail.Job, err
}

type ListFilter struct {
	Page       int
	PageSize   int
	Search     string
	TargetKind string
	Action     string
	State      string
}

func escapeLike(value string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(value)
}

func (m *Manager) List(ctx context.Context, filter ListFilter) ([]Job, int, error) {
	if filter.Page < 1 {
		filter.Page = 1
	}
	if filter.PageSize < 1 || filter.PageSize > 500 {
		filter.PageSize = 20
	}
	where := []string{"1=1"}
	args := make([]any, 0, 9)
	if search := strings.TrimSpace(filter.Search); search != "" {
		pattern := "%" + escapeLike(search) + "%"
		where = append(where, `(jobs.id LIKE ? ESCAPE '\' OR EXISTS (
			SELECT 1 FROM job_items i
			LEFT JOIN tokens t ON jobs.target_kind = 'token' AND t.id = i.target_id
			LEFT JOIN dreamina_accounts d ON jobs.target_kind = 'dreamina' AND d.id = i.target_id
			WHERE i.job_id = jobs.id AND (
				i.target_label LIKE ? ESCAPE '\'
				OR COALESCE(i.target_id, '') LIKE ? ESCAPE '\'
				OR COALESCE(t.email, '') LIKE ? ESCAPE '\'
				OR COALESCE(t.name, '') LIKE ? ESCAPE '\'
				OR COALESCE(d.email, '') LIKE ? ESCAPE '\'
			)
		))`)
		args = append(args, pattern, pattern, pattern, pattern, pattern, pattern)
	}
	switch filter.TargetKind {
	case "token", "dreamina":
		where = append(where, "jobs.target_kind = ?")
		args = append(args, filter.TargetKind)
	}
	switch filter.Action {
	case "import", "check", "refresh", "enable", "disable", "delete":
		where = append(where, "jobs.action = ?")
		args = append(args, filter.Action)
	}
	switch filter.State {
	case "queued", "running", "succeeded", "partially_succeeded", "failed", "cancelled":
		where = append(where, "jobs.state = ?")
		args = append(args, filter.State)
	}
	clause := strings.Join(where, " AND ")
	var total int
	if err := m.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM jobs WHERE "+clause, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	queryArgs := append(append([]any{}, args...), filter.PageSize, (filter.Page-1)*filter.PageSize)
	rows, err := m.db.QueryContext(ctx, "SELECT "+jobColumns+" FROM jobs WHERE "+clause+" ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?", queryArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	result := make([]Job, 0, filter.PageSize)
	for rows.Next() {
		item, err := scanJob(rows)
		if err != nil {
			return nil, 0, err
		}
		result = append(result, item)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	if err := m.fillSingleTargets(ctx, result); err != nil {
		return nil, 0, err
	}
	return result, total, nil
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

func itemTargetSource(targetKind string) (idExpr, labelExpr, joinClause string) {
	switch targetKind {
	case "token":
		return "COALESCE(t.id, '')",
			"CASE WHEN COALESCE(t.email, '') <> '' THEN t.email WHEN COALESCE(t.name, '') <> '' THEN t.name ELSE i.target_label END",
			"LEFT JOIN tokens t ON t.id = i.target_id"
	case "dreamina":
		return "COALESCE(d.id, '')",
			"CASE WHEN COALESCE(d.email, '') <> '' THEN d.email ELSE i.target_label END",
			"LEFT JOIN dreamina_accounts d ON d.id = i.target_id"
	}
	return "COALESCE(i.target_id, '')", "i.target_label", ""
}

func readItems(ctx context.Context, tx *sql.Tx, jobID, targetKind string, limit, offset int) ([]Item, error) {
	idExpr, labelExpr, joinClause := itemTargetSource(targetKind)
	query := `SELECT i.id, i.job_id, ` + idExpr + `, ` + labelExpr + `, i.payload_json,
        i.state, i.attempts, COALESCE(i.error_code, ''), COALESCE(i.error_message, ''), i.started_at, i.completed_at
        FROM job_items i ` + joinClause + ` WHERE i.job_id = ? ORDER BY i.rowid LIMIT ? OFFSET ?`
	rows, err := tx.QueryContext(ctx, query, jobID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var items []Item
	for rows.Next() {
		var item Item
		var started, completed sql.NullInt64
		if err := rows.Scan(&item.ID, &item.JobID, &item.TargetID, &item.TargetLabel, &item.PayloadJSON,
			&item.State, &item.Attempts, &item.ErrorCode, &item.ErrorMessage, &started, &completed); err != nil {
			return nil, err
		}
		if started.Valid {
			item.StartedAt = &started.Int64
		}
		if completed.Valid {
			item.CompletedAt = &completed.Int64
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (m *Manager) fillSingleTargets(ctx context.Context, jobs []Job) error {
	type targetSummary struct {
		id, label string
		apiKey    bool
	}
	byKind := make(map[string][]int)
	for index := range jobs {
		if jobs[index].Total == 1 {
			byKind[jobs[index].TargetKind] = append(byKind[jobs[index].TargetKind], index)
		}
	}
	for kind, indexes := range byKind {
		idExpr, labelExpr, joinClause := itemTargetSource(kind)
		targets := make(map[string]targetSummary, len(indexes))
		for start := 0; start < len(indexes); start += 400 {
			batch := indexes[start:min(start+400, len(indexes))]
			args := make([]any, len(batch))
			for i, index := range batch {
				args[i] = jobs[index].ID
			}
			placeholders := strings.TrimSuffix(strings.Repeat("?,", len(args)), ",")
			rows, err := m.db.QueryContext(ctx, `SELECT i.job_id, `+idExpr+`, `+labelExpr+`, i.payload_json FROM job_items i `+joinClause+
				` WHERE i.job_id IN (`+placeholders+`) ORDER BY i.rowid`, args...)
			if err != nil {
				return err
			}
			for rows.Next() {
				var jobID, payloadJSON string
				var summary targetSummary
				if err := rows.Scan(&jobID, &summary.id, &summary.label, &payloadJSON); err != nil {
					rows.Close()
					return err
				}
				summary.apiKey = hasAPIKeyPayload(payloadJSON)
				if _, exists := targets[jobID]; !exists {
					targets[jobID] = summary
				}
			}
			err = rows.Err()
			rows.Close()
			if err != nil {
				return err
			}
		}
		for _, index := range indexes {
			summary := targets[jobs[index].ID]
			jobs[index].TargetID = summary.id
			jobs[index].TargetLabel = summary.label
			if summary.apiKey {
				jobs[index].Trigger = "api"
			}
		}
	}
	return nil
}

func (m *Manager) Delete(ctx context.Context, id string) error {
	_, err := m.DeleteMany(ctx, []string{id})
	return err
}

func (m *Manager) DeleteMany(ctx context.Context, ids []string) (int, error) {
	unique := make([]string, 0, len(ids))
	seen := make(map[string]struct{}, len(ids))
	for _, id := range ids {
		if id == "" {
			continue
		}
		if _, exists := seen[id]; exists {
			continue
		}
		seen[id] = struct{}{}
		unique = append(unique, id)
	}
	if len(unique) == 0 {
		return 0, ErrNoSelection
	}
	tx, err := m.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	for _, id := range unique {
		var state string
		var running int
		if err := tx.QueryRowContext(ctx, "SELECT state, running FROM jobs WHERE id = ?", id).Scan(&state, &running); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return 0, ErrNotFound
			}
			return 0, err
		}
		if state == "queued" || state == "running" || running > 0 {
			return 0, ErrActive
		}
	}
	for _, id := range unique {
		if _, err := tx.ExecContext(ctx, "DELETE FROM idempotency_keys WHERE resource_type = 'job' AND resource_id = ?", id); err != nil {
			return 0, err
		}
		result, err := tx.ExecContext(ctx, "DELETE FROM jobs WHERE id = ?", id)
		if err != nil {
			return 0, err
		}
		changed, err := result.RowsAffected()
		if err != nil {
			return 0, err
		}
		if changed == 0 {
			return 0, ErrNotFound
		}
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return len(unique), nil
}

func (m *Manager) ActiveAutoItems(ctx context.Context, targetKind, action string) (int, error) {
	var count int
	err := m.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM job_items i JOIN jobs j ON j.id = i.job_id
        WHERE j.target_kind = ? AND j.action = ? AND j.created_by IS NULL
        AND i.state IN ('queued', 'running') AND j.state IN ('queued', 'running')`, targetKind, action).Scan(&count)
	return count, err
}

func preemptAutoQueuedTx(ctx context.Context, tx *sql.Tx, targetID, targetKind, action string, now int64, affected map[string]struct{}) error {
	rows, err := tx.QueryContext(ctx, `SELECT i.id, i.job_id FROM job_items i JOIN jobs j ON j.id = i.job_id
        WHERE i.target_id = ? AND j.target_kind = ? AND j.action = ?
        AND j.created_by IS NULL AND i.state = 'queued' AND i.attempts = 0 AND j.state IN ('queued', 'running')`, targetID, targetKind, action)
	if err != nil {
		return err
	}
	type queuedRef struct{ itemID, jobID string }
	var refs []queuedRef
	for rows.Next() {
		var ref queuedRef
		if err := rows.Scan(&ref.itemID, &ref.jobID); err != nil {
			rows.Close()
			return err
		}
		refs = append(refs, ref)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	for _, ref := range refs {
		if _, err := tx.ExecContext(ctx, `UPDATE job_items SET state = 'cancelled', completed_at = ? WHERE id = ? AND state = 'queued' AND attempts = 0`, now, ref.itemID); err != nil {
			return err
		}
		affected[ref.jobID] = struct{}{}
	}
	return nil
}

func (m *Manager) executor(kind, action string) (registeredExecutor, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	executor, found := m.executors[kind+":"+action]
	return executor, found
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
		})
	}
	tx, err := m.db.BeginTx(ctx, nil)
	if err != nil {
		release()
		return nil, err
	}
	defer tx.Rollback()
	var blocking int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM job_items i JOIN jobs j ON j.id = i.job_id
        WHERE i.target_id = ? AND j.target_kind = ? AND j.action = ?
        AND j.state IN ('queued', 'running')
        AND (i.state = 'running' OR (i.state = 'queued' AND (j.created_by IS NOT NULL OR i.attempts > 0)))`,
		targetID, targetKind, action).Scan(&blocking); err != nil {
		release()
		return nil, err
	}
	if blocking > 0 {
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
	actor, payload := m.resolveCompletedActorTx(writeCtx, tx, record.AdminID, record.APIKeyID)
	if _, err := tx.ExecContext(writeCtx, `INSERT INTO jobs
        (id, target_kind, action, state, total, pending, running, succeeded, failed, created_by, created_at, started_at, completed_at)
        VALUES(?, ?, ?, ?, 1, 0, 0, ?, ?, ?, ?, ?, ?)`,
		jobID, record.TargetKind, record.Action, state, succeeded, failed, actor, started, started, now); err != nil {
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

func triggerForActor(createdBy string) string {
	if strings.TrimSpace(createdBy) != "" {
		return "manual"
	}
	return "auto"
}

func hasAPIKeyPayload(payloadJSON string) bool {
	if payloadJSON == "" || payloadJSON == "{}" {
		return false
	}
	var payload struct {
		APIKeyID string `json:"api_key_id"`
	}
	return json.Unmarshal([]byte(payloadJSON), &payload) == nil && strings.TrimSpace(payload.APIKeyID) != ""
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
