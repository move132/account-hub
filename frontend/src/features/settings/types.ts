export type SettingValue = boolean | number | string;
export type SettingGroupKey = "token" | "dreamina" | "network" | "notification";
export type WeComNotifyMode = "webhook" | "mcp";

export interface SettingOption {
  value: string;
  label: string;
}

export interface Setting {
  key: string;
  group: SettingGroupKey;
  label: string;
  type: "boolean" | "integer" | "string";
  value: SettingValue;
  default_value: SettingValue;
  min?: number;
  max?: number;
  options?: SettingOption[];
}

export interface ApiKeyView {
  id: string;
  name: string;
  key_masked: string;
  created_at: number;
  last_used_at: number | null;
}

export interface ApiKeySecret {
  api_key: ApiKeyView;
  secret: string;
}

export interface CleanupResult {
  audit_logs: number;
  token_attempts: number;
  dreamina_attempts: number;
  jobs: number;
}

export interface ProxyTestResult {
  protocol: string;
  target_url: string;
  status_code: number;
  latency_ms: number;
  exit_ip?: string;
  location?: string;
}
