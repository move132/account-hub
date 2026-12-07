export type SettingValue = boolean | number | string;
export type SettingGroupKey = "token" | "dreamina" | "network" | "notification";

export interface Setting {
  key: string;
  group: SettingGroupKey;
  label: string;
  type: "boolean" | "integer" | "string";
  value: SettingValue;
  default_value: SettingValue;
  min?: number;
  max?: number;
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
