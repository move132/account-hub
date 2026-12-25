import { useCallback } from "react";
import { useSearchParams, type NavigateOptions } from "react-router-dom";
import { parsePageSize } from "@/lib/pagination";
import { useSearchParam } from "./use-search-param";

export function useUrlListParams(debounceMs = 300) {
  const [params, setParams] = useSearchParams();

  const parsedPage = Number.parseInt(params.get("page") ?? "1", 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const pageSize = parsePageSize(params.get("page_size"));
  const { search, searchInput, setSearchInput } = useSearchParam(debounceMs);
  const status = params.get("status") || "all";
  const checkState = params.get("check_state") || "all";

  const updateParam = useCallback(
    (key: "page" | "page_size" | "search" | "status" | "check_state", value: string, options?: NavigateOptions) => {
      if (key === "search") {
        setSearchInput(value);
        return;
      }
      const next = new URLSearchParams(params);
      if (!value || value === "all") next.delete(key);
      else next.set(key, value);
      if (key !== "page") next.set("page", "1");
      setParams(next, options);
    },
    [params, setParams, setSearchInput],
  );

  return {
    page,
    pageSize,
    search,
    searchInput,
    status,
    checkState,
    updateParam,
  };
}