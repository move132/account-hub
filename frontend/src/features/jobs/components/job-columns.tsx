import { Link } from "react-router-dom";
import Eye from "lucide-react/dist/esm/icons/eye.mjs";
import Trash2 from "lucide-react/dist/esm/icons/trash-2.mjs";
import { ActionMenu, Badge, Button, Progress, type Column } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { operationLabel, resultStatusLabel, resultStatusTone, targetKindLabel } from "@/lib/status";
import { accountPath, canDeleteJob, jobProcessed, jobTriggerLabel, type JobView } from "../types";

export function jobColumns(open: (job: JobView) => void, confirmDelete: (job: JobView) => void): Array<Column<JobView>> {
  return [
    {
      key: "job",
      header: "任务",
      render: (job) => (
        <div>
          <Button
            variant="ghost"
            size="sm"
            className="h-auto cursor-pointer p-0 font-mono focus-visible:ring-2 focus-visible:ring-app-ring/40"
            onClick={() => open(job)}
          >
            {job.id}
          </Button>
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
      render: (job) => {
        if (job.total <= 1) return null;
        const processed = jobProcessed(job);
        return (
          <div className="flex min-w-20 max-w-35 items-center gap-1">
            <div className="flex-1">
              <Progress value={(processed / job.total) * 100} />
            </div>
            <div className="text-xs">{processed} / {job.total}</div>
          </div>
        );
      },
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
                onSelect: () => confirmDelete(job),
                danger: true,
                disabled: !canDeleteJob(job),
              },
            ]}
          />
        </div>
      ),
    },
  ];
}
