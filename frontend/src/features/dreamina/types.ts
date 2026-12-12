import type { AttemptRecord } from "@/components/shared";

export interface DreaminaView {
  id: string;
  email: string;
  password_masked: string;
  session_id_masked: string;
  has_session_id: boolean;
  session_expires_at?: string;
  status: "enabled" | "disabled";
  check_state: "unchecked" | "valid" | "invalid" | "error";
  credit_balance?: string;
  note: string;
  next_refresh_at?: number;
  last_checked_at?: number;
  last_refreshed_at?: number;
  last_error_code?: string;
  last_error_message?: string;
  created_at: number;
  updated_at: number;
}

export interface DreaminaEditView extends DreaminaView {
  credential_version: number;
  password: string;
  session_id: string;
}

export interface DreaminaFormValues {
  email: string;
  password: string;
  session_id: string;
  status: "enabled" | "disabled";
  note: string;
}

export type DreaminaAttempt = AttemptRecord;
