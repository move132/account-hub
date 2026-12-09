import { Link } from "react-router-dom";
import { Badge, Button, Dialog } from "@/components/ui";
import { operationLabel, resultStatusLabel, resultStatusTone, targetKindLabel } from "@/lib/status";
import { accountPath, isJobActive, jobTriggerLabel, type JobItem, type JobView } from "../types";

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
  job,
  onClose,
  onCancel,
}: {
  job: JobView | null;
  onClose: () => void;
  onCancel: (job: JobView) => void;
}) {
  const description = job
    ? `${job.id} · ${targetKindLabel(job.target_kind)}${operationLabel(job.action)}（${jobTriggerLabel(job)}）`
    : undefined;

  return (
    <Dialog open={Boolean(job)} onOpenChange={(open) => !open && onClose()} title="任务详情" description={description}>
      {job && (
        <div className="grid gap-3">
          <div className="grid grid-cols-3 gap-3">
            <Metric label="总数" value={job.total} />
            <Metric label="成功" value={job.succeeded} />
            <Metric label="失败" value={job.failed} />
          </div>
          {isJobActive(job) && (
            <Button variant="danger" onClick={() => onCancel(job)}>
              取消未执行项目
            </Button>
          )}
          <div className="max-h-96 divide-y divide-app-border overflow-auto rounded-lg border border-app-border">
            {job.items?.map((item) => (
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
        </div>
      )}
    </Dialog>
  );
}
