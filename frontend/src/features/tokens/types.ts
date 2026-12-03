import type { AttemptRecord } from "@/components/shared";

export interface TokenView {
  id: string;
  name: string;
  email: string;
  access_token_masked: string;
  session_token_masked: string;
  has_session_token: boolean;
  access_expires_at?: string;
  status: "enabled" | "disabled";
  check_state: "unchecked" | "valid" | "invalid" | "error";
  note: string;
  next_refresh_at?: number;
  last_checked_at?: number;
  last_refreshed_at?: number;
  last_error_code?: string;
  last_error_message?: string;
  version: number;
  created_at: number;
  updated_at: number;
}

export interface TokenEditView extends TokenView {
  access_token: string;
  session_token: string;
}

export interface TokenFormValues {
  name: string;
  email: string;
  access_token: string;
  session_token: string;
  status: "enabled" | "disabled";
  note: string;
}

export interface TokenAttempt extends AttemptRecord {
  completed_at?: number;
}

export interface StorageUsage {
  used_bytes: number;
  allowed_bytes: number;
  remaining_bytes: number;
  is_over_limit: boolean;
  plan_type?: string;
  breakdown_by_file_type: Array<{ file_type: string; used_bytes: number; count: number }>;
}

export interface LibraryFile {
  id: string;
  name: string;
  file_id: string;
  parent_directory_id: string;
  file_size_bytes: number;
  updated_at?: string;
}

export interface LibraryPage {
  items: LibraryFile[];
  cursor?: string;
}

export interface LibraryDeleteResult {
  deleted_library_file_ids: string[];
  deleted_count: number;
  failure_count: number;
  failures: Array<{ library_file_id: string; file_name: string; message: string }>;
}

export interface ConversationSummary {
  id: string;
  title: string;
  create_time?: string;
  update_time?: string;
}

export interface ConversationPage {
  items: ConversationSummary[];
  total: number | null;
  next_offset: number;
  has_more: boolean;
}

export interface ConversationMessage {
  id: string;
  role: string;
  author: string;
  content: string;
  create_time?: string;
  assets: Array<{ file_id: string }>;
}

export interface ConversationDetail extends ConversationSummary {
  messages: ConversationMessage[];
}
