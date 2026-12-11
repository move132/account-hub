import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import { errorMessage, isSessionExpiredError } from "@/lib/api";
import { useToast } from "@/providers/toast-provider";
import { useUrlListParams } from "./use-url-list-params";

type AccountListQuery = { page: number; pageSize: number; search: string; status: string; checkState: string };
type AccountPage<T> = { items: T[]; total: number; total_pages: number };

export function useAccountList<T extends { id: string }>(
  fetchPage: (query: AccountListQuery, signal: AbortSignal) => Promise<AccountPage<T>>,
  errorTitle: string,
) {
  const params = useUrlListParams();
  const { page, pageSize, search, status, checkState, updateParam } = params;
  const query = useMemo(() => ({ page, pageSize, search, status, checkState }), [page, pageSize, search, status, checkState]);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ query: AccountListQuery; version: number; data?: AccountPage<T> }>();
  const [selectionQuery, setSelectionQuery] = useState(query);
  const [selected, setSelected] = useState(() => new Set<string>());
  const { notify } = useToast();

  if (selectionQuery !== query) {
    setSelectionQuery(query);
    setSelected(new Set());
  }

  const reload = useCallback(() => setVersion((current) => current + 1), []);

  const applyResponse = useEffectEvent((
    requestedQuery: AccountListQuery,
    requestedVersion: number,
    response: { data: AccountPage<T> } | { error: unknown },
  ) => {
    if (requestedQuery !== query || requestedVersion !== version) return;
    if ("error" in response) {
      if (!isSessionExpiredError(response.error)) {
        notify(errorTitle, errorMessage(response.error), "danger");
      }
      setResult((current) => ({ query, version, data: current?.query === query ? current.data : undefined }));
      return;
    }

    const { data } = response;
    const lastPage = Math.max(data.total_pages, 1);
    if (page > lastPage) {
      updateParam("page", String(lastPage), { replace: true });
      return;
    }

    setResult({ query, version, data });
    setSelected((current) => {
      if (current.size === 0) return current;
      const visibleIds = new Set(data.items.map((item) => item.id));
      const next = new Set([...current].filter((id) => visibleIds.has(id)));
      return next.size === current.size ? current : next;
    });
  });

  useEffect(() => {
    const controller = new AbortController();
    void fetchPage(query, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) applyResponse(query, version, { data });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) applyResponse(query, version, { error });
      },
    );
    return () => controller.abort();
  }, [query, version, fetchPage]);

  const data = result?.query === query ? result.data : undefined;
  return {
    ...params,
    items: data?.items ?? [],
    total: data?.total ?? 0,
    totalPages: data?.total_pages ?? 0,
    loading: result?.query !== query || result.version !== version,
    selected,
    setSelected,
    reload,
  };
}
