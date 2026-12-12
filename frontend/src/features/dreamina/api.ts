import type { AttemptPageData } from "@/components/shared";
import type { JobView } from "@/features/jobs/types";
import { api, createRequestId, downloadApiFile, jsonBody } from "@/lib/api";
import { asRecord } from "./media";
import type { DreaminaAttempt, DreaminaEditView, DreaminaFormValues, DreaminaView } from "./types";

interface DreaminaPageData {
  items: DreaminaView[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

const accountPath = (id: string) => `/api/v1/dreamina/accounts/${encodeURIComponent(id)}`;
const idempotent = () => ({ "Idempotency-Key": createRequestId() });

export function fetchDreaminaAccounts(params: { page: number; pageSize: number; search: string; status: string; checkState: string }, signal?: AbortSignal) {
  const query = new URLSearchParams({ page: String(params.page), page_size: String(params.pageSize), search: params.search });
  if (params.status !== "all") query.set("status", params.status);
  if (params.checkState !== "all") query.set("check_state", params.checkState);
  return api<DreaminaPageData>(`/api/v1/dreamina/accounts?${query}`, { signal });
}

export async function fetchDreaminaAccount(id: string, signal?: AbortSignal) {
  const data = await api<{ account: DreaminaView }>(accountPath(id), { signal });
  return data.account;
}

export async function fetchDreaminaAccountForEdit(id: string, signal?: AbortSignal) {
  const data = await api<{ account: DreaminaEditView }>(`${accountPath(id)}/edit`, { signal });
  return data.account;
}

export function fetchDreaminaAttempts(id: string, params: { page: number; pageSize: number }, signal?: AbortSignal) {
  const query = new URLSearchParams({ page: String(params.page), page_size: String(params.pageSize) });
  return api<AttemptPageData<DreaminaAttempt>>(`${accountPath(id)}/attempts?${query}`, { signal });
}

export function createDreaminaAccount(form: DreaminaFormValues) {
  return api("/api/v1/dreamina/accounts", { method: "POST", headers: idempotent(), ...jsonBody(form) });
}

export async function updateDreaminaAccount(original: DreaminaEditView, form: DreaminaFormValues) {
  const payload: Partial<DreaminaFormValues> & { expected_credential_version?: number } = {};
  const password = form.password.trim();
  const session = form.session_id.trim();
  if (form.password !== original.password && password && password !== original.password) payload.password = password;
  if (form.session_id !== original.session_id && session && session !== original.session_id) payload.session_id = session;
  if (form.email.trim().toLowerCase() !== original.email.trim().toLowerCase()) payload.email = form.email;
  if (payload.email !== undefined || payload.password || payload.session_id) {
    payload.expected_credential_version = original.credential_version;
  }
  if (form.status !== original.status) payload.status = form.status;
  if (form.note.trim() !== original.note.trim()) payload.note = form.note;
  if (!Object.keys(payload).length) return;
  return api(accountPath(original.id), { method: "POST", ...jsonBody(payload) });
}

export function deleteDreaminaAccount(id: string) {
  return api(accountPath(id), { method: "DELETE", ...jsonBody({}) });
}

export function runDreaminaAction(id: string, action: "checks" | "refreshes") {
  return api(`${accountPath(id)}/${action}`, { method: "POST", headers: idempotent(), ...jsonBody({}) });
}

export function createDreaminaBatchJob(action: string, ids: string[]) {
  return api<{ job: JobView }>("/api/v1/dreamina-batch-jobs", { method: "POST", headers: idempotent(), ...jsonBody({ action, ids }) });
}

export function exportDreaminaSessions() {
  return downloadApiFile("/api/v1/dreamina-exports", { method: "POST", ...jsonBody({}) }, "dreamina_sessions_export.zip");
}

export function fetchDreaminaCredit(id: string) {
  // The server records an account check for this GET, even if the detail view closes.
  return api<{ balance: string }>(`${accountPath(id)}/credit`, { keepalive: true });
}

export function claimDreaminaCredit(id: string, idempotencyKey: string) {
  return api<{ operation?: unknown }>(`${accountPath(id)}/credit-claims`, {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
    ...jsonBody({}),
  });
}

export async function fetchDreaminaAssets(id: string, offset: number, count = 50, signal?: AbortSignal) {
  const data = await api<{ assets: unknown }>(`${accountPath(id)}/assets?offset=${offset}&count=${count}`, { signal });
  return asRecord(data.assets);
}
