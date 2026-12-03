import { api, jsonBody } from "@/lib/api";
import type { JobView } from "./types";

interface JobPageData {
  items: JobView[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export function fetchJobs(page: number, pageSize: number) {
  return api<JobPageData>(`/api/v1/jobs?page=${page}&page_size=${pageSize}`);
}

export async function fetchJob(id: string) {
  const data = await api<{ job: JobView }>(`/api/v1/jobs/${id}`);
  return data.job;
}

export async function cancelJob(id: string) {
  const data = await api<{ job: JobView }>(`/api/v1/jobs/${id}/cancellations`, {
    method: "POST",
    ...jsonBody({}),
  });
  return data.job;
}

export function deleteJob(id: string) {
  return api(`/api/v1/jobs/${id}`, { method: "DELETE" });
}

export function deleteJobs(ids: string[]) {
  return api<{ deleted: number }>("/api/v1/jobs", { method: "DELETE", ...jsonBody({ ids }) });
}
