import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Button, Dialog, LoadingPanel, Pagination } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { operationLabel, resultStatusLabel, resultStatusTone, targetKindLabel } from "@/lib/status";
import { useToast } from "@/providers/toast-provider";
import { cancelJob, type JobDetailPage } from "../api";
import { pollJobDetail } from "../job-polling";
import { accountPath, isJobActive, jobTriggerLabel, type JobItem, type JobView } from "../types";

const pageSize = 20;

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-app-muted p-3">
      <p className="text-xs text-app-subtle">{label}</p>
      <p className="mt-1 text-lg font-medium">{value}</p>
    </div>
  );
}

function AccountLink({ targetKind, item }: { targetKind: string; item: JobItem }) {
  const path = accountPath(targetKind, item.target_id);
  if (!path) return <span className="break-all font-medium">{item.target_label}</span>;
  return (
    <Link className="break-all font-medium hover:text-app-primary" to={path}>
      {item.target_label}
    </Link>
  );
}

export function JobDetailDialog({
  initialJob,
  onClose,
  onChanged,
}: {
  initialJob: JobView;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { notify } = useToast();
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  const [result, setResult] = useState<{ requested: number; revision: number; data: JobDetailPage }>();
  const [failure, setFailure] = useState<{ page: number; message: string; notFound: boolean }>();
  const notFound = failure?.notFound === true;
  const current = !notFound && result?.requested === page && result.revision === revision ? result.data : undefined;
  const error = failure && (notFound || failure.page === page) ? failure.message : undefined;
  const job = result?.data.job ?? initialJob;
  const totalPages = result?.data.total_pages ?? Math.ceil(initialJob.total / pageSize);
  const description = `${job.id} · ${targetKindLabel(job.target_kind)}${operationLabel(job.action)}（${jobTriggerLabel(job)}）`;

  useEffect(() => {
    if (notFound) return;
    return pollJobDetail(initialJob.id, page, pageSize, (data) => {
      setResult({ requested: page, revision, data });
      setFailure(undefined);
    }, (cause, missing) => setFailure({ page, message: errorMessage(cause), notFound: missing }));
  }, [initialJob.id, page, revision, notFound]);

  async function cancel() {
    setCancelling(true);
    try {
      const updated = await cancelJob(job.id);
      notify(updated.running > 0 ? "正在等待运行中的条目结束" : "任务已取消", undefined, "warning");
      onChanged();
      setRevision((value) => value + 1);
    } catch (error) {
      notify("取消失败", errorMessage(error), "danger");
    } finally {
      setCancelling(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title="任务详情" description={description}>
      <div className="grid gap-3">
        <div className="grid grid-cols-3 gap-3">
          <Metric label="总数" value={job.total} />
          <Metric label="成功" value={job.succeeded} />
          <Metric label="失败" value={job.failed} />
        </div>
        {isJobActive(job) && (
          <Button variant="danger" disabled={!current || cancelling || job.cancel_requested} onClick={() => void cancel()}>
            取消未执行项目
          </Button>
        )}
        {error && <p role="alert" className="text-sm text-app-danger">{error}</p>}
        {!current && !error && <LoadingPanel label="加载任务明细" />}
        {current && (
          <div className="max-h-96 divide-y divide-app-border overflow-auto rounded-lg border border-app-border">
            {current.job.items?.map((item) => (
              <div
                key={item.id}
                className="grid gap-2 p-3 text-xs sm:grid-cols-[minmax(0,1.25fr)_6.5rem_minmax(0,1fr)] sm:items-start"
              >
                <div className="min-w-0 leading-5">
                  <AccountLink targetKind={job.target_kind} item={item} />
                </div>
                <Badge tone={resultStatusTone(item.state)}>{resultStatusLabel(item.state)}</Badge>
                <span className="min-w-0 break-words leading-5 text-app-subtle">{item.error_message || ""}</span>
              </div>
            ))}
          </div>
        )}
        {!notFound && totalPages > 1 && (
          <Pagination page={current?.page ?? page} totalPages={totalPages} onPageChange={(next) => {
            setFailure(undefined);
            setPage(next);
          }} />
        )}
      </div>
    </Dialog>
  );
}
