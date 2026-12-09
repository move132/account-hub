import { useId, useMemo } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatHourMinute, formatMonthDay, formatMonthDayHour } from "@/lib/format";
import type { JobDayStats, JobGroupStats, JobStatsGranularity, JobStatsRange } from "../types";

const rangeTextMap: Record<JobStatsRange, string> = {
  "24h": "近 24 小时",
  "7d": "近 7 天",
  "30d": "近 30 天",
};

const actions = [
  { key: "import", label: "导入", color: "--info", className: "bg-app-info" },
  { key: "check", label: "检查", color: "--success", className: "bg-app-success" },
  { key: "refresh", label: "刷新", color: "--warning", className: "bg-app-warning" },
  { key: "enable", label: "启用", color: "--accent", className: "bg-app-accent" },
  { key: "disable", label: "禁用", color: "--muted-foreground", className: "bg-app-subtle" },
  { key: "delete", label: "删除", color: "--danger", className: "bg-app-danger" },
] as const;

const actionOrder = new Map<string, number>(actions.map((item, index) => [item.key, index]));

const kinds = [
  { key: "token", label: "GPT" },
  { key: "dreamina", label: "即梦" },
] as const;

function sortGroups(groups: JobGroupStats[]) {
  return [...groups].sort((a, b) => {
    const orderA = actionOrder.get(a.action) ?? actions.length;
    const orderB = actionOrder.get(b.action) ?? actions.length;
    return orderA - orderB || a.action.localeCompare(b.action);
  });
}

function ChartTooltip({
  active,
  payload,
  granularity,
}: {
  active?: boolean;
  payload?: Array<{ payload: Record<string, unknown> }>;
  granularity: JobStatsGranularity;
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload as { day: number; groups: JobGroupStats[] };
  return (
    <div className="w-60 rounded-lg border border-app-border bg-app-surface/95 p-3 text-xs shadow-lg backdrop-blur">
      <p className="mb-1 flex items-center justify-between text-[11px] text-app-subtle">
        {granularity === "hour" ? formatMonthDayHour(row.day) : formatMonthDay(row.day)}
        <span>成功 / 失败 / 取消</span>
      </p>
      {kinds.map((kind) => {
        const groups = sortGroups(row.groups.filter((group) => group.target_kind === kind.key));
        return (
          <div key={kind.key} className="mt-1.5">
            <p className="text-[10px] font-semibold text-app-subtle">{kind.label}账号</p>
            {groups.length === 0 ? (
              <p className="mt-1 text-app-subtle">无任务</p>
            ) : (
              groups.map((group) => {
                const action = actions.find((item) => item.key === group.action);
                return (
                  <div key={group.action} className="mt-1 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-app-subtle">
                      <span aria-hidden="true" className={`size-1.5 rounded-full ${action?.className ?? "bg-app-subtle"}`} />
                      {action?.label ?? group.action}
                      {group.in_progress > 0 && <span className="text-[10px]">(进行中 {group.in_progress})</span>}
                    </span>
                    <strong className="font-semibold tabular-nums">
                      {group.succeeded} / {group.failed} / {group.cancelled}
                    </strong>
                  </div>
                );
              })
            )}
          </div>
        );
      })}
    </div>
  );
}

export function JobStatsChart({
  days,
  range = "30d",
  granularity = "day",
}: {
  days: JobDayStats[];
  range?: JobStatsRange;
  granularity?: JobStatsGranularity;
}) {
  const patternPrefix = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const formatAxisLabel = granularity === "hour" ? formatHourMinute : formatMonthDay;
  const formatBoundary = granularity === "hour" ? formatMonthDayHour : formatMonthDay;
  const { rows, maxDailyStack } = useMemo(() => {
    let maxStack = 0;
    const mapped = days.map((day) => {
      const row: Record<string, unknown> = { label: formatAxisLabel(day.day), day: day.day, groups: day.groups };
      for (const kind of kinds) {
        let stackSum = 0;
        for (const action of actions) {
          const group = day.groups.find((item) => item.target_kind === kind.key && item.action === action.key);
          const count = group ? group.succeeded + group.failed + group.cancelled : 0;
          row[`${kind.key}_${action.key}`] = count;
          stackSum += count;
        }
        if (stackSum > maxStack) maxStack = stackSum;
      }
      return row;
    });
    return { rows: mapped, maxDailyStack: maxStack };
  }, [days, formatAxisLabel]);
  const xTicks = useMemo(() => {
    if (rows.length <= 10) return rows.map((row) => row.label as string);
    const step = granularity === "hour" ? 4 : 5;
    return rows.filter((_, index) => index % step === 0 || index === rows.length - 1).map((row) => row.label as string);
  }, [rows, granularity]);
  const totals = useMemo(
    () =>
      days.flatMap((day) => day.groups).reduce(
        (sum, group) => ({
          jobs: sum.jobs + group.jobs,
          processed: sum.processed + group.succeeded + group.failed + group.cancelled,
        }),
        { jobs: 0, processed: 0 },
      ),
    [days],
  );
  const yAxisWidth = Math.max(36, String(Math.max(maxDailyStack, 10)).length * 7 + 14);
  const rangeText = rangeTextMap[range];
  const emptyMessage =
    totals.jobs === 0
      ? `${rangeText}暂无任务记录`
      : totals.processed === 0
        ? `${rangeText}有 ${totals.jobs} 个任务尚在进行中，暂无执行结果`
        : "";

  return (
    <div>
      <div className="relative h-44 sm:h-52">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={1} barCategoryGap="12%">
            <defs>
              {actions.map((action) => (
                <pattern
                  key={action.key}
                  id={`${patternPrefix}-dreamina-${action.key}`}
                  width={4}
                  height={4}
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect width={4} height={4} fill={`var(${action.color})`} fillOpacity={0.35} />
                  <rect width={1.5} height={4} fill={`var(${action.color})`} fillOpacity={0.95} />
                </pattern>
              ))}
            </defs>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.6} />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={{ stroke: "var(--border)" }}
              tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
              ticks={xTicks}
            />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} width={yAxisWidth} />
            <Tooltip content={<ChartTooltip granularity={granularity} />} cursor={{ fill: "var(--muted-foreground)", fillOpacity: 0.08 }} />
            {kinds.map((kind) =>
              actions.map((action) => (
                <Bar
                  key={`${kind.key}_${action.key}`}
                  dataKey={`${kind.key}_${action.key}`}
                  stackId={kind.key}
                  maxBarSize={24}
                  fill={kind.key === "dreamina" ? `url(#${patternPrefix}-dreamina-${action.key})` : `var(${action.color})`}
                  isAnimationActive={false}
                />
              )),
            )}
          </BarChart>
        </ResponsiveContainer>
        {emptyMessage && (
          <p className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-app-subtle">{emptyMessage}</p>
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-[10px] leading-4 text-app-subtle">
        <div className="flex flex-wrap items-center gap-3">
          {actions.map((action) => (
            <span key={action.key} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className={`size-1.5 rounded-full ${action.className}`} />
              {action.label}
            </span>
          ))}
        </div>
        {days.length > 0 && (
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1">
              <span aria-hidden="true" className="inline-block h-2 w-2 rounded-[2px] bg-app-subtle" />
              左柱 GPT
            </span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              <span
                aria-hidden="true"
                className="inline-block h-2 w-2 rounded-[2px]"
                style={{
                  backgroundImage:
                    "repeating-linear-gradient(45deg, var(--muted-foreground) 0 1.5px, color-mix(in srgb, var(--muted-foreground) 30%, transparent) 1.5px 4px)",
                }}
              />
              右柱即梦
            </span>
            <span>
              · {formatBoundary(days[0].day)} 至 {formatBoundary(days[days.length - 1].day)}（{granularity === "hour" ? "按创建小时" : "按创建日"}）
            </span>
          </span>
        )}
      </div>
    </div>
  );
}
