package settings

import (
	"context"
	"time"

	"account-hub/internal/notify"
	"account-hub/pkg/netconfig"
)

type RefreshPolicy struct {
	Enabled         bool
	Interval        time.Duration
	BatchSize       int
	AccountInterval time.Duration
}

type WeComNotification struct {
	Enabled    bool
	Mode       notify.WeComMode
	WebhookURL string
	URL        string
	ChatID     string
}

type Snapshot struct {
	Token    RefreshPolicy
	Dreamina RefreshPolicy
	Proxy    netconfig.Proxy
	WeCom    WeComNotification
}

// Snapshot is the last committed configuration. Callers never share mutable maps.
func (r *Repository) Snapshot(ctx context.Context) (Snapshot, error) {
	if snapshot := r.snapshot.Load(); snapshot != nil {
		return *snapshot, nil
	}
	r.writes.Lock()
	defer r.writes.Unlock()
	if snapshot := r.snapshot.Load(); snapshot != nil {
		return *snapshot, nil
	}
	items, err := r.List(ctx)
	if err != nil {
		return Snapshot{}, err
	}
	snapshot := snapshotFromValues(itemValues(items))
	r.snapshot.Store(&snapshot)
	return snapshot, nil
}

func (r *Repository) ProxyConfig(ctx context.Context) (netconfig.Proxy, error) {
	snapshot, err := r.Snapshot(ctx)
	return snapshot.Proxy, err
}

func snapshotFromValues(values map[string]any) Snapshot {
	wecomMode, err := notify.ParseWeComMode(values["wecom_notify_mode"].(string))
	if err != nil {
		wecomMode = notify.WeComModeWebhook
	}
	return Snapshot{
		Token: RefreshPolicy{Enabled: values["token_auto_refresh_enabled"].(bool), Interval: time.Duration(values["token_refresh_interval_hours"].(int)) * time.Hour,
			BatchSize: values["token_refresh_batch_size"].(int), AccountInterval: time.Duration(values["token_refresh_account_interval_seconds"].(int)) * time.Second},
		Dreamina: RefreshPolicy{Enabled: values["dreamina_auto_refresh_enabled"].(bool), Interval: time.Duration(max(values["dreamina_refresh_interval_days"].(int), 1)) * 24 * time.Hour,
			BatchSize: values["dreamina_refresh_batch_size"].(int), AccountInterval: time.Duration(values["dreamina_refresh_account_interval_minutes"].(int)) * time.Minute},
		Proxy: netconfig.Proxy{Enabled: values["proxy_enabled"].(bool), URL: values["proxy_url"].(string)},
		WeCom: WeComNotification{
			Enabled:    values["wecom_notify_enabled"].(bool),
			Mode:       wecomMode,
			WebhookURL: values["wecom_webhook_url"].(string),
			URL:        values["wecom_notify_url"].(string),
			ChatID:     values["wecom_notify_chat_id"].(string),
		},
	}
}
