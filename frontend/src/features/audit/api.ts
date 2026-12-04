import { api } from "@/lib/api";

export interface AuditEntry {
  id: string;
  api_key_id?: string;
  action: string;
  target_kind: string;
  target_id?: string;
  summary: string;
  request_id: string;
  remote_addr: string;
  created_at: number;
}

interface AuditPageData {
  items: AuditEntry[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export interface AuditListParams {
  page: number;
  pageSize: number;
  search?: string;
  targetKind?: string;
  action?: string;
  from?: number;
  to?: number;
}

export function fetchAuditLogs(params: AuditListParams) {
  const query = new URLSearchParams({
    page: String(params.page),
    page_size: String(params.pageSize),
  });
  const search = params.search?.trim();
  if (search) query.set("search", search);
  if (params.targetKind && params.targetKind !== "all") query.set("target_kind", params.targetKind);
  if (params.action && params.action !== "all") query.set("action", params.action);
  if (params.from !== undefined && Number.isFinite(params.from)) query.set("from", String(params.from));
  if (params.to !== undefined && Number.isFinite(params.to)) query.set("to", String(params.to));
  return api<AuditPageData>(`/api/v1/audit-logs?${query}`);
}
