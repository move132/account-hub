import type { ToastTone } from "./toast-provider";

export const TOAST_DURATION_MS: Record<ToastTone, number> = {
  info: 3000,
  success: 3000,
  warning: 4000,
  danger: 4000,
};

export const TOAST_HOVER_GUARD_MS = 250;

interface ToastTimerEntry {
  timer: ReturnType<typeof setTimeout> | null;
  startedAt: number;
  remaining: number;
  createdAt: number;
  paused: boolean;
  onExpire: () => void;
}

export class ToastTimerController {
  private entries = new Map<number, ToastTimerEntry>();
  private hoverGuardMs: number;

  constructor(hoverGuardMs = TOAST_HOVER_GUARD_MS) {
    this.hoverGuardMs = hoverGuardMs;
  }

  start(id: number, duration: number, onExpire: () => void) {
    this.cancel(id);
    if (duration <= 0) {
      onExpire();
      return;
    }
    if (!Number.isFinite(duration)) return;
    const now = Date.now();
    const entry: ToastTimerEntry = {
      timer: null,
      startedAt: now,
      remaining: duration,
      createdAt: now,
      paused: false,
      onExpire,
    };
    entry.timer = setTimeout(() => {
      this.entries.delete(id);
      onExpire();
    }, duration);
    this.entries.set(id, entry);
  }

  pause(id: number, options?: { respectHoverGuard?: boolean }): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.paused) return false;
    const now = Date.now();
    if (options?.respectHoverGuard && now - entry.createdAt < this.hoverGuardMs) {
      return false;
    }
    if (entry.timer !== null) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    const elapsed = Math.max(0, now - entry.startedAt);
    entry.remaining = Math.max(0, entry.remaining - elapsed);
    entry.paused = true;
    return true;
  }

  resume(id: number): boolean {
    const entry = this.entries.get(id);
    if (!entry || !entry.paused) return false;
    entry.paused = false;
    if (entry.remaining <= 0) {
      this.entries.delete(id);
      entry.onExpire();
      return true;
    }
    entry.startedAt = Date.now();
    entry.timer = setTimeout(() => {
      this.entries.delete(id);
      entry.onExpire();
    }, entry.remaining);
    return true;
  }

  resumeAll() {
    for (const id of [...this.entries.keys()]) {
      this.resume(id);
    }
  }

  cancel(id: number) {
    const entry = this.entries.get(id);
    if (!entry) return;
    if (entry.timer !== null) clearTimeout(entry.timer);
    this.entries.delete(id);
  }

  clear() {
    for (const entry of this.entries.values()) {
      if (entry.timer !== null) clearTimeout(entry.timer);
    }
    this.entries.clear();
  }
}
