import { useCallback, useEffect, useRef, useState } from "react";
import Activity from "lucide-react/dist/esm/icons/activity.mjs";
import RefreshCw from "lucide-react/dist/esm/icons/refresh-cw.mjs";
import { Button, Card, SegmentedControl, Spinner, cn, type SegmentedOption } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { formatTimeOfDay } from "@/lib/format";
import { fetchJobStats, fetchOverview } from "./api";
import { ProviderSummary } from "./components/provider-summary";
import { JobStatsChart } from "./components/job-stats-chart";
import type { JobStatsData, JobStatsRange, OverviewData } from "./types";

const UPDATE_INTERVAL = 30_000;

const rangeOptions: ReadonlyArray<SegmentedOption<JobStatsRange>> = [
  { value: "24h", label: "24 小时" },
  { value: "7d", label: "7 天" },
  { value: "30d", label: "30 天" },
];

const rangeSubtitle: Record<JobStatsRange, string> = {
  "24h": "近 24 小时每小时执行量，左柱 GPT / 右柱即梦，按动作堆叠",
  "7d": "近 7 天每日执行量，左柱 GPT / 右柱即梦，按动作堆叠",
  "30d": "近 30 天每日执行量，左柱 GPT / 右柱即梦，按动作堆叠",
};

export function OverviewPage() {
  const [range, setRange] = useState<JobStatsRange>("30d");
  const [stats, setStats] = useState<JobStatsData | null>(null);
  const [data, setData] = useState<OverviewData | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [statsLoading, setStatsLoading] = useState(false);
  const [overviewError, setOverviewError] = useState("");
  const [statsError, setStatsError] = useState("");
  const rangeRef = useRef<JobStatsRange>(range);
  const overviewController = useRef<AbortController | null>(null);
  const statsController = useRef<AbortController | null>(null);

  const loadStats = useCallback(async (targetRange: JobStatsRange) => {
    statsController.current?.abort();
    const request = new AbortController();
    statsController.current = request;
    setStatsLoading(true);
    try {
      const nextStats = await fetchJobStats(targetRange, request.signal);
      if (!request.signal.aborted) {
        setStats(nextStats);
        setStatsError("");
      }
    } catch (error) {
      if (!request.signal.aborted) {
        setStatsError(errorMessage(error));
      }
    } finally {
      if (!request.signal.aborted) {
        setStatsLoading(false);
        statsController.current = null;
      }
    }
  }, []);

  const load = useCallback(async () => {
    overviewController.current?.abort();
    const request = new AbortController();
    overviewController.current = request;
    setRefreshing(true);
    try {
      const [overviewResult] = await Promise.allSettled([
        fetchOverview(request.signal),
        loadStats(rangeRef.current),
      ]);
      if (!request.signal.aborted) {
        if (overviewResult.status === "fulfilled") {
          setData(overviewResult.value);
          setOverviewError("");
        } else {
          setOverviewError(errorMessage(overviewResult.reason));
        }
      }
    } finally {
      if (!request.signal.aborted) {
        setRefreshing(false);
        overviewController.current = null;
      }
    }
  }, [loadStats]);

  const handleRangeChange = useCallback(
    (nextRange: JobStatsRange) => {
      if (nextRange === rangeRef.current) return;
      rangeRef.current = nextRange;
      setRange(nextRange);
      void loadStats(nextRange);
    },
    [loadStats],
  );

  useEffect(() => {
    void load();
    const refreshVisible = () => {
      if (document.visibilityState === "visible" && !overviewController.current && !statsController.current) {
        void load();
      }
    };
    const timer = setInterval(refreshVisible, UPDATE_INTERVAL);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      overviewController.current?.abort();
      statsController.current?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [load]);

  const errorBanner =
    overviewError && statsError
      ? overviewError === statsError
        ? overviewError
        : `账号总览（${overviewError}）；任务统计（${statsError}）`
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
          <p className="mt-1 text-sm text-app-subtle">查看 GPT 与即梦账号统计及任务执行数据</p>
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
        <div className="space-y-4">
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

      <Card className="mt-4 p-3 sm:p-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="inline-flex items-center gap-1.5 text-sm font-semibold">
              <Activity aria-hidden="true" className="size-[13px] text-app-primary" />
              任务统计
            </h2>
            <p className="mt-0.5 text-[10px] text-app-subtle">{rangeSubtitle[range]}</p>
          </div>
          <SegmentedControl
            ariaLabel="任务统计时间范围"
            variant="pill"
            value={range}
            onChange={handleRangeChange}
            options={rangeOptions}
          />
        </div>
        {stats ? (
          <div className={cn("transition-opacity", statsLoading && stats.range !== range && "opacity-60")}>
            <JobStatsChart days={stats.days} range={stats.range} granularity={stats.granularity} />
          </div>
        ) : statsLoading || refreshing || !statsError ? (
          <div className="grid h-44 place-items-center sm:h-52">
            <Spinner label="加载任务统计" />
          </div>
        ) : (
          <div className="grid h-44 place-items-center text-sm text-app-subtle sm:h-52">
            暂时无法读取任务统计，请点击刷新重试。
          </div>
        )}
      </Card>
    </>
  );
}
