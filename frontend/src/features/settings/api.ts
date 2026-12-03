import { api, jsonBody } from "@/lib/api";
import type { ApiKeySecret, ApiKeyView, CleanupResult, Setting, SettingValue } from "./types";

const SETTINGS_PATH = "/api/v1/settings";

export function fetchSettings() {
  return api<{ settings: Setting[]; api_keys: ApiKeyView[] }>(SETTINGS_PATH);
}

export function updateSettings(settings: Record<string, SettingValue>) {
  return api<{ settings: Setting[] }>(SETTINGS_PATH, { method: "PATCH", ...jsonBody({ settings }) });
}

export function createApiKey(name: string) {
  return api<ApiKeySecret>(SETTINGS_PATH, {
    method: "PATCH",
    ...jsonBody({ api_key_action: { action: "create", name } }),
  });
}

export function deleteApiKey(id: string) {
  return api(SETTINGS_PATH, {
    method: "PATCH",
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
