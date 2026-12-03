import { api } from "@/lib/api";
import type { OverviewData } from "./trend";

export function fetchOverview(signal?: AbortSignal) {
  return api<OverviewData>("/api/v1/overview", { signal });
}
