package accountimport

import (
	"context"

	"account-hub/internal/job"
	"account-hub/pkg/apperror"
)

type Row[Input any] struct {
	Line            int
	Input           Input
	Errors          []string
	Duplicate       bool
	DuplicateReason string
}

type Report struct {
	Rows       []map[string]any `json:"rows"`
	Total      int              `json:"total"`
	Valid      int              `json:"valid"`
	Invalid    int              `json:"invalid"`
	Duplicates int              `json:"duplicates"`
}

type Plan[Input any] struct {
	Report Report
	rows   []Row[Input]
}

func NewPlan[Input any](rows []Row[Input], previewFields func(Input) map[string]any) Plan[Input] {
	report := Report{Rows: make([]map[string]any, 0, len(rows)), Total: len(rows)}
	for _, row := range rows {
		status := "new"
		switch {
		case len(row.Errors) > 0:
			status = "invalid"
			report.Invalid++
		case row.Duplicate:
			status = "duplicate"
			report.Duplicates++
		default:
			report.Valid++
		}
		preview := previewFields(row.Input)
		preview["line"] = row.Line
		preview["result_status"] = status
		preview["errors"] = row.Errors
		preview["duplicate_reason"] = row.DuplicateReason
		report.Rows = append(report.Rows, preview)
	}
	return Plan[Input]{Report: report, rows: rows}
}

type JobCreator interface {
	Enqueue(context.Context, job.Submission) (job.Job, bool, error)
}

type Submission struct {
	Job      *job.Job `json:"job"`
	Accepted int      `json:"accepted"`
	Skipped  int      `json:"skipped"`
	Replay   bool     `json:"idempotent_replay,omitempty"`
}

func (p Plan[Input]) Submit(ctx context.Context, jobs JobCreator, kind, actorID, route string, label func(Input) string) (Submission, error) {
	result := Submission{Accepted: p.Report.Valid, Skipped: p.Report.Duplicates}
	if p.Report.Invalid > 0 {
		return result, apperror.New(apperror.Validation, "导入内容存在错误，请先修正")
	}
	if p.Report.Valid == 0 {
		return result, nil
	}
	targets := make([]job.Target, 0, p.Report.Valid)
	for _, row := range p.rows {
		if !row.Duplicate && len(row.Errors) == 0 {
			targets = append(targets, job.Target{Label: label(row.Input), Payload: row.Input})
		}
	}
	created, _, err := jobs.Enqueue(ctx, job.Submission{
		TargetKind: kind, Action: "import", ActorID: actorID, Route: route, Targets: targets,
		OnEnqueued: result.saveReceipt,
	})
	if err != nil {
		return Submission{}, err
	}
	result.Job = &created
	return result, nil
}
