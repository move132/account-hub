export interface JobItem {
  id: string;
  target_id?: string;
  target_label: string;
  state: string;
  attempts: number;
  error_message?: string;
}

export interface JobView {
  id: string;
  target_kind: string;
  action: string;
  state: string;
  total: number;
  pending: number;
  running: number;
  succeeded: number;
  failed: number;
  cancelled: number;
  cancel_requested?: boolean;
  created_by?: string;
  trigger?: "manual" | "api" | "auto";
  created_at: number;
  completed_at?: number;
  target_id?: string;
  target_label?: string;
  items?: JobItem[];
}

export function jobTriggerLabel(job: Pick<JobView, "trigger" | "created_by">) {
  if (job.trigger === "api") return "API";
  if (job.trigger === "manual") return "手动";
  if (job.trigger === "auto") return "自动";
  return job.created_by ? "手动" : "自动";
}

export function isJobActive(job: Pick<JobView, "state">) {
  return job.state === "queued" || job.state === "running";
}

export function canDeleteJob(job: JobView) {
  return !isJobActive(job) && job.running === 0;
}

export function jobProcessed(job: JobView) {
  return job.succeeded + job.failed + job.cancelled;
}

export function accountPath(targetKind: string, targetId?: string) {
  if (!targetId) return "";
  if (targetKind === "dreamina") return `/dreamina/${targetId}`;
  if (targetKind === "token") return `/tokens/${targetId}`;
  return "";
}
