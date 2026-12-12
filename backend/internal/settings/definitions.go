package settings

import "account-hub/internal/notify"

type Kind string

const (
	Boolean Kind = "boolean"
	Integer Kind = "integer"
	String  Kind = "string"
)

type Option struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

type Definition struct {
	Key          string   `json:"key"`
	Group        string   `json:"group"`
	Label        string   `json:"label"`
	Kind         Kind     `json:"type"`
	DefaultValue any      `json:"default_value"`
	Min          int      `json:"min,omitempty"`
	Max          int      `json:"max,omitempty"`
	Options      []Option `json:"options,omitempty"`
}

var definitions = []Definition{
	{Key: "token_auto_refresh_enabled", Group: "token", Label: "GPT账号自动刷新", Kind: Boolean, DefaultValue: false},
	{Key: "token_refresh_interval_hours", Group: "token", Label: "GPT账号刷新周期（小时）", Kind: Integer, DefaultValue: 168, Min: 1, Max: 216},
	{Key: "token_refresh_batch_size", Group: "token", Label: "GPT账号单次刷新数量", Kind: Integer, DefaultValue: 100, Min: 1, Max: 1000},
	{Key: "token_refresh_account_interval_seconds", Group: "token", Label: "GPT账号刷新间隔（秒）", Kind: Integer, DefaultValue: 6, Min: 1, Max: 300},
	{Key: "dreamina_auto_refresh_enabled", Group: "dreamina", Label: "即梦自动刷新", Kind: Boolean, DefaultValue: false},
	{Key: "dreamina_refresh_interval_days", Group: "dreamina", Label: "即梦刷新周期（天）", Kind: Integer, DefaultValue: 7, Min: 0, Max: 365},
	{Key: "dreamina_refresh_batch_size", Group: "dreamina", Label: "即梦单次刷新数量", Kind: Integer, DefaultValue: 100, Min: 1, Max: 1000},
	{Key: "dreamina_refresh_account_interval_minutes", Group: "dreamina", Label: "即梦账号刷新间隔（分钟）", Kind: Integer, DefaultValue: 2, Min: 1, Max: 60},
	{Key: "proxy_enabled", Group: "network", Label: "启用代理", Kind: Boolean, DefaultValue: false},
	{Key: "proxy_url", Group: "network", Label: "代理地址", Kind: String, DefaultValue: ""},
	{Key: "wecom_notify_enabled", Group: "notification", Label: "启用企业微信通知", Kind: Boolean, DefaultValue: false},
	{
		Key: "wecom_notify_mode", Group: "notification", Label: "通知方式", Kind: String, DefaultValue: string(notify.WeComModeWebhook),
		Options: []Option{
			{Value: string(notify.WeComModeWebhook), Label: "Webhook 群机器人"},
			{Value: string(notify.WeComModeMCP), Label: "MCP 机器人"},
		},
	},
	{Key: "wecom_webhook_url", Group: "notification", Label: "Webhook 地址", Kind: String, DefaultValue: ""},
	{Key: "wecom_notify_url", Group: "notification", Label: "企业微信接口地址", Kind: String, DefaultValue: ""},
	{Key: "wecom_notify_chat_id", Group: "notification", Label: "会话 ID", Kind: String, DefaultValue: ""},
}

type Item struct {
	Definition
	Value any `json:"value"`
}

func definitionFor(key string) (Definition, bool) {
	for _, definition := range definitions {
		if definition.Key == key {
			return definition, true
		}
	}
	return Definition{}, false
}
