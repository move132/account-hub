import { useMemo } from "react";
import { Badge, Card, CardHeader, DataTable, LoadingPanel, Pagination, Spinner, type Column } from "@/components/ui";
import { cn } from "@/lib/cn";
import { formatDateTime, formatDuration } from "@/lib/format";
import { operationLabel, operationSuccessLabel, resultStatusLabel, resultStatusTone, type StatusTone } from "@/lib/status";

export interface AttemptRecord {
  id: string;
  operation: string;
  status: string;
  error_code?: string;
  error_message?: string;
  started_at: number;
  completed_at?: number;
}

export interface AttemptPageData<T extends AttemptRecord = AttemptRecord> {
  items: T[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export interface AttemptHistoryState {
  items: AttemptRecord[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  loading: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}

export function AttemptHistoryCard({
  history,
  resolveBadge,
}: {
  history: AttemptHistoryState;
  resolveBadge?: (attempt: AttemptRecord) => { tone: StatusTone; label: string } | null;
}) {
  const columns = useMemo<Array<Column<AttemptRecord>>>(
    () => [
      {
        key: "operation",
        header: "操作",
        className: "w-28 whitespace-nowrap pl-4",
        render: (attempt) => <span className="font-medium">{operationLabel(attempt.operation)}</span>,
      },
      {
        key: "status",
        header: "状态",
        className: "w-28 whitespace-nowrap",
        render: (attempt) => {
          const custom = resolveBadge?.(attempt);
          const tone = custom?.tone ?? resultStatusTone(attempt.status);
          const label = custom?.label ?? resultStatusLabel(attempt.status);
          return <Badge tone={tone}>{label}</Badge>;
        },
      },
      {
        key: "detail",
        header: "结果说明",
        className: "min-w-[220px]",
        render: (attempt) => {
          if (!attempt.error_message && !attempt.error_code) {
            const fallback = attempt.status === "succeeded" ? operationSuccessLabel(attempt.operation) : "—";
            return <span className="text-sm text-app-subtle">{fallback}</span>;
          }
          return (
            <div className="grid gap-0.5">
              {attempt.error_message && <p className="break-words text-sm">{attempt.error_message}</p>}
              {attempt.error_code && <p className="font-mono text-xs text-app-subtle">{attempt.error_code}</p>}
            </div>
          );
        },
      },
      {
        key: "duration",
        header: "耗时",
        className: "w-28 whitespace-nowrap",
        render: (attempt) => (
          <span className="text-xs text-app-subtle">{formatDuration(attempt.started_at, attempt.completed_at)}</span>
        ),
      },
      {
        key: "started_at",
        header: "执行时间",
        className: "w-44 whitespace-nowrap pr-4",
        render: (attempt) => <span className="text-xs text-app-subtle">{formatDateTime(attempt.started_at)}</span>,
      },
    ],
    [resolveBadge],
  );

  const initialLoading = history.loading && history.items.length === 0;

  return (
    <Card className="mt-4">
      <CardHeader
        title="执行记录"
        description={`共 ${history.total} 条记录`}
        action={history.loading && !initialLoading ? <Spinner /> : undefined}
      />
      {initialLoading ? (
        <LoadingPanel minHeight="min-h-36" />
      ) : (
        <div
          className={cn(
            "[&_table]:min-w-[640px] [&_td]:py-3 [&_th]:py-3 transition-opacity",
            history.loading && "opacity-60",
          )}
        >
          <DataTable columns={columns} rows={history.items} emptyText="暂无执行记录" />
        </div>
      )}
      {history.total > 0 && (
        <Pagination
          page={history.page}
          totalPages={history.totalPages}
          pageSize={history.pageSize}
          onPageSizeChange={history.onPageSizeChange}
          onPageChange={history.onPageChange}
        />
      )}
    </Card>
  );
}
