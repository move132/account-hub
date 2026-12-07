import { useCallback } from "react";
import { useSearchParams, type NavigateOptions } from "react-router-dom";
import { parsePageSize } from "@/lib/pagination";
import { useDebouncedValue } from "./use-debounced-value";

export function useUrlListParams(debounceMs = 300) {
  const [params, setParams] = useSearchParams();

  const page = Math.max(1, Number(params.get("page") || 1));
  const pageSize = parsePageSize(params.get("page_size"));
  const search = params.get("search") || "";
  const status = params.get("status") || "all";
  const checkState = params.get("check_state") || "all";
  const debouncedSearch = useDebouncedValue(search, debounceMs);

  const updateParam = useCallback(
    (key: "page" | "page_size" | "search" | "status" | "check_state", value: string, options?: NavigateOptions) => {
      const next = new URLSearchParams(params);
      if (!value || value === "all") next.delete(key);
      else next.set(key, value);
      if (key !== "page") next.set("page", "1");
      setParams(next, options);
    },
    [params, setParams],
  );

  return {
    page,
    pageSize,
    search,
    debouncedSearch,
    status,
    checkState,
    updateParam,
  };
}
