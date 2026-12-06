import { useCallback, useEffect, useRef, useState } from "react";
import Activity from "lucide-react/dist/esm/icons/activity.mjs";
import RefreshCw from "lucide-react/dist/esm/icons/refresh-cw.mjs";
import { Button, Card, Spinner, cn } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { formatTimeOfDay } from "@/lib/format";
import { fetchJobStats, fetchOverview } from "./api";
import { ProviderSummary } from "./components/provider-summary";
import { JobStatsChart } from "./components/job-stats-chart";
import type { JobStatsData, OverviewData } from "./types";

const UPDATE_INTERVAL = 30_000;

export function OverviewPage() {
  const [stats, setStats] = useState<JobStatsData | null>(null);
  const [data, setData] = useState<OverviewData | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [overviewError, setOverviewError] = useState("");
  const [statsError, setStatsError] = useState("");
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setRefreshing(true);
    try {
      const [overviewResult, statsResult] = await Promise.allSettled([
        fetchOverview(request.signal),
        fetchJobStats(request.signal),
      ]);
      if (!request.signal.aborted) {
        if (overviewResult.status === "fulfilled") {
          setData(overviewResult.value);
          setOverviewError("");
        } else {
          setOverviewError(errorMessage(overviewResult.reason));
        }
        if (statsResult.status === "fulfilled") {
          setStats(statsResult.value);
          setStatsError("");
        } else {
          setStatsError(errorMessage(statsResult.reason));
        }
      }
    } finally {
      if (!request.signal.aborted) {
        setRefreshing(false);
        controller.current = null;
      }
    }
  }, []);

  useEffect(() => {
    void load();
    const refreshVisible = () => {
      if (document.visibilityState === "visible" && !controller.current) void load();
    };
    const timer = setInterval(refreshVisible, UPDATE_INTERVAL);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      controller.current?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [load]);

  const errorBanner =
    overviewError && statsError
      ? overviewError === statsError
        ? overviewError
        : `账号总览（${overviewError}）；批量任务统计（${statsError}）`
      : overviewError || statsError;
  const hasPreviousData =
    (Boolean(overviewError) && Boolean(data)) || (Boolean(statsError) && Boolean(stats));

  return (
    <>
      <header className="mb-3 flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="text-xl font-semibold tracking-tight">账号总览</h1>
            <p className="text-[11px] text-app-subtle">
              {data ? `更新于 ${formatTimeOfDay(data.as_of)}` : overviewError && !refreshing ? "尚未获取数据" : "正在获取数据…"}
            </p>
          </div>
          <p className="mt-1 text-sm text-app-subtle">查看 GPT 与即梦账号统计及每日批量任务数据</p>
        </div>
        <Button disabled={refreshing} onClick={() => void load()}>
          <RefreshCw
            aria-hidden="true"
            className={cn("size-[13px]", refreshing && "animate-spin motion-reduce:animate-none")}
          />
          {refreshing ? "更新中…" : "刷新数据"}
        </Button>
      </header>

      {errorBanner && (
        <p role="alert" className="mb-3 rounded-md border border-app-danger/20 bg-app-danger/5 px-3 py-2 text-xs text-app-danger">
          更新失败：{errorBanner}
          {hasPreviousData ? "，当前展示上次读取的数据。" : "，请重试。"}
        </p>
      )}

      {data ? (
        <div className="grid items-start gap-3 lg:grid-cols-2">
          <ProviderSummary provider="tokens" summary={data.tokens} />
          <ProviderSummary provider="dreamina" summary={data.dreamina} />
        </div>
      ) : refreshing || !overviewError ? (
        <Card className="grid min-h-32 place-items-center">
          <Spinner label="加载账号总览" />
        </Card>
      ) : (
        <Card className="grid min-h-32 place-items-center p-4 text-center text-sm text-app-subtle">
          暂时无法读取总览，请点击刷新重试。
        </Card>
      )}

      <Card className="mt-3 p-3 sm:p-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="inline-flex items-center gap-1.5 text-sm font-semibold">
              <Activity aria-hidden="true" className="size-[13px] text-app-primary" />
              批量任务统计
            </h2>
            <p className="mt-0.5 text-[10px] text-app-subtle">近 30 天每日执行量，左柱 GPT / 右柱即梦，按动作堆叠</p>
          </div>
        </div>
        {stats ? (
          <JobStatsChart days={stats.days} />
        ) : refreshing || !statsError ? (
          <div className="grid h-44 place-items-center sm:h-52">
            <Spinner label="加载批量任务统计" />
          </div>
        ) : (
          <div className="grid h-44 place-items-center text-sm text-app-subtle sm:h-52">
            暂时无法读取批量任务统计，请点击刷新重试。
          </div>
        )}
      </Card>
    </>
  );
}
