import type { AttemptPageData } from "@/components/shared";
import type { JobView } from "@/features/jobs/types";
import { api, createRequestId, downloadApiFile, jsonBody } from "@/lib/api";
import { contentPath } from "./content-utils";
import type {
  ConversationDetail,
  ConversationPage,
  LibraryDeleteResult,
  LibraryFile,
  LibraryPage,
  StorageUsage,
  TokenAttempt,
  TokenEditView,
  TokenFormValues,
  TokenView,
} from "./types";

interface TokenPageData {
  items: TokenView[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export function fetchTokens(params: { page: number; pageSize: number; search: string; status: string; checkState: string }, signal?: AbortSignal) {
  const query = new URLSearchParams({
    page: String(params.page),
    page_size: String(params.pageSize),
    search: params.search,
  });
  if (params.status !== "all") query.set("status", params.status);
  if (params.checkState !== "all") query.set("check_state", params.checkState);
  return api<TokenPageData>(`/api/v1/tokens?${query}`, { signal });
}

export async function fetchToken(id: string, signal?: AbortSignal) {
  const data = await api<{ token: TokenView }>(`/api/v1/tokens/${encodeURIComponent(id)}`, { signal });
  return data.token;
}

export async function fetchTokenForEdit(id: string, signal?: AbortSignal) {
  const data = await api<{ token: TokenEditView }>(`/api/v1/tokens/${encodeURIComponent(id)}/edit`, { signal });
  return data.token;
}

export function fetchTokenAttempts(id: string, params: { page: number; pageSize: number }, signal?: AbortSignal) {
  const query = new URLSearchParams({ page: String(params.page), page_size: String(params.pageSize) });
  return api<AttemptPageData<TokenAttempt>>(`/api/v1/tokens/${encodeURIComponent(id)}/attempts?${query}`, { signal });
}

export function createToken(form: TokenFormValues) {
  return api("/api/v1/tokens", {
    method: "POST",
    headers: { "Idempotency-Key": createRequestId() },
    ...jsonBody(form),
  });
}

export async function updateToken(original: TokenEditView, form: TokenFormValues) {
  const payload: Partial<TokenFormValues> & { expected_credential_version?: number } = {};
  const access = form.access_token.trimStart().replace(/^Bearer /, "").trim();
  const session = form.session_token.trim();
  if (form.access_token !== original.access_token && access && access !== original.access_token) {
    payload.access_token = access;
  }
  if (form.session_token !== original.session_token && session && session !== original.session_token) payload.session_token = session;
  if (payload.access_token || payload.session_token) payload.expected_credential_version = original.credential_version;
  if (form.name.trim() !== original.name.trim()) payload.name = form.name;
  if (form.email.trim().toLowerCase() !== original.email.trim().toLowerCase()) payload.email = form.email;
  if (form.status !== original.status) payload.status = form.status;
  if (form.note.trim() !== original.note.trim()) payload.note = form.note;
  if (!Object.keys(payload).length) return;
  return api(`/api/v1/tokens/${encodeURIComponent(original.id)}`, { method: "POST", ...jsonBody(payload) });
}

export function deleteToken(id: string) {
  return api(`/api/v1/tokens/${encodeURIComponent(id)}`, { method: "DELETE", ...jsonBody({}) });
}

export function runTokenAction(id: string, action: "checks" | "refreshes") {
  return api(`/api/v1/tokens/${encodeURIComponent(id)}/${action}`, {
    method: "POST",
    headers: { "Idempotency-Key": createRequestId() },
    ...jsonBody({}),
  });
}

export function createTokenBatchJob(action: string, ids: string[]) {
  return api<{ job: JobView }>("/api/v1/token-batch-jobs", {
    method: "POST",
    headers: { "Idempotency-Key": createRequestId() },
    ...jsonBody({ action, ids }),
  });
}

export function exportTokens(ids: string[]) {
  return downloadApiFile("/api/v1/token-exports", { method: "POST", ...jsonBody({ ids }) }, "access_tokens.txt");
}

export async function fetchTokenStorageUsage(tokenId: string, signal?: AbortSignal) {
  const data = await api<{ usage: StorageUsage }>(`${contentPath(tokenId)}/storage`, { signal });
  return data.usage;
}

export function fetchTokenLibraryFiles(tokenId: string, cursor: string | null, signal?: AbortSignal) {
  const query = new URLSearchParams();
  if (cursor) query.set("cursor", cursor);
  return api<LibraryPage>(`${contentPath(tokenId)}/library/files?${query}`, { signal });
}

export function deleteTokenLibraryFiles(tokenId: string, files: LibraryFile[], signal?: AbortSignal) {
  return api<LibraryDeleteResult>(`${contentPath(tokenId)}/library/deletions`, {
    method: "POST",
    signal,
    headers: { "Idempotency-Key": createRequestId() },
    ...jsonBody({
      files: files.map((file) => ({
        library_file_id: file.id,
        file_id: file.file_id,
        parent_directory_id: file.parent_directory_id,
        file_name: file.name,
      })),
    }),
  });
}

export function fetchTokenConversations(tokenId: string, offset: number, limit = 30, signal?: AbortSignal) {
  return api<ConversationPage>(`${contentPath(tokenId)}/conversations?offset=${offset}&limit=${limit}`, { signal });
}

export async function fetchTokenConversation(tokenId: string, conversationId: string, signal?: AbortSignal) {
  const data = await api<{ conversation: ConversationDetail }>(
    `${contentPath(tokenId)}/conversations/${encodeURIComponent(conversationId)}`,
    { signal },
  );
  return data.conversation;
}

export async function fetchTokenImage(tokenId: string, fileId: string, signal?: AbortSignal): Promise<string> {
  const data = await api<{ image: { data_url: string } }>(
    `${contentPath(tokenId)}/files/${encodeURIComponent(fileId)}/image`,
    { signal },
  );
  if (!/^data:image\/(png|jpeg|webp|gif|avif);base64,/.test(data.image.data_url)) {
    throw new Error("图片格式不支持预览");
  }
  return data.image.data_url;
}
