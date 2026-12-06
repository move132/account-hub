import { Link } from "react-router-dom";
import ArrowUpRight from "lucide-react/dist/esm/icons/arrow-up-right.mjs";
import KeyRound from "lucide-react/dist/esm/icons/key-round.mjs";
import UsersRound from "lucide-react/dist/esm/icons/users-round.mjs";
import { Button, Card, cn } from "@/components/ui";
import type { Counts, Provider } from "../types";

export function ProviderSummary({ provider, summary }: { provider: Provider; summary: Counts }) {
  const title = provider === "tokens" ? "GPT账号" : "即梦账号";
  const Icon = provider === "tokens" ? KeyRound : UsersRound;
  const metrics = [
    { key: "total", label: "账号总数", to: `/${provider}` },
    { key: "valid", label: "有效", to: `/${provider}?check_state=valid` },
    { key: "invalid", label: "无效", to: `/${provider}?check_state=invalid` },
  ] as const;
  const pending = summary.total - summary.valid - summary.invalid;

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "grid size-7 shrink-0 place-items-center rounded-md",
              provider === "tokens" ? "bg-app-primary/10 text-app-primary" : "bg-app-info/10 text-app-info",
            )}
          >
            <Icon aria-hidden="true" className="size-3.5" strokeWidth={1.7} />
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
      <div className="grid grid-cols-3 divide-x divide-app-border/60 border-t border-app-border/60">
        {metrics.map((metric) => (
          <Link
            key={metric.key}
            to={metric.to}
            aria-label={`${title} · ${metric.label} ${summary[metric.key]}`}
            className="min-w-0 px-3 py-2.5 transition-colors hover:bg-app-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-app-ring"
          >
            <span className="block text-xs text-app-subtle">{metric.label}</span>
            <strong
              className={cn(
                "mt-0.5 block break-all text-[22px] font-semibold leading-7 tracking-tight tabular-nums",
                metric.key === "valid" && "text-app-success",
                metric.key === "invalid" && "text-app-danger",
              )}
            >
              {summary[metric.key].toLocaleString("zh-CN")}
            </strong>
          </Link>
        ))}
      </div>
      <p
        className={cn(
          "border-t border-app-border/60 px-3 py-1.5 text-[11px]",
          pending > 0 ? "text-app-warning" : "text-app-subtle",
        )}
        title={pending > 0 ? "检查结果为未检查或异常的账号，不计入有效与无效" : undefined}
      >
        {summary.total === 0
          ? "暂无账号"
          : pending > 0
            ? `未检查/异常 ${pending.toLocaleString("zh-CN")} 个`
            : "全部账号已完成检查"}
      </p>
    </Card>
  );
}
