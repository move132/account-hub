import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Card, LoadingPanel, PageHeader } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { useToast } from "@/providers/toast-provider";
import { fetchSettings, testWeComNotification, updateSettings } from "./api";
import { ApiKeySettings } from "./components/api-key-settings";
import { HistoryCleanupCard } from "./components/history-cleanup-card";
import { SettingGroupCard } from "./components/setting-group-card";
import type { ApiKeyView, Setting, SettingGroupKey, SettingValue, WeComNotifyMode } from "./types";

const TOP_GROUPS: SettingGroupKey[] = ["token", "dreamina", "network"];

const toValues = (settings: Setting[]) => Object.fromEntries(settings.map((item) => [item.key, item.value]));

export function SettingsPage() {
  const [items, setItems] = useState<Setting[]>([]);
  const [values, setValues] = useState<Record<string, SettingValue>>({});
  const [dirty, setDirty] = useState(new Set<string>());
  const [apiKeys, setApiKeys] = useState<ApiKeyView[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [testingWeCom, setTestingWeCom] = useState(false);
  const { notify } = useToast();

  const applySettings = (settings: Setting[]) => {
    setItems(settings);
    setValues(toValues(settings));
    setDirty(new Set());
  };

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const data = await fetchSettings();
      applySettings(data.settings);
      setApiKeys(data.api_keys ?? []);
    } catch (error) {
      const message = errorMessage(error);
      setLoadError(message);
      notify("设置加载失败", message, "danger");
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const dirtyCount = dirty.size;
  useEffect(() => {
    if (dirtyCount === 0) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirtyCount]);

  const grouped = useMemo(() => {
    const result: Record<SettingGroupKey, Setting[]> = { token: [], dreamina: [], network: [], notification: [] };
    for (const item of items) result[item.group]?.push(item);
    return result;
  }, [items]);

  const change = (key: string, value: SettingValue) => {
    setValues((current) => ({ ...current, [key]: value }));
    setDirty((current) => new Set(current).add(key));
  };

  const save = async () => {
    if (!dirty.size) return;
    setSaving(true);
    try {
      const updates = Object.fromEntries([...dirty].map((key) => [key, values[key]]));
      const data = await updateSettings(updates);
      applySettings(data.settings);
      notify("设置已保存");
    } catch (error) {
      notify("保存失败", errorMessage(error), "danger");
    } finally {
      setSaving(false);
    }
  };

  const wecomMode: WeComNotifyMode = values.wecom_notify_mode === "mcp" ? "mcp" : "webhook";
  const wecomWebhookUrl = String(values.wecom_webhook_url ?? "").trim();
  const wecomMcpUrl = String(values.wecom_notify_url ?? "").trim();
  const wecomChatId = String(values.wecom_notify_chat_id ?? "").trim();
  const canTestWeCom = wecomMode === "webhook" ? Boolean(wecomWebhookUrl) : Boolean(wecomMcpUrl && wecomChatId);

  const sendWeComTest = async () => {
    if (!canTestWeCom) {
      notify(
        "请先填写配置",
        wecomMode === "webhook" ? "请输入企业微信 Webhook 地址后再测试" : "请输入企业微信接口地址和会话 ID 后再测试",
        "danger",
      );
      return;
    }
    setTestingWeCom(true);
    try {
      await testWeComNotification({
        mode: wecomMode,
        url: wecomMode === "webhook" ? wecomWebhookUrl : wecomMcpUrl,
        chat_id: wecomMode === "mcp" ? wecomChatId : "",
      });
      notify("测试通知已发送", "请前往企业微信查看测试消息");
    } catch (error) {
      notify("测试发送失败", errorMessage(error), "danger");
    } finally {
      setTestingWeCom(false);
    }
  };

  if (loading) return <LoadingPanel />;

  if (loadError) {
    return (
      <>
        <PageHeader title="系统设置" description="管理 API Key、账号刷新、网络代理、企业微信通知与历史日志" />
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <p role="alert" className="text-sm text-app-danger">
            设置加载失败：{loadError}
          </p>
          <Button onClick={() => void load()}>重试</Button>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="系统设置"
        description="管理 API Key、账号刷新、网络代理、企业微信通知与历史日志"
        actions={
          <Button variant="primary" disabled={!dirty.size || saving} onClick={() => void save()}>
            {saving ? "保存中…" : `保存设置${dirty.size ? ` (${dirty.size})` : ""}`}
          </Button>
        }
      />
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="min-w-0 lg:col-span-2">
          <ApiKeySettings keys={apiKeys} onKeysChange={setApiKeys} />
        </div>
        {TOP_GROUPS.map((group) => (
          <SettingGroupCard
            key={group}
            group={group}
            items={grouped[group]}
            values={values}
            onChange={change}
          />
        ))}
        <HistoryCleanupCard />
        <div className="min-w-0 lg:col-span-2">
          <SettingGroupCard
            group="notification"
            items={grouped.notification}
            values={values}
            onChange={change}
            footer={
              <div className="flex items-center justify-between gap-2 pt-1">
                <p className="text-xs text-app-subtle">
                  {wecomMode === "webhook"
                    ? "使用当前输入框中的 Webhook 地址发送测试消息"
                    : "使用当前输入框中的地址和会话 ID 发送测试消息"}
                </p>
                <Button
                  size="sm"
                  disabled={testingWeCom || !canTestWeCom}
                  onClick={() => void sendWeComTest()}
                >
                  {testingWeCom ? "发送中…" : "发送测试通知"}
                </Button>
              </div>
            }
          />
        </div>
      </div>
    </>
  );
}
