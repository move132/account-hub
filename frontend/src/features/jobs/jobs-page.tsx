import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Eye from "lucide-react/dist/esm/icons/eye.mjs";
import Trash2 from "lucide-react/dist/esm/icons/trash-2.mjs";
import {
  ActionMenu,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  Input,
  LoadingPanel,
  PageHeader,
  Pagination,
  Progress,
  Select,
  type Column,
} from "@/components/ui";
import { useSearchParam } from "@/hooks/use-search-param";
import { errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { parsePageSize } from "@/lib/pagination";
import { operationLabel, resultStatusLabel, resultStatusTone, targetKindLabel } from "@/lib/status";
import { useToast } from "@/providers/toast-provider";
import { cancelJob, deleteJob, deleteJobs, fetchJob, fetchJobs } from "./api";
import { JobDetailDialog } from "./components/job-detail-dialog";
import { accountPath, canDeleteJob, isJobActive, jobProcessed, jobTriggerLabel, type JobView } from "./types";

const targetKindOptions = [
  { value: "all", label: "全部类型" },
  { value: "token", label: "GPT账号" },
  { value: "dreamina", label: "即梦账号" },
];

const actionOptions = [
  { value: "all", label: "全部动作" },
  { value: "import", label: "导入" },
  { value: "check", label: "检查" },
  { value: "refresh", label: "刷新" },
  { value: "enable", label: "启用" },
  { value: "disable", label: "禁用" },
  { value: "delete", label: "删除" },
];

const stateOptions = [
  { value: "all", label: "全部状态" },
  { value: "queued", label: "排队中" },
  { value: "running", label: "执行中" },
  { value: "succeeded", label: "成功" },
  { value: "partially_succeeded", label: "部分成功" },
  { value: "failed", label: "失败" },
  { value: "cancelled", label: "已取消" },
];

type JobFilterKey = "page" | "page_size" | "search" | "target_kind" | "action" | "state";

export function JobsPage() {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get("page") || 1));
  const pageSize = parsePageSize(params.get("page_size"));
  const { search, searchInput, setSearchInput } = useSearchParam();
  const targetKind = params.get("target_kind") || "all";
  const action = params.get("action") || "all";
  const state = params.get("state") || "all";
  const hasActiveFilters = Boolean(searchInput.trim()) || targetKind !== "all" || action !== "all" || state !== "all";

  const [jobs, setJobs] = useState<JobView[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<JobView | null>(null);
  const [deleting, setDeleting] = useState<JobView | null>(null);
  const [selected, setSelected] = useState(new Set<string>());
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const { notify } = useToast();
  const detailId = detail?.id;
  const detailActive = detail ? isJobActive(detail) : false;

  const updateParam = useCallback(
    (key: JobFilterKey, value: string) => {
      if (key !== "page") setSelected(new Set());
      if (key === "search") {
        setSearchInput(value);
        return;
      }
      const next = new URLSearchParams(params);
      if (!value || value === "all") next.delete(key);
      else next.set(key, value);
      if (key !== "page") next.delete("page");
      setParams(next);
    },
    [params, setParams, setSearchInput],
  );

  const resetFilters = useCallback(() => {
    const next = new URLSearchParams();
    const rawPageSize = params.get("page_size");
    if (rawPageSize) next.set("page_size", rawPageSize);
    setSelected(new Set());
    setParams(next);
  }, [params, setParams]);

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      try {
        const data = await fetchJobs({
          page,
          pageSize,
          search,
          targetKind,
          action,
          state,
        });
        setJobs(data.items);
        setTotal(data.total);
        setTotalPages(data.total_pages);
        const deletable = new Set(data.items.filter(canDeleteJob).map((job) => job.id));
        setSelected((current) => {
          if (current.size === 0) return current;
          const next = new Set([...current].filter((id) => deletable.has(id)));
          return next.size === current.size ? current : next;
        });
      } catch (error) {
        if (!quiet) notify("任务加载失败", errorMessage(error), "danger");
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [page, pageSize, search, targetKind, action, state, notify],
  );

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(true), 3000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!detailId || !detailActive) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const latest = await fetchJob(detailId);
        if (!cancelled) setDetail((current) => (current?.id === detailId ? latest : current));
      } catch {
        // Ignore transient errors during background polling.
      }
    }, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [detailId, detailActive]);

  const changePageSize = (value: number) => {
    updateParam("page_size", String(parsePageSize(value)));
  };

  const open = useCallback(
    async (job: JobView) => {
      try {
        setDetail(await fetchJob(job.id));
      } catch (error) {
        notify("任务加载失败", errorMessage(error), "danger");
      }
    },
    [notify],
  );

  const cancel = async (job: JobView) => {
    try {
      setDetail(await cancelJob(job.id));
      notify("任务已取消", undefined, "warning");
      await load(true);
    } catch (error) {
      notify("取消失败", errorMessage(error), "danger");
    }
  };

  const remove = async () => {
    if (!deleting) return;
    const id = deleting.id;
    try {
      await deleteJob(id);
      setDeleting(null);
      setSelected((current) => {
        if (!current.has(id)) return current;
        const next = new Set(current);
        next.delete(id);
        return next;
      });
      notify("任务已删除");
      if (jobs.length === 1 && page > 1) updateParam("page", String(page - 1));
      else await load(true);
    } catch (error) {
      notify("删除失败", errorMessage(error), "danger");
    }
  };

  const removeSelected = async () => {
    const ids = [...selected];
    if (ids.length === 0) return;
    try {
      const data = await deleteJobs(ids);
      setBatchDeleteOpen(false);
      setSelected(new Set());
      notify(`已删除 ${data.deleted} 个任务`);
      const remainingOnPage = jobs.filter((job) => !selected.has(job.id)).length;
      if (remainingOnPage === 0 && page > 1) updateParam("page", String(page - 1));
      else await load(true);
    } catch (error) {
      notify("批量删除失败", errorMessage(error), "danger");
    }
  };

  const columns = useMemo<Array<Column<JobView>>>(
    () => [
      {
        key: "job",
        header: "任务",
        render: (job) => (
          <div>
            <div className="h-auto cursor-pointer p-0 font-mono text-xs" onClick={() => void open(job)}>
              {job.id}
            </div>
            <p className="mt-1 text-xs text-app-subtle">
              {targetKindLabel(job.target_kind)} · {operationLabel(job.action)} · {jobTriggerLabel(job)}
            </p>
          </div>
        ),
      },
      {
        key: "target",
        header: "目标账号",
        render: (job) => {
          if (job.total !== 1 || !job.target_label) {
            return <span className="text-xs text-app-subtle">—</span>;
          }
          const path = accountPath(job.target_kind, job.target_id);
          if (!path) {
            return (
              <span className="block max-w-60 truncate text-xs" title={job.target_label}>
                {job.target_label}
              </span>
            );
          }
          return (
            <Link
              className="block max-w-60 truncate text-xs font-medium hover:text-app-primary"
              title={job.target_label}
              to={path}
            >
              {job.target_label}
            </Link>
          );
        },
      },
      {
        key: "state",
        header: "状态",
        render: (job) => <Badge tone={resultStatusTone(job.state)}>{resultStatusLabel(job.state)}</Badge>,
      },
      {
        key: "progress",
        header: "进度",
        render: (job) => (
          <div className="flex items-center gap-1 min-w-20 max-w-35">
            {job.total > 1 ? <>
              <div className="flex-1">
                <Progress value={job.total ? (jobProcessed(job) / job.total) * 100 : 0} />
              </div> 
              <div className="text-xs">
                {jobProcessed(job)} / {job.total}
              </div>
            </>: null}
          </div>
        ),
      },
      {
        key: "counts",
        header: "结果",
        render: (job) => (
          <div className="flex gap-3 whitespace-nowrap text-xs">
            <span className="text-app-success">成功 {job.succeeded}</span>
            <span className="text-app-danger">失败 {job.failed}</span>
            <span className="text-app-subtle">等待 {job.pending + job.running}</span>
          </div>
        ),
      },
      {
        key: "time",
        header: "创建时间",
        render: (job) => <span className="whitespace-nowrap text-xs text-app-subtle">{formatDateTime(job.created_at)}</span>,
      },
      {
        key: "actions",
        header: "操作",
        className: "w-16 text-center",
        render: (job) => (
          <div className="flex justify-center">
            <ActionMenu
              label="任务操作"
              items={[
                { label: "查看详情", icon: <Eye aria-hidden="true" className="size-4" />, onSelect: () => open(job) },
                {
                  label: canDeleteJob(job) ? "删除" : "删除（任务未结束）",
                  icon: <Trash2 aria-hidden="true" className="size-4" />,
                  onSelect: () => setDeleting(job),
                  danger: true,
                  disabled: !canDeleteJob(job),
                },
              ]}
            />
          </div>
        ),
      },
    ],
    [open],
  );

  return (
    <>
      <PageHeader title="任务记录" description={`查看单条检查刷新、批量操作与后台定时任务 · 共 ${total} 个任务`} />
      <Card>
        <div className="flex min-h-14 flex-wrap items-center gap-3 border-b border-app-border p-3">
          <Input
            aria-label="搜索任务记录"
            name="job-search"
            autoComplete="off"
            spellCheck={false}
            className="max-w-sm"
            placeholder="搜索任务 ID 或目标账号…"
            value={searchInput}
            onChange={(event) => updateParam("search", event.target.value)}
          />
          <Select
            ariaLabel="目标类型筛选"
            value={targetKind}
            onValueChange={(value) => updateParam("target_kind", value)}
            options={targetKindOptions}
          />
          <Select
            ariaLabel="任务动作筛选"
            value={action}
            onValueChange={(value) => updateParam("action", value)}
            options={actionOptions}
          />
          <Select
            ariaLabel="任务状态筛选"
            value={state}
            onValueChange={(value) => updateParam("state", value)}
            options={stateOptions}
          />
          {hasActiveFilters && (
            <Button size="sm" className="h-8" onClick={resetFilters}>
              重置
            </Button>
          )}
        </div>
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
      {selected.size > 0 && (
        <div className="fixed bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-app-border bg-app-surface px-3 py-2 shadow-xl">
          <span className="whitespace-nowrap text-xs text-app-subtle">已选 {selected.size} 项</span>
          <Button size="sm" variant="danger" onClick={() => setBatchDeleteOpen(true)}>
            <Trash2 aria-hidden="true" className="size-3.5" />
            批量删除
          </Button>
        </div>
      )}
      <JobDetailDialog job={detail} onClose={() => setDetail(null)} onCancel={(job) => void cancel(job)} />
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(value) => !value && setDeleting(null)}
        title="删除任务记录"
        description={`确定删除这条${deleting ? `${targetKindLabel(deleting.target_kind)}${operationLabel(deleting.action)}` : ""}任务记录？任务明细也会一并删除，此操作无法撤销。`}
        confirmLabel="删除"
        danger
        onConfirm={() => void remove()}
      />
      <ConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={setBatchDeleteOpen}
        title="批量删除任务"
        description={`确定删除选中的 ${selected.size} 条任务记录吗？任务明细也会一并删除，此操作无法撤销。`}
        confirmLabel="批量删除"
        danger
        onConfirm={() => void removeSelected()}
      />
    </>
  );
}
