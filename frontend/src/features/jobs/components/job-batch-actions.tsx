import { useState } from "react";
import Trash2 from "lucide-react/dist/esm/icons/trash-2.mjs";
import { Button, ConfirmDialog } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { useToast } from "@/providers/toast-provider";
import { deleteJobs } from "../api";

interface JobBatchActionsProps {
  selected: Set<string>;
  onDeleted: (ids: string[]) => void;
}

export function JobBatchActions({ selected, onDeleted }: JobBatchActionsProps) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const { notify } = useToast();

  const removeSelected = async () => {
    if (pending || selected.size === 0) return;
    const ids = [...selected];
    setPending(true);
    try {
      const data = await deleteJobs(ids);
      setOpen(false);
      notify(`已删除 ${data.deleted} 个任务`);
      onDeleted(ids);
    } catch (error) {
      notify("批量删除失败", errorMessage(error), "danger");
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <div className="fixed bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-app-border bg-app-surface px-3 py-2 shadow-xl">
        <span className="whitespace-nowrap text-xs text-app-subtle">已选 {selected.size} 项</span>
        <Button size="sm" variant="danger" disabled={pending} onClick={() => setOpen(true)}>
          <Trash2 aria-hidden="true" className="size-3.5" />
          批量删除
        </Button>
      </div>
      <ConfirmDialog
        open={open}
        pending={pending}
        onOpenChange={(value) => !pending && setOpen(value)}
        title="批量删除任务"
        description={`确定删除选中的 ${selected.size} 条任务记录吗？任务明细也会一并删除，此操作无法撤销。`}
        confirmLabel="批量删除"
        danger
        onConfirm={() => void removeSelected()}
      />
    </>
  );
}
