import { api } from "@/lib/api";
import type { JobStatsData, OverviewData } from "./types";

export function fetchOverview(signal?: AbortSignal) {
  return api<OverviewData>("/api/v1/overview", { signal });
}

export function fetchJobStats(signal?: AbortSignal) {
  return api<JobStatsData>("/api/v1/overview/job-stats", { signal });
}
