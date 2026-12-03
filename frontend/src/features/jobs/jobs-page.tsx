import { useCallback, useEffect, useMemo, useState } from "react";
import Eye from "lucide-react/dist/esm/icons/eye.mjs";
import Trash2 from "lucide-react/dist/esm/icons/trash-2.mjs";
import {
  ActionMenu,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  LoadingPanel,
  PageHeader,
  Pagination,
  Progress,
  type Column,
} from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { parsePageSize } from "@/lib/pagination";
import { operationLabel, resultStatusLabel, resultStatusTone, targetKindLabel } from "@/lib/status";
import { useToast } from "@/providers/toast-provider";
import { cancelJob, deleteJob, deleteJobs, fetchJob, fetchJobs } from "./api";
import { JobDetailDialog } from "./components/job-detail-dialog";
import { canDeleteJob, isJobActive, jobProcessed, type JobView } from "./types";

export function JobsPage() {
  const [jobs, setJobs] = useState<JobView[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<JobView | null>(null);
  const [deleting, setDeleting] = useState<JobView | null>(null);
  const [selected, setSelected] = useState(new Set<string>());
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const { notify } = useToast();
  const detailId = detail?.id;
  const detailActive = detail ? isJobActive(detail) : false;

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      try {
        const data = await fetchJobs(page, pageSize);
        setJobs(data.items);
        setTotalPages(data.total_pages);
        const deletable = new Set(data.items.filter(canDeleteJob).map((job) => job.id));
        setSelected((current) => {
          if (current.size === 0) return current;
          const next = new Set([...current].filter((id) => deletable.has(id)));
          return next.size === current.size ? current : next;
        });
        if (detailId && detailActive) setDetail(await fetchJob(detailId));
      } catch (error) {
        if (!quiet) notify("任务加载失败", errorMessage(error), "danger");
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [page, pageSize, detailId, detailActive, notify],
  );

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(true), 3000);
    return () => clearInterval(timer);
  }, [load]);

  const changePageSize = (value: number) => {
    setPageSize(parsePageSize(value));
    setPage(1);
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
      if (jobs.length === 1 && page > 1) setPage((current) => current - 1);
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
      if (remainingOnPage === 0 && page > 1) setPage((current) => current - 1);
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
              {targetKindLabel(job.target_kind)} · {operationLabel(job.action)}
            </p>
          </div>
        ),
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
          <div className="min-w-44">
            <p className="text-xs">
              {jobProcessed(job)} / {job.total}
            </p>
            <div className="mt-2">
              <Progress value={job.total ? (jobProcessed(job) / job.total) * 100 : 0} />
            </div>
          </div>
        ),
      },
      {
        key: "counts",
        header: "结果",
        render: (job) => (
          <div className="flex gap-3 text-xs">
            <span className="text-app-success">成功 {job.succeeded}</span>
            <span className="text-app-danger">失败 {job.failed}</span>
            <span className="text-app-subtle">等待 {job.pending + job.running}</span>
          </div>
        ),
      },
      {
        key: "time",
        header: "创建时间",
        render: (job) => <span className="text-xs text-app-subtle">{formatDateTime(job.created_at)}</span>,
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
      <PageHeader title="批量任务" description="后台持久化执行，页面关闭后仍会继续" />
      <Card>
        {loading ? (
          <LoadingPanel />
        ) : (
          <DataTable
            columns={columns}
            rows={jobs}
            selected={selected}
            onSelectionChange={setSelected}
            isRowSelectable={canDeleteJob}
            emptyText="暂无批量任务"
          />
        )}
        <Pagination
          page={page}
          totalPages={totalPages}
          pageSize={pageSize}
          onPageSizeChange={changePageSize}
          onPageChange={setPage}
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
        description={`确定删除这条${deleting ? `${targetKindLabel(deleting.target_kind)}${operationLabel(deleting.action)}` : "批量"}任务记录？任务明细也会一并删除，此操作无法撤销。`}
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
