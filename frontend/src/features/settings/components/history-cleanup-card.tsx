import { useMemo, useState } from "react";
import X from "lucide-react/dist/esm/icons/x.mjs";
import { Button, Card, CardHeader, ConfirmDialog, DatePicker, TimePicker } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { dayjs } from "@/lib/dayjs";
import { formatLocalDateParts, parseLocalDateTime } from "@/lib/format";
import { useToast } from "@/providers/toast-provider";
import { cleanupHistory } from "../api";

const presets = [
  { label: "24 小时前", days: 1 },
  { label: "7 天前", days: 7 },
  { label: "30 天前", days: 30 },
] as const;

export function HistoryCleanupCard() {
  const initial = useMemo(() => formatLocalDateParts(dayjs().subtract(30, "day")), []);
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const { notify } = useToast();

  const applyPreset = (days: number) => {
    const parts = formatLocalDateParts(dayjs().subtract(days, "day"));
    setDate(parts.date);
    setTime(parts.time);
  };

  const run = async () => {
    const before = parseLocalDateTime(date, time);
    if (!before) {
      notify("请选择清理时间", undefined, "danger");
      return;
    }
    setCleaning(true);
    try {
      const result = await cleanupHistory(before.valueOf());
      const attempts = result.token_attempts + result.dreamina_attempts;
      notify("清理完成", `审计日志 ${result.audit_logs} 条，执行记录 ${attempts} 条，任务记录 ${result.jobs} 条`, "info");
      setConfirmOpen(false);
    } catch (error) {
      notify("清理失败", errorMessage(error), "danger");
    } finally {
      setCleaning(false);
    }
  };

  return (
    <Card className="min-w-0">
      <CardHeader title="清理历史日志" description="移除所选时间之前的日志和已结束任务。" />
      <div className="grid gap-3 p-3 sm:p-4">
        <div className="grid gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">截止时间</p>
            <Button
              size="sm"
              aria-label="清空时间"
              title="清空时间"
              variant="ghost"
              className="h-6! w-6 px-0! text-app-subtle"
              onClick={() => {
                setDate("");
                setTime("");
              }}
            >
              <X aria-hidden="true" className="size-3.5" />
            </Button>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-1.5 sm:gap-2">
            <DatePicker aria-label="清理日期" value={date} onValueChange={setDate} />
            <TimePicker aria-label="清理时间" value={time} onValueChange={setTime} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {presets.map((preset) => (
            <Button key={preset.label} size="sm" onClick={() => applyPreset(preset.days)}>
              {preset.label}
            </Button>
          ))}
          <Button
            size="sm"
            variant="danger"
            className="ml-auto"
            disabled={!date || !time || cleaning}
            onClick={() => setConfirmOpen(true)}
          >
            清理日志
          </Button>
        </div>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!open && !cleaning) setConfirmOpen(false);
        }}
        title="清理历史日志"
        description="确定清理所选时间之前的审计日志、执行记录和已结束任务记录吗？此操作无法撤销，执行中和排队中的任务不会删除。"
        confirmLabel={cleaning ? "清理中…" : "清理日志"}
        pending={cleaning}
        danger
        onConfirm={() => void run()}
      />
    </Card>
  );
}
