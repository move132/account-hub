import { api, ApiError, createRequestId } from "@/lib/api";
import type { ImportPreviewResponse, ImportPreviewRowBase } from "./batch-import-dialog";

interface ImportCommitResponse {
  job: { id: string } | null;
  accepted: number;
  skipped: number;
}

interface ImportAttempt {
  endpoint: string;
  input: string | File;
  signature: string;
  request: RequestInit;
}

function inputSignature(input: string | File): string {
  return typeof input === "string" ? `text:${input}` : `file:${input.name}:${input.size}:${input.lastModified}`;
}

// Keep one unresolved submission in memory for this dialog only.
export function createBatchImportRequest<Row extends ImportPreviewRowBase>() {
  let attempt: ImportAttempt | undefined;

  return async (endpoint: string, input: string | File, action: "preview" | "import") => {
    const signature = inputSignature(input);
    if (endpoint !== attempt?.endpoint || input !== attempt.input || signature !== attempt.signature) {
      attempt = undefined;
    }

    // A lost response may mean the account already exists. A fresh preview
    // must not prevent us from retrieving the original receipt on retry.
    if (!attempt || action === "preview") {
      const form = new FormData();
      if (typeof input === "string") form.set("content", input);
      else form.set("file", input);
      const preview = await api<ImportPreviewResponse<Row>>(`${endpoint}?dry_run=true`, {
        method: "POST",
        body: form,
      });
      if (action === "preview" || preview.invalid > 0) {
        return { preview, retry: Boolean(attempt) };
      }

      // The hash includes the multipart boundary, which changes on each
      // encoding. Preserve both the bytes and the matching Content-Type.
      const encoded = new Response(form);
      attempt = {
        endpoint, input, signature,
        request: {
          method: "POST",
          body: await encoded.arrayBuffer(),
          headers: {
            "Content-Type": encoded.headers.get("Content-Type")!,
            "Idempotency-Key": createRequestId(),
          },
        },
      };
    }
    try {
      const result = await api<ImportCommitResponse>(`${endpoint}?dry_run=false&compact=1`, attempt.request);
      attempt = undefined;
      return { result };
    } catch (error) {
      // Only a rejected import or rolled-back enqueue is safe to resubmit.
      // For uncertain outcomes keep the original key and multipart bytes.
      if (error instanceof ApiError && (
        error.errorCode === "IMPORT_INVALID" || error.errorCode === "IMPORT_HAS_ERRORS" ||
        error.errorCode === "IMPORT_CHECK_FAILED" || error.errorCode === "IMPORT_JOB_FAILED" ||
        error.errorCode === "IDEMPOTENCY_CONFLICT" || error.errorCode === "JOB_DELETED"
      )) {
        attempt = undefined;
      }
      throw error;
    }
  };
}
