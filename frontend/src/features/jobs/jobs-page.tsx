import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams, type NavigateOptions } from "react-router-dom";
import { Card, ConfirmDialog, DataTable, LoadingPanel, PageHeader, Pagination } from "@/components/ui";
import { useSearchParam } from "@/hooks/use-search-param";
import { errorMessage } from "@/lib/api";
import { parsePageSize } from "@/lib/pagination";
import { operationLabel, targetKindLabel } from "@/lib/status";
import { useToast } from "@/providers/toast-provider";
import { deleteJob } from "./api";
import { JobBatchActions } from "./components/job-batch-actions";
import { jobColumns } from "./components/job-columns";
import { JobDetailDialog } from "./components/job-detail-dialog";
import { JobFilters, type JobFilterKey } from "./components/job-filters";
import { canDeleteJob, type JobView } from "./types";
import { useJobList } from "./use-job-list";

export function JobsPage() {
  const [params, setParams] = useSearchParams();
  const rawPage = Number(params.get("page"));
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const pageSize = parsePageSize(params.get("page_size"));
  const { search, searchInput, setSearchInput } = useSearchParam();
  const targetKind = params.get("target_kind") || "all";
  const action = params.get("action") || "all";
  const state = params.get("state") || "all";
  const hasActiveFilters = Boolean(searchInput.trim()) || targetKind !== "all" || action !== "all" || state !== "all";

  const query = useMemo(() => ({ page, pageSize, search, targetKind, action, state }),
    [page, pageSize, search, targetKind, action, state]);
  const { data, loading, selected, setSelected, reload } = useJobList(query);
  const jobs = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.total_pages ?? 0;
  const [detail, setDetail] = useState<JobView | null>(null);
  const [deleting, setDeleting] = useState<JobView | null>(null);
  const { notify } = useToast();

  const updateParam = useCallback(
    (key: JobFilterKey | "page" | "page_size", value: string, options?: NavigateOptions) => {
      if (key !== "page") setSelected(new Set());
      if (key === "search") {
        setSearchInput(value);
        return;
      }
      const next = new URLSearchParams(params);
      if (!value || value === "all") next.delete(key);
      else next.set(key, value);
      if (key !== "page") next.delete("page");
      setParams(next, options);
    },
    [params, setParams, setSearchInput, setSelected],
  );

  const resetFilters = useCallback(() => {
    setSearchInput("");
    const next = new URLSearchParams();
    const rawPageSize = params.get("page_size");
    if (rawPageSize) next.set("page_size", rawPageSize);
    setSelected(new Set());
    setParams(next);
  }, [params, setParams, setSearchInput, setSelected]);

  useEffect(() => {
    if (data && page > Math.max(data.total_pages, 1)) {
      updateParam("page", String(Math.max(data.total_pages, 1)), { replace: true });
    }
  }, [data, page, updateParam]);

  const changePageSize = (value: number) => {
    updateParam("page_size", String(parsePageSize(value)));
  };

  const columns = useMemo(() => jobColumns(setDetail, setDeleting), []);

  const onDeleted = (ids: string[]) => {
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids) next.delete(id);
      return next;
    });
    reload();
  };

  const remove = async () => {
    if (!deleting) return;
    const id = deleting.id;
    try {
      await deleteJob(id);
      setDeleting(null);
      notify("任务已删除");
      onDeleted([id]);
    } catch (error) {
      notify("删除失败", errorMessage(error), "danger");
    }
  };

  return (
    <>
      <PageHeader title="任务记录" description={`查看单条检查刷新、批量操作与后台定时任务 · 共 ${total} 个任务`} />
      <Card>
        <JobFilters
          searchInput={searchInput}
          targetKind={targetKind}
          action={action}
          state={state}
          updateParam={updateParam}
          resetFilters={hasActiveFilters ? resetFilters : undefined}
        />
        {loading ? (
          <LoadingPanel />
        ) : (
          <DataTable
            columns={columns}
            rows={jobs}
            selected={selected}
            onSelectionChange={setSelected}
            isRowSelectable={canDeleteJob}
            emptyText={hasActiveFilters ? "没有符合筛选条件的任务" : "暂无任务记录"}
          />
        )}
        <Pagination
          page={page}
          totalPages={totalPages}
          pageSize={pageSize}
          onPageSizeChange={changePageSize}
          onPageChange={(value) => updateParam("page", String(value))}
        />
      </Card>
      {selected.size > 0 && <JobBatchActions selected={selected} onDeleted={onDeleted} />}
      {detail && <JobDetailDialog key={detail.id} initialJob={detail} onClose={() => setDetail(null)} onChanged={reload} />}
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(value) => !value && setDeleting(null)}
        title="删除任务记录"
        description={`确定删除这条${deleting ? `${targetKindLabel(deleting.target_kind)}${operationLabel(deleting.action)}` : ""}任务记录？任务明细也会一并删除，此操作无法撤销。`}
        confirmLabel="删除"
        danger
        onConfirm={() => void remove()}
      />
    </>
  );
}
