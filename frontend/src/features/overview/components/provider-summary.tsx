import { Link } from "react-router-dom";
import ArrowUpRight from "lucide-react/dist/esm/icons/arrow-up-right.mjs";
import CircleCheck from "lucide-react/dist/esm/icons/circle-check.mjs";
import CircleX from "lucide-react/dist/esm/icons/circle-x.mjs";
import Clock from "lucide-react/dist/esm/icons/clock.mjs";
import KeyRound from "lucide-react/dist/esm/icons/key-round.mjs";
import UsersRound from "lucide-react/dist/esm/icons/users-round.mjs";
import { Button, cn } from "@/components/ui";
import type { Counts, Provider } from "../types";

function formatPercent(part: number, whole: number) {
  if (whole <= 0 || part === 0) return "0%";
  if (part === whole) return "100%";
  return `${((part / whole) * 100).toFixed(1)}%`;
}

export function ProviderSummary({ provider, summary }: { provider: Provider; summary: Counts }) {
  const title = provider === "tokens" ? "GPT账号" : "即梦账号";
  const ProviderIcon = provider === "tokens" ? KeyRound : UsersRound;
  const checked = summary.valid + summary.invalid;
  const pending = Math.max(0, summary.total - checked);

  const metrics = [
    {
      key: "total",
      label: "账号总数",
      value: summary.total.toLocaleString("zh-CN"),
      subtext:
        summary.total === 0
          ? "暂无账号"
          : `启用 ${summary.enabled.toLocaleString("zh-CN")} · 禁用 ${summary.disabled.toLocaleString("zh-CN")}`,
      icon: ProviderIcon,
      to: `/${provider}`,
    },
    {
      key: "valid",
      label: "有效账号",
      value: summary.valid.toLocaleString("zh-CN"),
      subtext:
        checked > 0
          ? `有效率 ${formatPercent(summary.valid, checked)} · 已检查 ${checked.toLocaleString("zh-CN")}`
          : "暂无检查结果",
      icon: CircleCheck,
      to: `/${provider}?check_state=valid`,
    },
    {
      key: "invalid",
      label: "无效账号",
      value: summary.invalid.toLocaleString("zh-CN"),
      subtext:
        summary.invalid > 0
          ? `占已检查 ${formatPercent(summary.invalid, checked)}`
          : checked > 0
            ? "暂无无效账号"
            : "暂无检查结果",
      icon: CircleX,
      to: `/${provider}?check_state=invalid`,
    },
    {
      key: "pending",
      label: "未检查 / 异常",
      value: pending.toLocaleString("zh-CN"),
      subtext: summary.total === 0 ? "暂无账号" : pending > 0 ? "不计入有效与无效" : "全部账号已完成检查",
      icon: Clock,
      to: `/${provider}`,
      title: pending > 0 ? "检查结果为未检查或异常的账号，不计入有效与无效" : undefined,
    },
  ];

  return (
    <section aria-label={title} className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "grid size-6 shrink-0 place-items-center rounded-md",
              provider === "tokens" ? "bg-app-primary/10 text-app-primary" : "bg-app-info/10 text-app-info",
            )}
          >
            <ProviderIcon aria-hidden="true" className="size-3.5" strokeWidth={1.7} />
          </span>
          <h2 className="text-sm font-semibold">{title}</h2>
        </div>
        <Button asChild size="sm" variant="ghost" className="!h-6 gap-1 !px-2 !text-xs text-app-subtle">
          <Link to={`/${provider}`}>
            管理账号
            <ArrowUpRight aria-hidden="true" className="size-[13px]" />
          </Link>
        </Button>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map((metric) => {
          const MetricIcon = metric.icon;
          return (
            <Link
              key={metric.key}
              to={metric.to}
              title={metric.title}
              aria-label={`${title} · ${metric.label} ${metric.value}`}
              className={cn(
                "group flex min-w-0 flex-col justify-between rounded-2xl border border-app-border/75 bg-app-muted/45 px-5 py-4 transition-colors",
                "hover:border-app-border hover:bg-app-muted/80",
                "dark:border-app-border/80 dark:bg-app-surface dark:hover:border-app-subtle/40 dark:hover:bg-app-hover/65",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-ring",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm text-app-subtle">{metric.label}</span>
                <MetricIcon
                  aria-hidden="true"
                  className="size-4 shrink-0 text-app-subtle/80 transition-colors group-hover:text-app-foreground"
                  strokeWidth={1.6}
                />
              </div>
              <strong
                className={cn(
                  "mt-3 block truncate text-[28px] font-semibold leading-8 tracking-tight tabular-nums",
                  metric.key === "valid" ? "text-app-success" : "text-app-foreground",
                )}
              >
                {metric.value}
              </strong>
              <p className="mt-2.5 truncate text-xs text-app-subtle">{metric.subtext}</p>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
