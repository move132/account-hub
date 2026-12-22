package token

import (
	"fmt"
	"net/http"

	"account-hub/internal/audit"
	"account-hub/internal/auth"
	"account-hub/pkg/httpserver"
	"account-hub/pkg/principal"
)

func tokenAuditLabel(item View) string {
	if item.Email != "" {
		return item.Email
	}
	if item.Name != "" {
		return item.Name
	}
	return item.ID
}

func tokenAuditSummary(prefix string, item View) string {
	display := tokenAuditLabel(item)
	if display != "" && display != item.ID {
		return prefix + "：" + display
	}
	return prefix
}

func tokenAuditDetails(item View, extra map[string]any) map[string]any {
	details := map[string]any{"account": item}
	for k, v := range extra {
		details[k] = v
	}
	return details
}

func updatedTokenFields(input UpdateInput) []string {
	fields := make([]string, 0, 7)
	if input.Name != nil {
		fields = append(fields, "name")
	}
	if input.Email != nil {
		fields = append(fields, "email")
	}
	if input.AccessToken != nil {
		fields = append(fields, "access_token")
	}
	if input.SessionToken != nil {
		fields = append(fields, "session_token")
	}
	if input.AccessExpiresAt != nil {
		fields = append(fields, "access_expires_at")
	}
	if input.Status != nil {
		fields = append(fields, "status")
	}
	if input.Note != nil {
		fields = append(fields, "note")
	}
	return fields
}

func (h *Handler) logDetail(r *http.Request, action, targetID, targetLabel, summary string, details any) {
	if h.audit == nil {
		return
	}
	session, _ := auth.SessionFromContext(r.Context())
	if session.AdminID == "" {
		if caller, ok := principal.FromContext(r.Context()); ok && caller.Kind == principal.APIKey && caller.ID != "" {
			summary = fmt.Sprintf("%s（API Key: %s）", summary, caller.ID)
		}
	}
	entry := audit.Entry{
		AdminID: session.AdminID, Action: action, TargetKind: "token",
		TargetID: targetID, TargetLabel: targetLabel, Summary: summary,
		Details:   audit.MarshalDetails(details),
		RequestID: httpserver.RequestID(r.Context()), RemoteAddr: r.RemoteAddr,
	}
	if err := h.audit.Log(r.Context(), entry); err != nil {
		httpserver.Logger(r.Context()).Error("record account audit", "action", action, "target_id", targetID, "error", err)
	}
}
