package job

import (
	"fmt"
	"strings"
)

func batchAuditTargets(items []Item, fallback []Target) []Target {
	if len(items) == 0 {
		return fallback
	}
	targets := make([]Target, 0, len(items))
	for _, item := range items {
		targets = append(targets, Target{ID: item.TargetID, Label: item.TargetLabel})
	}
	return targets
}

func batchAuditSummary(targetKind, action string, targets []Target) string {
	kindLabel := targetKind
	switch targetKind {
	case "token":
		kindLabel = "GPT账号"
	case "dreamina":
		kindLabel = "即梦账号"
	}
	actionLabel := action
	switch action {
	case "check":
		actionLabel = "检查"
	case "refresh":
		actionLabel = "刷新"
	case "enable":
		actionLabel = "启用"
	case "disable":
		actionLabel = "禁用"
	case "delete":
		actionLabel = "删除"
	}
	if len(targets) == 0 {
		return fmt.Sprintf("批量%s %s", actionLabel, kindLabel)
	}
	previewCount := min(len(targets), 3)
	labels := make([]string, 0, previewCount)
	for i := 0; i < previewCount; i++ {
		label := strings.TrimSpace(targets[i].Label)
		if label == "" {
			label = targets[i].ID
		}
		labels = append(labels, label)
	}
	preview := strings.Join(labels, "、")
	if len(targets) > previewCount {
		return fmt.Sprintf("批量%s %d 个 %s：%s 等 %d 个", actionLabel, len(targets), kindLabel, preview, len(targets))
	}
	return fmt.Sprintf("批量%s %d 个 %s：%s", actionLabel, len(targets), kindLabel, preview)
}

func batchAuditTargetLabel(targets []Target) string {
	if len(targets) == 0 {
		return ""
	}
	first := strings.TrimSpace(targets[0].Label)
	if first == "" {
		first = targets[0].ID
	}
	if len(targets) == 1 {
		return first
	}
	return fmt.Sprintf("%s 等 %d 个", first, len(targets))
}

func batchAuditDetails(jobID, targetKind, action string, targets []Target) map[string]any {
	const maxStored = 200
	limit := min(len(targets), maxStored)
	items := make([]map[string]string, 0, limit)
	for i := 0; i < limit; i++ {
		label := strings.TrimSpace(targets[i].Label)
		if label == "" {
			label = targets[i].ID
		}
		items = append(items, map[string]string{"id": targets[i].ID, "label": label})
	}
	return map[string]any{
		"job_id":      jobID,
		"target_kind": targetKind,
		"action":      action,
		"total":       len(targets),
		"targets":     items,
		"truncated":   len(targets) > maxStored,
	}
}
