import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Card, LoadingPanel, PageHeader } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { createLatestRequest } from "@/lib/latest-request";
import { useToast } from "@/providers/toast-provider";
import { fetchSettings, testProxyConnection, testWeComNotification } from "./api";
import { ApiKeySettings } from "./components/api-key-settings";
import { HistoryCleanupCard } from "./components/history-cleanup-card";
import { SettingGroupCard } from "./components/setting-group-card";
import { createSettingsDraft, prepareSettingsSave } from "./settings-draft";
import type { ApiKeyView, ProxyTestResult, Setting, SettingGroupKey, SettingValue, WeComNotifyMode } from "./types";

const TOP_GROUPS: SettingGroupKey[] = ["token", "dreamina", "network"];

function formatProxyTestSummary(result: ProxyTestResult) {
  const parts = [result.protocol.toUpperCase(), `${result.latency_ms} ms`];
  if (result.exit_ip) {
    parts.push(result.location ? `出口 ${result.exit_ip} (${result.location})` : `出口 ${result.exit_ip}`);
  } else {
    parts.push(`HTTP ${result.status_code}`);
  }
  return parts.join(" · ");
}

export function SettingsPage() {
  const [request] = useState(createLatestRequest);
  const [proxyRequest] = useState(createLatestRequest);
  const [draft, setDraft] = useState(() => createSettingsDraft([]));
  const { items, values } = draft;
  const [apiKeys, setApiKeys] = useState<ApiKeyView[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [testingProxy, setTestingProxy] = useState(false);
  const [proxyFeedback, setProxyFeedback] = useState<{ proxyUrl: string; ok: boolean; text: string } | null>(null);
  const [testingWeCom, setTestingWeCom] = useState(false);
  const { notify } = useToast();

  const load = useCallback(() => {
    setLoading(true);
    setLoadError("");
    return request.run(
      fetchSettings,
      (data) => {
        setDraft(createSettingsDraft(data.settings));
        setApiKeys(data.api_keys ?? []);
      },
      (error) => {
        const message = errorMessage(error);
        setLoadError(message);
        notify("设置加载失败", message, "danger");
      },
      () => setLoading(false),
    );
  }, [notify, request]);

  useEffect(() => {
    void load();
    return request.abort;
  }, [load, request]);

  useEffect(() => proxyRequest.abort, [proxyRequest]);

  const { count: dirtyCount, submit } = prepareSettingsSave(draft);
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
    if (key === "proxy_url") {
      proxyRequest.abort();
      setTestingProxy(false);
      setProxyFeedback(null);
    }
    setDraft((current) => ({ ...current, values: { ...current.values, [key]: value } }));
  };

  const save = () => {
    if (!dirtyCount || saving) return;
    setSaving(true);
    return request.run(
      submit,
      (merge) => {
        setDraft(merge);
        notify("设置已保存");
      },
      (error) => notify("保存失败", errorMessage(error), "danger"),
      () => setSaving(false),
    );
  };

  const proxyUrl = String(values.proxy_url ?? "").trim();
  const canTestProxy = Boolean(proxyUrl) && proxyUrl !== "••••••••";
  const activeProxyFeedback = proxyFeedback?.proxyUrl === proxyUrl ? proxyFeedback : null;

  const runProxyTest = () => {
    if (!canTestProxy) {
      notify("请先填写代理地址", "请输入有效的 HTTP、HTTPS、SOCKS5 或 SOCKS5H 代理地址后再测试", "danger");
      return;
    }
    setTestingProxy(true);
    return proxyRequest.run(
      (signal) => testProxyConnection(proxyUrl, signal),
      (result) => {
        const summary = formatProxyTestSummary(result);
        setProxyFeedback({ proxyUrl, ok: true, text: `连接正常 · ${summary}` });
        notify("代理连接测试成功", summary);
      },
      (error) => {
        const message = errorMessage(error);
        setProxyFeedback({ proxyUrl, ok: false, text: `测试失败：${message}` });
        notify("代理连接测试失败", message, "danger");
      },
      () => setTestingProxy(false),
    );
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
          <Button variant="primary" disabled={!dirtyCount || saving} onClick={() => void save()}>
            {saving ? "保存中…" : `保存设置${dirtyCount ? ` (${dirtyCount})` : ""}`}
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
            footer={
              group === "network" ? (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <p
                    className={
                      activeProxyFeedback
                        ? activeProxyFeedback.ok
                          ? "min-w-0 break-words text-xs text-app-success"
                          : "min-w-0 break-words text-xs text-app-danger"
                        : "text-xs text-app-subtle"
                    }
                  >
                    {activeProxyFeedback ? activeProxyFeedback.text : "使用当前输入框中的代理地址测试连通性"}
                  </p>
                  <Button
                    size="sm"
                    className="shrink-0"
                    disabled={testingProxy || !canTestProxy}
                    onClick={() => void runProxyTest()}
                  >
                    {testingProxy ? "测试中…" : "测试代理"}
                  </Button>
                </div>
              ) : undefined
            }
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
