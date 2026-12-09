import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useDebouncedValue } from "./use-debounced-value";

// 输入框绑定本地 state，防抖后写回 URL；避免 setParams 的异步 transition
// 导致受控 input 光标跳到末尾。
export function useSearchParam(debounceMs = 300) {
  const [params, setParams] = useSearchParams();
  const search = params.get("search") || "";
  const [searchInput, setSearchInput] = useState(search);
  const debouncedInput = useDebouncedValue(searchInput, debounceMs);
  const lastWritten = useRef(search);

  useEffect(() => {
    if (search !== lastWritten.current) {
      lastWritten.current = search;
      setSearchInput(search);
    }
  }, [search]);

  useEffect(() => {
    if (debouncedInput === search) return;
    lastWritten.current = debouncedInput;
    const next = new URLSearchParams(params);
    if (debouncedInput) next.set("search", debouncedInput);
    else next.delete("search");
    next.delete("page");
    setParams(next, { replace: true });
  }, [debouncedInput, search, params, setParams]);

  return { search, searchInput, setSearchInput };
}