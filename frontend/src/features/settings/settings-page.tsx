import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Card, LoadingPanel, PageHeader } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { useToast } from "@/providers/toast-provider";
import { fetchSettings, updateSettings } from "./api";
import { ApiKeySettings } from "./components/api-key-settings";
import { HistoryCleanupCard } from "./components/history-cleanup-card";
import { SettingGroupCard } from "./components/setting-group-card";
import type { ApiKeyView, Setting, SettingGroupKey, SettingValue } from "./types";

const GROUPS: SettingGroupKey[] = ["token", "dreamina", "network"];

const toValues = (settings: Setting[]) => Object.fromEntries(settings.map((item) => [item.key, item.value]));

export function SettingsPage() {
  const [items, setItems] = useState<Setting[]>([]);
  const [values, setValues] = useState<Record<string, SettingValue>>({});
  const [dirty, setDirty] = useState(new Set<string>());
  const [apiKeys, setApiKeys] = useState<ApiKeyView[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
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
    const result: Record<SettingGroupKey, Setting[]> = { token: [], dreamina: [], network: [] };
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

  if (loading) return <LoadingPanel />;

  if (loadError) {
    return (
      <>
        <PageHeader title="系统设置" description="管理 API Key、账号刷新、网络代理与历史日志" />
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
        description="管理 API Key、账号刷新、网络代理与历史日志"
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
        {GROUPS.map((group) => (
          <SettingGroupCard key={group} group={group} items={grouped[group]} values={values} onChange={change} />
        ))}
        <HistoryCleanupCard />
      </div>
    </>
  );
}
