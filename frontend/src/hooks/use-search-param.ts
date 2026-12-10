import { startTransition, useCallback, useEffect, useState, type SetStateAction } from "react";
import { useLocation, useNavigationType, useSearchParams } from "react-router-dom";

interface SearchEdit { value: string }

export function useSearchParam(debounceMs = 300) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigation = useNavigationType();
  const search = params.get("search") || "";
  const [draft, setDraft] = useState<SearchEdit | null>(null);
  const [ready, setReady] = useState<SearchEdit | null>(null);
  const [previous, setPrevious] = useState(location);
  const [written, setWritten] = useState<{ query: string; edit: SearchEdit } | null>(null);

  if (location.key !== previous.key) {
    setPrevious(location);
    if (navigation === "REPLACE" && written?.query === params.toString()) {
      if (draft === written.edit) setDraft(null);
    } else if (navigation === "POP" || search !== (new URLSearchParams(previous.search).get("search") || "")) {
      setDraft(null);
    }
    if (written) setWritten(null);
  }

  useEffect(() => {
    if (!draft) return;
    // Let an in-flight router transition apply its filters before committing this edit.
    const timer = setTimeout(() => startTransition(() => setReady(draft)), debounceMs);
    return () => clearTimeout(timer);
  }, [draft, debounceMs]);

  useEffect(() => {
    if (!draft || ready !== draft || written) return;
    if (draft.value === search) { setDraft(null); return; }
    const next = new URLSearchParams(params);
    if (draft.value) next.set("search", draft.value);
    else next.delete("search");
    next.delete("page");
    setWritten({ query: next.toString(), edit: draft });
    setParams(next, { replace: true });
  }, [draft, ready, written, params, search, setParams]);

  const setSearchInput = useCallback((change: SetStateAction<string>) => {
    setDraft((current) => {
      const value = current?.value ?? search;
      const next = typeof change === "function" ? change(value) : change;
      return next === value ? current : { value: next };
    });
  }, [search]);

  return { search, searchInput: draft?.value ?? search, setSearchInput };
}
