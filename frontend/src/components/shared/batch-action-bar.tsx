import { useState } from "react";
import { Button, ConfirmDialog, cn } from "@/components/ui";

type BatchConfirmAction = "check" | "refresh";

export function BatchActionBar({
  selectedCount,
  entityLabel,
  onBatchAction,
}: {
  selectedCount: number;
  entityLabel: string;
  onBatchAction: (action: "check" | "refresh" | "enable" | "disable" | "delete") => Promise<void> | void;
}) {
  const [confirmAction, setConfirmAction] = useState<BatchConfirmAction | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const confirmCheckOrRefresh = async () => {
    if (!confirmAction || submitting) return;
    const action = confirmAction;
    setSubmitting(true);
    try {
      await onBatchAction(action);
      setConfirmAction(null);
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onBatchAction("delete");
      setDeleteOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div
        className={cn(
          "flex h-8 max-w-[min(58vw,34rem)] items-center gap-1.5 overflow-x-auto whitespace-nowrap",
          selectedCount === 0 && "invisible pointer-events-none",
        )}
      >
        <span className="text-xs text-app-subtle">已选 {selectedCount} 项</span>
        <Button size="sm" onClick={() => setConfirmAction("check")}>
          批量检查
        </Button>
        <Button size="sm" onClick={() => setConfirmAction("refresh")}>
          批量刷新
        </Button>
        <Button size="sm" onClick={() => void onBatchAction("enable")}>
          启用
        </Button>
        <Button size="sm" onClick={() => void onBatchAction("disable")}>
          禁用
        </Button>
        <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>
          删除
        </Button>
      </div>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => {
          if (!open && !submitting) setConfirmAction(null);
        }}
        title={confirmAction === "check" ? `批量检查${entityLabel}` : `批量刷新${entityLabel}`}
        description={`确定对选中的 ${selectedCount} 项执行${confirmAction === "check" ? "批量检查" : "批量刷新"}吗？该操作由后台任务执行。`}
        confirmLabel={submitting ? "提交中…" : confirmAction === "check" ? "创建检查任务" : "创建刷新任务"}
        pending={submitting}
        onConfirm={() => void confirmCheckOrRefresh()}
      />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!open && !submitting) setDeleteOpen(false);
        }}
        title={`批量删除${entityLabel}`}
        description={`确定删除选中的 ${selectedCount} 项吗？该操作由后台任务执行。`}
        confirmLabel={submitting ? "提交中…" : "创建删除任务"}
        pending={submitting}
        danger
        onConfirm={() => void confirmDelete()}
      />
    </>
  );
}
