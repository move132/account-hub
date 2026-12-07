package app

import (
	"context"
	"log/slog"
	"time"

	"account-hub/internal/dreamina"
	"account-hub/internal/notify"
	"account-hub/internal/settings"
	"account-hub/internal/token"
)

func setupFailureNotifications(
	client *notify.WeComClient,
	settingRepository *settings.Repository,
	tokens *token.Service,
	dreaminaService *dreamina.Service,
	logger *slog.Logger,
) *notify.Dispatcher {
	loadConfig := func(ctx context.Context) (notify.WeComConfig, error) {
		snapshot, err := settingRepository.Snapshot(ctx)
		if err != nil {
			return notify.WeComConfig{}, err
		}
		endpoint := snapshot.WeCom.URL
		if snapshot.WeCom.Mode == notify.WeComModeWebhook {
			endpoint = snapshot.WeCom.WebhookURL
		}
		return notify.WeComConfig{
			Enabled: snapshot.WeCom.Enabled,
			Mode:    snapshot.WeCom.Mode,
			URL:     endpoint,
			ChatID:  snapshot.WeCom.ChatID,
		}, nil
	}
	dispatcher := notify.NewDispatcher(client, loadConfig, 15*time.Second, logger)
	tokens.WithFailureHook(func(failure token.OperationFailure) {
		dispatcher.DispatchFailure(notify.OperationFailure{
			TargetKind:   "token",
			Operation:    failure.Operation,
			TargetID:     failure.TargetID,
			TargetLabel:  failure.TargetLabel,
			ErrorCode:    failure.ErrorCode,
			ErrorMessage: failure.ErrorMessage,
			CompletedAt:  failure.CompletedAt,
		})
	})
	dreaminaService.WithFailureHook(func(failure dreamina.OperationFailure) {
		dispatcher.DispatchFailure(notify.OperationFailure{
			TargetKind:   "dreamina",
			Operation:    failure.Operation,
			TargetID:     failure.TargetID,
			TargetLabel:  failure.TargetLabel,
			ErrorCode:    failure.ErrorCode,
			ErrorMessage: failure.ErrorMessage,
			CompletedAt:  failure.CompletedAt,
		})
	})
	return dispatcher
}
