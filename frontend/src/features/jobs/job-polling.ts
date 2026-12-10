import { ApiError } from "@/lib/api";
import { fetchJob, fetchJobPage, type JobDetailPage } from "./api";
import { isJobActive, type JobView } from "./types";

export function pollJobQuery<T>(
  read: (signal: AbortSignal) => Promise<T>,
  receive: (data: T) => boolean,
  report: (error: unknown, first: boolean) => boolean,
) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  let first = true;

  async function poll() {
    try {
      const result = await read(controller.signal);
      if (controller.signal.aborted || !receive(result)) return;
    } catch (error) {
      if (controller.signal.aborted || !report(error, first)) return;
    }
    first = false;
    if (!controller.signal.aborted) timer = setTimeout(poll, 3000);
  }

  void poll();
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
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
  }, (error, first) => {
    const notFound = error instanceof ApiError && error.status === 404;
    if (first || notFound) report(error, notFound);
    return !notFound;
  });
}
