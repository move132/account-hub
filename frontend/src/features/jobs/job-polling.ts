import { ApiError } from "@/lib/api";
import { fetchJob, fetchJobPage, type JobDetailPage } from "./api";
import { isJobActive, type JobView } from "./types";

function canRetry(error: unknown) {
  if (!(error instanceof ApiError)) return true;
  const { status } = error;
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

export function pollJobQuery<T>(
  read: (signal: AbortSignal) => Promise<T>,
  receive: (data: T) => boolean,
  report: (error: unknown, retrying: boolean) => void,
  interval = 3000,
) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  let failing = false;

  function schedule() {
    if (!controller.signal.aborted) timer = setTimeout(poll, interval);
  }

  async function poll() {
    let result: T;
    try {
      result = await read(controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return;
      const retrying = canRetry(error);
      if (!failing || !retrying) report(error, retrying);
      failing = true;
      if (retrying) schedule();
      return;
    }
    failing = false;
    if (!controller.signal.aborted && receive(result)) schedule();
  }

  void poll();
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}

export function pollTrackedJob(
  id: string,
  complete: (job: JobView) => void,
  report: (error: unknown, retrying: boolean) => void,
) {
  return pollJobQuery(
    (signal) => fetchJob(id, { summary: true, signal }),
    (job) => {
      if (isJobActive(job)) return true;
      complete(job);
      return false;
    },
    report,
    1000,
  );
}

function sameProgress(a: JobView, b: JobView) {
  return a.state === b.state && a.cancel_requested === b.cancel_requested &&
    a.total === b.total && a.running === b.running && a.pending === b.pending &&
    a.succeeded === b.succeeded && a.failed === b.failed && a.cancelled === b.cancelled;
}

export function pollJobDetail(
  id: string,
  page: number,
  pageSize: number,
  receive: (data: JobDetailPage) => void,
  report: (error: unknown, notFound: boolean) => void,
) {
  let previous: JobDetailPage | undefined;
  async function readPage(signal: AbortSignal) {
    if (previous) {
      const summary = await fetchJob(id, { summary: true, signal });
      if (signal.aborted || sameProgress(previous.job, summary)) return previous;
    }
    previous = await fetchJobPage(id, page, pageSize, signal);
    return previous;
  }
  return pollJobQuery(readPage, (data) => {
    receive(data);
    return isJobActive(data.job);
  }, (error) => {
    const notFound = error instanceof ApiError && (error.status === 404 || error.status === 410);
    report(error, notFound);
  });
}
