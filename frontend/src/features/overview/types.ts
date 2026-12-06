export type Provider = "tokens" | "dreamina";

export interface Counts { total: number; enabled: number; disabled: number; valid: number; invalid: number }
export interface OverviewData {
  tokens: Counts;
  dreamina: Counts;
  as_of: number;
}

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
  days: JobDayStats[];
}
