package settings

import (
	"errors"
	"fmt"
	"strings"

	"account-hub/internal/notify"
	"account-hub/pkg/apperror"
	"account-hub/pkg/netconfig"
)

func normalize(definition Definition, value any) (any, error) {
	switch definition.Kind {
	case Boolean:
		boolean, ok := value.(bool)
		if !ok {
			return nil, errors.New("必须是 boolean")
		}
		return boolean, nil
	case Integer:
		var integer int
		switch typed := value.(type) {
		case float64:
			integer = int(typed)
			if float64(integer) != typed {
				return nil, errors.New("必须是整数")
			}
		case int:
			integer = typed
		default:
			return nil, errors.New("必须是整数")
		}
		if integer < definition.Min || integer > definition.Max {
			return nil, fmt.Errorf("必须在 %d 到 %d 之间", definition.Min, definition.Max)
		}
		return integer, nil
	case String:
		text, ok := value.(string)
		if !ok {
			return nil, errors.New("必须是字符串")
		}
		if len(text) > 2048 {
			return nil, errors.New("长度不能超过 2048")
		}
		if definition.Key == "proxy_url" {
			text = strings.TrimSpace(text)
			if text == "••••••••" {
				return nil, errors.New("代理遮罩值不能作为新地址保存")
			}
			if text != "" {
				parsed, err := netconfig.ParseProxyURL(text)
				if err != nil {
					return nil, err
				}
				text = parsed.String()
			}
		}
		if definition.Key == "wecom_notify_mode" {
			mode, err := notify.ParseWeComMode(text)
			if err != nil {
				return nil, err
			}
			return string(mode), nil
		}
		if definition.Key == "wecom_webhook_url" || definition.Key == "wecom_notify_url" || definition.Key == "wecom_notify_chat_id" {
			text = strings.TrimSpace(text)
		}
		if definition.Key == "wecom_webhook_url" && text != "" {
			if _, err := notify.ParseWeComWebhookEndpoint(text); err != nil {
				return nil, err
			}
		}
		if definition.Key == "wecom_notify_url" && text != "" {
			if _, err := notify.ParseWeComMCPEndpoint(text); err != nil {
				return nil, err
			}
		}
		return text, nil
	default:
		return nil, errors.New("不支持的设置类型")
	}
}

func validateProxyURL(raw string) error {
	if strings.TrimSpace(raw) == "" {
		return errors.New("启用代理时必须提供有效代理地址")
	}
	_, err := netconfig.ParseProxyURL(raw)
	return err
}

func ValidateWeComConfig(mode notify.WeComMode, rawURL, chatID string) error {
	return notify.ValidateWeComConfig(mode, rawURL, chatID)
}

// applyUpdates compares decoded settings and normalized inputs, both scalar
// bool, int or string values. Only actual changes can reschedule accounts.
func applyUpdates(current, updates map[string]any) (Change, error) {
	change := Change{Keys: make(map[string]bool, len(updates))}
	for key, value := range updates {
		definition, ok := definitionFor(key)
		if !ok {
			return Change{}, apperror.New(apperror.Validation, fmt.Sprintf("未知设置键: %s", key))
		}
		normalized, err := normalize(definition, value)
		if err != nil {
			return Change{}, apperror.Wrap(apperror.Validation, fmt.Sprintf("%s: %s", key, err), err)
		}
		if current[key] == normalized {
			continue
		}
		current[key] = normalized
		change.Keys[key] = true
	}
	_, proxyEnabledSubmitted := updates["proxy_enabled"]
	_, proxyURLSubmitted := updates["proxy_url"]
	if enabled, _ := current["proxy_enabled"].(bool); enabled && (proxyEnabledSubmitted || proxyURLSubmitted) {
		proxyURL, _ := current["proxy_url"].(string)
		if err := validateProxyURL(proxyURL); err != nil {
			return Change{}, apperror.Wrap(apperror.Validation, err.Error(), err)
		}
	}
	weComChanged := change.Keys["wecom_notify_enabled"] || change.Keys["wecom_notify_mode"] ||
		change.Keys["wecom_webhook_url"] || change.Keys["wecom_notify_url"] || change.Keys["wecom_notify_chat_id"]
	if enabled, _ := current["wecom_notify_enabled"].(bool); enabled && weComChanged {
		mode, _ := current["wecom_notify_mode"].(string)
		targetURL, _ := current["wecom_notify_url"].(string)
		if notify.WeComMode(mode) == notify.WeComModeWebhook {
			targetURL, _ = current["wecom_webhook_url"].(string)
		}
		chatID, _ := current["wecom_notify_chat_id"].(string)
		if err := ValidateWeComConfig(notify.WeComMode(mode), targetURL, chatID); err != nil {
			return Change{}, apperror.Wrap(apperror.Validation, err.Error(), err)
		}
	}
	change.After = snapshotFromValues(current)
	return change, nil
}
