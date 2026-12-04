import { dayjs, SHANGHAI_TZ, type ConfigType, type Dayjs } from "./dayjs";

function toShanghai(value: ConfigType): Dayjs {
  return dayjs(value).tz(SHANGHAI_TZ);
}

export function formatDateTime(value?: ConfigType, fallback = "—"): string {
  if (value === undefined || value === null || value === "" || value === 0) return fallback;
  const parsed = dayjs(value);
  return parsed.isValid() ? parsed.tz(SHANGHAI_TZ).format("YYYY-MM-DD HH:mm:ss") : String(value);
}

export function formatTimeOfDay(value: ConfigType): string {
  return toShanghai(value).format("HH:mm:ss");
}

export function formatLogTime(value: ConfigType): string {
  return toShanghai(value).format("MM-DD HH:mm:ss");
}

export function formatShortDateTime(value: ConfigType): string {
  return toShanghai(value).format("MM-DD HH:mm");
}

export function formatHourMinute(value: ConfigType): string {
  return toShanghai(value).format("HH:mm");
}

export function formatMonthDay(value: ConfigType): string {
  return toShanghai(value).format("MM-DD");
}

export function formatIsoDateTime(value: ConfigType): string {
  const parsed = dayjs(value);
  return parsed.isValid() ? parsed.toISOString() : "";
}

export function formatBytes(value?: number): string {
  if (value === undefined || !Number.isFinite(value) || value < 0) return "—";
  if (value < 1024) return `${Math.round(value)} B`;
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${Number((value / 1024 ** index).toFixed(2))} ${units[index]}`;
}

export function formatDuration(startedAt?: number, completedAt?: number, fallback = "—"): string {
  if (
    startedAt === undefined ||
    completedAt === undefined ||
    !Number.isFinite(startedAt) ||
    !Number.isFinite(completedAt) ||
    completedAt < startedAt
  ) {
    return fallback;
  }
  const ms = Math.round(completedAt - startedAt);
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${Number((ms / 1000).toFixed(2))} s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

export function formatLocalDateParts(value: ConfigType): { date: string; time: string } {
  const parsed = dayjs(value);
  return {
    date: parsed.format("YYYY-MM-DD"),
    time: parsed.format("HH:mm"),
  };
}

export function parseIsoDate(value: string): Dayjs | null {
  if (!value) return null;
  const parsed = dayjs(value, "YYYY-MM-DD", true);
  return parsed.isValid() ? parsed : null;
}

export function parseLocalDateTime(date: string, time: string): Dayjs | null {
  if (!date || !time) return null;
  const parsed = dayjs(`${date} ${time}`, "YYYY-MM-DD HH:mm", true);
  return parsed.isValid() ? parsed : null;
}
