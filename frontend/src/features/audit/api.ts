import { api } from "@/lib/api";
import { createLatestRequest } from "@/lib/latest-request";

export interface AuditTargetItem {
  id?: string;
  label: string;
  state?: string;
  error_message?: string;
}

export interface AuditAccountSnapshot {
  id?: string;
  name?: string;
  email?: string;
  status?: string;
  check_state?: string;
  has_session_token?: boolean;
  has_session_id?: boolean;
  access_token_masked?: string;
  session_token_masked?: string;
  session_id_masked?: string;
  password_masked?: string;
  access_expires_at?: string;
  session_expires_at?: string;
  credit_balance?: string;
  note?: string;
  last_checked_at?: number;
  last_refreshed_at?: number;
  last_error_code?: string;
  last_error_message?: string;
  created_at?: number;
  updated_at?: number;
}

export interface AuditDetails {
  account?: AuditAccountSnapshot;
  updated_fields?: string[];
  error_code?: string;
  error_message?: string;
  credentials_persisted?: boolean;
  job_id?: string;
  target_kind?: string;
  action?: string;
  state?: string;
  total?: number;
  succeeded?: number;
  failed?: number;
  targets?: AuditTargetItem[];
  truncated?: boolean;
  deleted_count?: number;
  failure_count?: number;
  files?: string[];
  [key: string]: unknown;
}

export interface AuditEntry {
  id: string;
  admin_id?: string;
  admin_username?: string;
  api_key_id?: string;
  api_key_name?: string;
  action: string;
  target_kind: string;
  target_id?: string;
  target_label?: string;
  summary: string;
  has_details?: boolean;
  details?: AuditDetails;
  target_exists?: boolean;
  request_id: string;
  remote_addr: string;
  created_at: number;
}

export interface AuditPageData {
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

export function fetchAuditLogs(params: AuditListParams, signal?: AbortSignal) {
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
  return api<AuditPageData>(`/api/v1/audit-logs?${query}`, { signal });
}

export async function fetchAuditLogDetail(id: string, signal?: AbortSignal) {
  const data = await api<{ entry: AuditEntry }>(`/api/v1/audit-logs/${encodeURIComponent(id)}`, { signal });
  return data.entry;
}

export function createAuditQuery() {
  const request = createLatestRequest();
  return {
    abort: request.abort,
    load(
      params: AuditListParams,
      apply: (page: AuditPageData | null) => void,
      report: (error: unknown) => void,
      settled: () => void,
    ) {
      return request.run(
        (signal) => fetchAuditLogs(params, signal),
        apply,
        (error) => { apply(null); report(error); },
        settled,
      );
    },
  };
}
