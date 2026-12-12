import { useCallback, useLayoutEffect, useState } from "react";
import type { AttemptHistoryState, AttemptPageData, AttemptRecord } from "@/components/shared";
import { ApiError, errorMessage, isSessionExpiredError } from "@/lib/api";
import { createLatestRequest } from "@/lib/latest-request";
import { parsePageSize } from "@/lib/pagination";
import { useToast } from "@/providers/toast-provider";

export interface UseAttemptHistoryResult extends AttemptHistoryState {
  reloadFirstPage: () => void;
}

export type FetchAttemptPage = (
  id: string, params: { page: number; pageSize: number }, signal: AbortSignal,
) => Promise<AttemptPageData>;

export function useAttemptHistory(id: string, fetchPage: FetchAttemptPage): UseAttemptHistoryResult {
  const [query, setQuery] = useState({ targetId: id, page: 1, pageSize: 10, nonce: 0 });
  const page = query.targetId === id ? query.page : 1;
  const { pageSize, nonce } = query;

  const [state, setState] = useState<{
    targetId: string;
    items: AttemptRecord[];
    total: number;
    totalPages: number;
    page: number;
  }>({ targetId: id, items: [], total: 0, totalPages: 0, page: 1 });
  const [loading, setLoading] = useState(true);
  const [request] = useState(createLatestRequest);
  const { notify } = useToast();

  useLayoutEffect(() => {
    if (!id) return;
    setLoading(true);
    void request.run(
      (signal) => fetchPage(id, { page, pageSize }, signal),
      (data) => setState({ targetId: id, items: data.items, total: data.total, totalPages: data.total_pages, page: data.page }),
      (error) => {
        if (!isSessionExpiredError(error) && !(error instanceof ApiError && error.errorCode?.endsWith("_NOT_FOUND"))) {
          notify("执行记录加载失败", errorMessage(error), "danger");
        }
      },
      () => setLoading(false),
    );
    return request.abort;
  }, [id, page, pageSize, nonce, fetchPage, notify, request]);

  const onPageChange = useCallback(
    (nextPage: number) => setQuery((prev) => ({ ...prev, targetId: id, page: Math.max(1, nextPage) })),
    [id],
  );

  const onPageSizeChange = useCallback(
    (nextSize: number) =>
      setQuery((prev) => ({ ...prev, targetId: id, page: 1, pageSize: parsePageSize(nextSize, 10) })),
    [id],
  );

  const reloadFirstPage = useCallback(
    () => setQuery((prev) => ({ ...prev, targetId: id, page: 1, nonce: prev.nonce + 1 })),
    [id],
  );

  const sameTarget = state.targetId === id;
  return {
    items: sameTarget ? state.items : [],
    // The server clamps out-of-range pages, so the controls follow the page it served.
    page: sameTarget ? state.page : page,
    pageSize,
    total: sameTarget ? state.total : 0,
    totalPages: sameTarget ? state.totalPages : 0,
    loading,
    onPageChange,
    onPageSizeChange,
    reloadFirstPage,
  };
}
