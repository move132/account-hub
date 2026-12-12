import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { pollTrackedJob } from "@/features/jobs/job-polling";
import type { JobView } from "@/features/jobs/types";
import { errorMessage } from "@/lib/api";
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

  const complete = useEffectEvent((current: JobView) => {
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
  });
  const report = useEffectEvent((error: unknown, retrying: boolean) => {
    if (!retrying) onClear(job.id);
    notify(retrying ? "暂时无法获取任务结果，将自动重试" : "无法获取任务结果", errorMessage(error), retrying ? "warning" : "danger");
  });

  useEffect(() => pollTrackedJob(job.id, complete, report), [job.id]);

  return null;
}
