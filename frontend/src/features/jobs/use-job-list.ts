import { useCallback, useEffect, useEffectEvent, useState, type SetStateAction } from "react";
import { errorMessage, isSessionExpiredError } from "@/lib/api";
import { useToast } from "@/providers/toast-provider";
import { fetchJobs, type JobListParams, type JobPageData } from "./api";
import { pollJobQuery } from "./job-polling";
import { canDeleteJob } from "./types";

interface ListState {
  query: JobListParams;
  data?: JobPageData;
  selected: Set<string>;
}

const emptySelection = new Set<string>();

export function useJobList(query: JobListParams) {
  const [result, setResult] = useState<ListState>();
  const [version, setVersion] = useState(0);
  const { notify } = useToast();
  const reload = useCallback(() => setVersion((n) => n + 1), []);

  const apply = useEffectEvent((requested: JobListParams, revision: number, data: JobPageData) => {
    if (requested !== query || revision !== version) return;
    const deletable = new Set(data.items.filter(canDeleteJob).map((job) => job.id));
    setResult((current) => {
      const old = current?.query === query ? current.selected : emptySelection;
      return { query, data, selected: new Set([...old].filter((id) => deletable.has(id))) };
    });
  });

  const fail = useEffectEvent((requested: JobListParams, revision: number, error: unknown) => {
    if (requested !== query || revision !== version) return;
    if (!isSessionExpiredError(error)) {
      notify("任务加载失败", errorMessage(error), "danger");
    }
    setResult((current) => current?.query === query ? current : { query, selected: emptySelection });
  });

  useEffect(() => pollJobQuery(
    (signal) => fetchJobs(query, signal),
    (data) => { apply(query, version, data); return true; },
    (error, first) => {
      if (first) fail(query, version, error);
      return true;
    },
  ), [query, version]);

  const setSelected = useCallback((change: SetStateAction<Set<string>>) => {
    setResult((current) => {
      if (!current || current.query !== query) return current;
      const selected = typeof change === "function" ? change(current.selected) : change;
      return { ...current, selected };
    });
  }, [query]);

  const visible = result?.query === query ? result : undefined;
  return { data: visible?.data, loading: !visible, selected: visible?.selected ?? emptySelection, setSelected, reload };
}
