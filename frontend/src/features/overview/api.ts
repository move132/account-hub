import { api } from "@/lib/api";
import type { JobStatsData, JobStatsRange, OverviewData } from "./types";

export function fetchOverview(signal?: AbortSignal) {
  return api<OverviewData>("/api/v1/overview", { signal });
}

export function fetchJobStats(range: JobStatsRange, signal?: AbortSignal) {
  return api<JobStatsData>(`/api/v1/overview/job-stats?range=${encodeURIComponent(range)}`, { signal });
}
