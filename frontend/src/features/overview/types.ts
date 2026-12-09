export type Provider = "tokens" | "dreamina";

export interface Counts { total: number; enabled: number; disabled: number; valid: number; invalid: number }
export interface OverviewData {
  tokens: Counts;
  dreamina: Counts;
  as_of: number;
}

export type JobStatsRange = "24h" | "7d" | "30d";
export type JobStatsGranularity = "hour" | "day";

export interface JobGroupStats {
  target_kind: "token" | "dreamina";
  action: string;
  jobs: number;
  succeeded: number;
  failed: number;
  cancelled: number;
  in_progress: number;
}
export interface JobDayStats {
  day: number;
  groups: JobGroupStats[];
}
export interface JobStatsData {
  range: JobStatsRange;
  granularity: JobStatsGranularity;
  days: JobDayStats[];
}
