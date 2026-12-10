export function createLatestRequest(lifetime?: AbortSignal) {
  let current: AbortController | undefined;

  function abort() {
    current?.abort();
    current = undefined;
  }

  lifetime?.addEventListener("abort", abort, { once: true });

  async function run<T>(
    read: (signal: AbortSignal) => Promise<T>,
    apply: (value: T) => void | Promise<void>,
    report: (error: unknown) => void,
    settled?: () => void,
  ) {
    if (lifetime?.aborted) return;
    abort();
    const controller = new AbortController();
    current = controller;
    try {
      const value = await read(controller.signal);
      if (!controller.signal.aborted) await apply(value);
    } catch (error) {
      if (!controller.signal.aborted) report(error);
    } finally {
      if (current === controller) {
        current = undefined;
        settled?.();
      }
    }
  }

  return { abort, run };
}
