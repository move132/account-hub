import { api, jsonBody } from "@/lib/api";
import type { JobView } from "./types";

export interface JobPageData {
  items: JobView[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export interface JobListParams {
  page: number;
  pageSize: number;
  search?: string;
  targetKind?: string;
  action?: string;
  state?: string;
}

export function fetchJobs(params: JobListParams, signal?: AbortSignal) {
  const query = new URLSearchParams({
    page: String(params.page),
    page_size: String(params.pageSize),
  });
  const search = params.search?.trim();
  if (search) query.set("search", search);
  if (params.targetKind && params.targetKind !== "all") query.set("target_kind", params.targetKind);
  if (params.action && params.action !== "all") query.set("action", params.action);
  if (params.state && params.state !== "all") query.set("state", params.state);
  return api<JobPageData>(`/api/v1/jobs?${query}`, { signal });
}

export interface JobDetailPage {
  job: JobView;
  page: number;
  page_size: number;
  total_pages: number;
}

export function fetchJobPage(id: string, page: number, pageSize: number, signal: AbortSignal) {
  const query = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
  return api<JobDetailPage>(`/api/v1/jobs/${encodeURIComponent(id)}?${query}`, { signal });
}

export async function fetchJob(id: string, options: { summary?: boolean; signal?: AbortSignal } = {}) {
  const query = options.summary ? "?summary=true" : "";
  const data = await api<{ job: JobView }>(`/api/v1/jobs/${encodeURIComponent(id)}${query}`, { signal: options.signal });
  return data.job;
}

export async function cancelJob(id: string) {
  const data = await api<{ job: JobView }>(`/api/v1/jobs/${encodeURIComponent(id)}/cancellations`, {
    method: "POST",
    ...jsonBody({}),
  });
  return data.job;
}

export function deleteJob(id: string) {
  return api(`/api/v1/jobs/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function deleteJobs(ids: string[]) {
  return api<{ deleted: number }>("/api/v1/jobs", { method: "DELETE", ...jsonBody({ ids }) });
}
