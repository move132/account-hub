import { useState } from "react";
import { Button, ConfirmDialog, cn } from "@/components/ui";

type BatchConfirmAction = "check" | "refresh";

export function BatchActionBar({
  selectedCount,
  entityLabel,
  deleteEntityLabel,
  onBatchAction,
}: {
  selectedCount: number;
  entityLabel: string;
  deleteEntityLabel?: string;
  onBatchAction: (action: "check" | "refresh" | "enable" | "disable" | "delete") => Promise<void> | void;
}) {
  const [confirmAction, setConfirmAction] = useState<BatchConfirmAction | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const confirmCheckOrRefresh = async () => {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);
    await onBatchAction(action);
  };

  const confirmDelete = async () => {
    await onBatchAction("delete");
    setDeleteOpen(false);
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
        onOpenChange={(open) => !open && setConfirmAction(null)}
        title={confirmAction === "check" ? `批量检查${entityLabel}` : `批量刷新${entityLabel}`}
        description={`确定对选中的 ${selectedCount} 项执行${confirmAction === "check" ? "批量检查" : "批量刷新"}吗？该操作由后台任务执行。`}
        confirmLabel={confirmAction === "check" ? "创建检查任务" : "创建刷新任务"}
        onConfirm={() => void confirmCheckOrRefresh()}
      />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`批量删除${deleteEntityLabel ?? entityLabel}`}
        description={`确定删除选中的 ${selectedCount} 项吗？该操作由后台任务执行。`}
        confirmLabel="创建删除任务"
        danger
        onConfirm={() => void confirmDelete()}
      />
    </>
  );
}
