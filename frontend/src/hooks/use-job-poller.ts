import { useCallback, useEffect, useState } from "react";
import { fetchJob } from "@/features/jobs/api";
import { isJobActive } from "@/features/jobs/types";
import { errorMessage, isSessionExpiredError } from "@/lib/api";
import { useToast } from "@/providers/toast-provider";

interface JobTracker {
  id: string;
  skipped: number;
  completedTitle: string;
}

export function useTrackedJobs() {
  const [jobs, setJobs] = useState<JobTracker[]>([]);
  const trackJob = useCallback((job: JobTracker) => {
    setJobs((current) => current.some(({ id }) => id === job.id) ? current : [...current, job]);
  }, []);
  const clearJob = useCallback((id: string) => {
    setJobs((current) => current.filter((job) => job.id !== id));
  }, []);
  return { jobs, trackJob, clearJob };
}

export function JobPoller({
  job,
  onClear,
  onComplete,
}: {
  job: JobTracker;
  onClear: (id: string) => void;
  onComplete: () => void;
}) {
  const { notify } = useToast();

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;

    const poll = async () => {
      try {
        const current = await fetchJob(job.id, { summary: true, signal: controller.signal });
        if (controller.signal.aborted) return;
        if (isJobActive(current)) {
          timer = setTimeout(() => void poll(), 1000);
          return;
        }
        onClear(job.id);
        const cancelled = current.state === "cancelled";
        const counts = [`成功 ${current.succeeded} 条`, `失败 ${current.failed} 条`];
        if (cancelled || current.cancelled > 0) counts.push(`取消 ${current.cancelled} 条`);
        counts.push(`跳过 ${job.skipped} 条`);
        notify(
          cancelled ? "任务已取消" : job.completedTitle,
          counts.join("，"),
          cancelled ? "warning" : current.failed > 0 ? "danger" : "success",
        );
        onComplete();
      } catch (error) {
        if (controller.signal.aborted) return;
        onClear(job.id);
        if (!isSessionExpiredError(error)) {
          notify("暂时无法获取任务结果", `可在任务记录中查看。${errorMessage(error)}`, "danger");
        }
      }
    };

    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [job, onClear, onComplete, notify]);

  return null;
}
