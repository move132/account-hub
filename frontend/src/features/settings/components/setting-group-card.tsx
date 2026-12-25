import type { ReactNode } from "react";
import { Card, CardHeader, Field, Input, Select, Switch } from "@/components/ui";
import type { Setting, SettingGroupKey, SettingValue, WeComNotifyMode } from "../types";

const groupMeta: Record<SettingGroupKey, { title: string; description: string }> = {
  token: { title: "GPT账号自动刷新", description: "控制 Session Token 刷新节奏" },
  dreamina: { title: "即梦自动刷新", description: "控制账号重新登录和 Session 更新节奏" },
  network: { title: "网络代理", description: "OpenAI 与即梦共同使用的出站代理" },
  notification: { title: "企业微信通知", description: "账号检查或刷新失败时立即发送企业微信 Markdown 通知" },
};

const textFieldMeta: Record<string, { placeholder: string; hint?: string }> = {
  proxy_url: {
    placeholder: "http://127.0.0.1:7890 或 socks5://127.0.0.1:1080",
    hint: "支持 HTTP、HTTPS、SOCKS5 和 SOCKS5H",
  },
  wecom_webhook_url: {
    placeholder: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...",
    hint: "填写企业微信群机器人 Webhook 地址",
  },
  wecom_notify_url: {
    placeholder: "https://qyapi.weixin.qq.com/mcp/v2/bot/msg?apikey=...",
    hint: "填写包含 apikey 参数的企业微信 MCP 通知地址",
  },
  wecom_notify_chat_id: {
    placeholder: "输入企业微信会话 / 群聊 chat_id",
  },
};

const controlMeta: Record<string, { label: string; unit: string }> = {
  token_refresh_interval_hours: { label: "刷新周期", unit: "小时" },
  token_refresh_batch_size: { label: "单次数量", unit: "个" },
  token_refresh_account_interval_seconds: { label: "账号间隔", unit: "秒" },
  dreamina_refresh_interval_days: { label: "刷新周期", unit: "天" },
  dreamina_refresh_batch_size: { label: "单次数量", unit: "个" },
  dreamina_refresh_account_interval_minutes: { label: "账号间隔", unit: "分钟" },
};

export function SettingGroupCard({
  group,
  items,
  values,
  onChange,
  footer,
}: {
  group: SettingGroupKey;
  items: Setting[];
  values: Record<string, SettingValue>;
  onChange: (key: string, value: SettingValue) => void;
  footer?: ReactNode;
}) {
  const meta = groupMeta[group];
  const singleColumn = group === "network" || group === "notification";
  const wecomMode: WeComNotifyMode = values.wecom_notify_mode === "mcp" ? "mcp" : "webhook";
  const visibleItems = items.filter((item) => {
    if (item.type === "boolean") return false;
    if (group === "notification") {
      if (item.key === "wecom_webhook_url" && wecomMode !== "webhook") return false;
      if ((item.key === "wecom_notify_url" || item.key === "wecom_notify_chat_id") && wecomMode !== "mcp") return false;
    }
    return true;
  });
  return (
    <Card className="min-w-0">
      <CardHeader
        title={meta.title}
        description={meta.description}
        action={
          <div className="flex shrink-0 items-center gap-2 pt-0.5">
            {items
              .filter((item) => item.type === "boolean")
              .map((item) => (
                <div key={item.key} className="flex items-center gap-2">
                  <span className="hidden whitespace-nowrap text-xs text-app-subtle sm:inline">
                    {values[item.key] ? "已开启" : "已关闭"}
                  </span>
                  <Switch
                    aria-label={item.label}
                    checked={Boolean(values[item.key])}
                    onCheckedChange={(value) => onChange(item.key, value)}
                  />
                </div>
              ))}
          </div>
        }
      />
      <div className={singleColumn ? "grid gap-3 p-3 sm:p-4" : "grid grid-cols-3 gap-2 p-3 sm:gap-3 sm:p-4"}>
        {visibleItems.map((item) => (
          <SettingControl
            key={item.key}
            item={item}
            value={values[item.key]}
            onChange={(value) => onChange(item.key, value)}
          />
        ))}
        {footer}
      </div>
    </Card>
  );
}

function SettingControl({
  item,
  value,
  onChange,
}: {
  item: Setting;
  value: SettingValue;
  onChange: (value: SettingValue) => void;
}) {
  const presentation = controlMeta[item.key];
  const textMeta = textFieldMeta[item.key];
  const range = item.type === "integer" && item.max !== undefined ? `${item.min ?? 0}–${item.max}` : undefined;
  const label = presentation?.label ?? item.label;

  if (item.options && item.options.length > 0) {
    return (
      <Field label={label} hint={textMeta?.hint}>
        <Select
          ariaLabel={label}
          value={String(value ?? item.default_value ?? "")}
          onValueChange={(next) => onChange(next)}
          options={item.options}
        />
      </Field>
    );
  }

  return (
    <Field
      label={
        range ? (
          <span className="flex min-h-9 flex-wrap content-start items-baseline justify-between gap-x-1.5 gap-y-0.5 sm:min-h-0">
            <span>{label}</span>
            <span className="ml-auto shrink-0 whitespace-nowrap text-xs font-normal text-app-subtle">{range}</span>
          </span>
        ) : (
          label
        )
      }
      hint={textMeta?.hint}
    >
      <div className="relative min-w-0">
        <Input
          name={item.key}
          aria-label={label}
          autoComplete="off"
          type={item.type === "integer" ? "number" : "text"}
          min={item.min}
          max={item.max}
          value={String(value ?? "")}
          placeholder={textMeta?.placeholder}
          className={
            presentation
              ? "pr-9 tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              : undefined
          }
          onChange={(event) => {
            const raw = event.target.value;
            if (item.type !== "integer") {
              onChange(raw);
              return;
            }
            onChange(raw === "" ? "" : Number(raw));
          }}
        />
        {presentation && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs font-normal text-app-subtle"
          >
            {presentation.unit}
          </span>
        )}
      </div>
    </Field>
  );
}
