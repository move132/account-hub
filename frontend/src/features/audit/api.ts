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
  total_pages: number;
}

export function fetchAuditLogs(page: number, pageSize: number) {
  return api<AuditPageData>(`/api/v1/audit-logs?page=${page}&page_size=${pageSize}`);
}
