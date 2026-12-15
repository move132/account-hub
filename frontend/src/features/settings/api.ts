import { api, jsonBody } from "@/lib/api";
import type {
  ApiKeySecret,
  ApiKeyView,
  CleanupResult,
  ProxyTestResult,
  Setting,
  SettingValue,
  WeComNotifyMode,
} from "./types";

const SETTINGS_PATH = "/api/v1/settings";

export function fetchSettings(signal?: AbortSignal) {
  return api<{ settings: Setting[]; api_keys: ApiKeyView[] }>(SETTINGS_PATH, { signal });
}

export function updateSettings(settings: Record<string, SettingValue>) {
  return api<{ settings: Setting[] }>(SETTINGS_PATH, { method: "POST", ...jsonBody({ settings }) });
}

export function createApiKey(name: string) {
  return api<ApiKeySecret>(SETTINGS_PATH, {
    method: "POST",
    ...jsonBody({ api_key_action: { action: "create", name } }),
  });
}

export function deleteApiKey(id: string) {
  return api(SETTINGS_PATH, {
    method: "POST",
    ...jsonBody({ api_key_action: { action: "delete", id } }),
  });
}

export async function cleanupHistory(before: number) {
  const data = await api<{ result: CleanupResult }>("/api/v1/history-log-cleanups", {
    method: "POST",
    ...jsonBody({ before }),
  });
  return data.result;
}

export function testWeComNotification(payload: { mode: WeComNotifyMode; url: string; chat_id?: string }) {
  return api<{ sent: boolean }>("/api/v1/settings/wecom-test", {
    method: "POST",
    ...jsonBody(payload),
  });
}

export async function testProxyConnection(proxyUrl: string, signal?: AbortSignal) {
  const data = await api<{ result: ProxyTestResult }>("/api/v1/settings/proxy-test", {
    method: "POST",
    signal,
    ...jsonBody({ proxy_url: proxyUrl }),
  });
  return data.result;
}
