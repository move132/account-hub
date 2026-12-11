import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { errorMessage, isSessionExpiredError } from "@/lib/api";
import { createLatestRequest } from "@/lib/latest-request";
import { useToast } from "@/providers/toast-provider";
import { useAttemptHistory, type FetchAttemptPage } from "./use-attempt-history";

type FetchAccount<T> = (id: string, signal: AbortSignal) => Promise<T>;

function createAccountRequests() {
  const controller = new AbortController();
  return {
    controller,
    detail: createLatestRequest(controller.signal),
    edit: createLatestRequest(controller.signal),
  };
}

export function useAccountDetail<T extends object, TEdit>(
  id: string,
  fetchAccount: FetchAccount<T>,
  fetchForEdit: FetchAccount<TEdit>,
  fetchAttempts: FetchAttemptPage,
) {
  const [item, setItem] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TEdit | null>(null);
  const requests = useRef<ReturnType<typeof createAccountRequests> | null>(null);
  const { notify } = useToast();
  const history = useAttemptHistory(id, fetchAttempts);
  const { reloadFirstPage } = history;

  useLayoutEffect(() => {
    const scope = createAccountRequests();
    requests.current = scope;
    return () => scope.controller.abort();
  }, []);

  const isActive = useCallback(() => requests.current?.controller.signal.aborted === false, []);
  const loadAccount = useCallback((refresh: boolean, update?: (account: T) => T) =>
    requests.current?.detail.run(
      (signal) => {
        if (refresh) reloadFirstPage();
        else setLoading(true);
        return fetchAccount(id, signal);
      },
      (data) => setItem(update ? update(data) : data),
      (error) => {
        if (!isSessionExpiredError(error)) {
          notify("加载失败", errorMessage(error), "danger");
        }
        if (update) setItem((current) => current && update(current));
      },
      () => setLoading(false),
    ), [fetchAccount, id, notify, reloadFirstPage]);

  const openEdit = useCallback(async () => {
    await requests.current?.edit.run(
      (signal) => fetchForEdit(id, signal),
      (data) => { setEditing(data); setFormOpen(true); },
      (error) => {
        if (!isSessionExpiredError(error)) {
          notify("加载编辑信息失败", errorMessage(error), "danger");
        }
      },
    );
  }, [fetchForEdit, id, notify]);

  const reload = useCallback((update?: (account: T) => T) => loadAccount(true, update), [loadAccount]);

  useEffect(() => { void loadAccount(false); }, [loadAccount]);

  return { item, loading, history, formOpen, setFormOpen, editing, openEdit, reload, isActive };
}
