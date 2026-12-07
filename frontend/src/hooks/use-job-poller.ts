import { useEffect } from "react";
import { api, errorMessage } from "@/lib/api";
import { useToast } from "@/providers/toast-provider";

export interface ImportJobTracker {
  id: string;
  skipped?: number;
}

interface JobProgressResponse {
  job: {
    state: string;
    succeeded: number;
    failed: number;
  };
}

export function useImportJobPoller({
  job,
  completedTitle,
  onClear,
  onComplete,
}: {
  job: ImportJobTracker | null;
  completedTitle: string;
  onClear: () => void;
  onComplete: () => Promise<void> | void;
}) {
  const { notify } = useToast();

  useEffect(() => {
    if (!job) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;

    const poll = async () => {
      try {
        const { job: current } = await api<JobProgressResponse>(`/api/v1/jobs/${job.id}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (current.state === "queued" || current.state === "running") {
          timer = setTimeout(() => void poll(), 1000);
          return;
        }
        onClear();
        notify(
          completedTitle,
          `成功 ${current.succeeded} 条，失败 ${current.failed} 条` + (job.skipped === undefined ? "" : `，跳过 ${job.skipped} 条`),
          current.failed > 0 ? "danger" : "success",
        );
        await onComplete();
      } catch (error) {
        if (controller.signal.aborted) return;
        onClear();
        notify("暂时无法获取任务结果", `可在批量任务中查看。${errorMessage(error)}`, "danger");
      }
    };

    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [job, completedTitle, onClear, onComplete, notify]);
}
