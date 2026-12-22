import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Eye from "lucide-react/dist/esm/icons/eye.mjs";
import {
  Badge,
  Button,
  Card,
  DataTable,
  DatePicker,
  IconButton,
  Input,
  LoadingPanel,
  PageHeader,
  Pagination,
  Select,
  type Column,
} from "@/components/ui";
import { useSearchParam } from "@/hooks/use-search-param";
import { errorMessage } from "@/lib/api";
import { dayjs, SHANGHAI_TZ } from "@/lib/dayjs";
import { formatDateTime, parseIsoDate } from "@/lib/format";
import { parsePageSize } from "@/lib/pagination";
import { auditActionLabel, auditTargetKindOptions, getAuditActionOptions, targetKindLabel } from "@/lib/status";
import { useToast } from "@/providers/toast-provider";
import { createAuditQuery, type AuditEntry, type AuditPageData } from "./api";
import { AuditDetailDialog } from "./components/audit-detail-dialog";

type AuditFilterKey = "page" | "page_size" | "search" | "target_kind" | "action" | "start_date" | "end_date";

function toDateBoundaryMs(value: string, endOfDay: boolean): number | undefined {
  if (!parseIsoDate(value)) return undefined;
  const start = dayjs.tz(`${value} 00:00:00`, SHANGHAI_TZ);
  if (!start.isValid()) return undefined;
  return endOfDay ? start.add(1, "day").valueOf() - 1 : start.valueOf();
}

function buildColumns(onInspect: (entry: AuditEntry) => void): Array<Column<AuditEntry>> {
  return [
    {
      key: "action",
      header: "操作",
      render: (entry) => (
        <div className="min-w-0 max-w-md">
          <Button
            variant="ghost"
            size="sm"
            className="h-auto max-w-full cursor-pointer justify-start p-0 text-left text-sm font-medium text-app-foreground hover:bg-transparent hover:text-app-primary"
            onClick={() => onInspect(entry)}
          >
            <span className="line-clamp-2 break-all">{entry.summary}</span>
          </Button>
          <p className="mt-1 font-mono text-xs text-app-subtle">{auditActionLabel(entry.action)}</p>
          {entry.api_key_id && (
            <p className="mt-1 break-all font-mono text-xs text-app-subtle">
              API Key：{entry.api_key_name ? `${entry.api_key_name} (${entry.api_key_id})` : entry.api_key_id}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "target",
      header: "目标",
      render: (entry) => (
        <div className="min-w-0 max-w-64">
          <div className="flex items-center gap-1.5">
            <Badge tone="success">{targetKindLabel(entry.target_kind)}</Badge>
            {entry.target_label ? (
              <span className="truncate text-xs font-medium text-app-foreground" title={entry.target_label}>
                {entry.target_label}
              </span>
            ) : entry.target_id ? (
              <span className="truncate font-mono text-xs text-app-subtle" title={entry.target_id}>
                {entry.target_id}
              </span>
            ) : null}
          </div>
          {entry.target_label && entry.target_id && entry.target_id !== entry.target_label && (
            <p className="mt-1 truncate font-mono text-xs text-app-subtle" title={entry.target_id}>
              {entry.target_id}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "request",
      header: "请求",
      render: (entry) => (
        <div className="font-mono text-xs text-app-subtle">
          <p>{entry.request_id}</p>
          <p className="mt-1">{entry.remote_addr}</p>
        </div>
      ),
    },
    {
      key: "time",
      header: "时间",
      render: (entry) => <span className="whitespace-nowrap text-xs text-app-subtle">{formatDateTime(entry.created_at)}</span>,
    },
    {
      key: "details",
      header: "详情",
      className: "w-16 text-center",
      render: (entry) => (
        <div className="flex justify-center">
          <IconButton aria-label="查看详情" title="查看详情" onClick={() => onInspect(entry)}>
            <Eye aria-hidden="true" />
          </IconButton>
        </div>
      ),
    },
  ];
}

export function AuditPage() {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get("page") || 1));
  const pageSize = parsePageSize(params.get("page_size"));
  const { search, searchInput, setSearchInput } = useSearchParam();
  const targetKind = params.get("target_kind") || "all";
  const rawAction = params.get("action") || "all";
  const startDate = params.get("start_date") || "";
  const endDate = params.get("end_date") || "";
  const actionOptions = useMemo(() => getAuditActionOptions(targetKind), [targetKind]);
  const action = actionOptions.some((option) => option.value === rawAction) ? rawAction : "all";
  const hasActiveFilters =
    Boolean(searchInput.trim()) || targetKind !== "all" || action !== "all" || Boolean(startDate) || Boolean(endDate);

  const [query] = useState(createAuditQuery);
  const [result, setResult] = useState<AuditPageData | null>(null);
  const { items = [], total = 0, total_pages: totalPages = 0 } = result ?? {};
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<AuditEntry | null>(null);
  const { notify } = useToast();
  const columns = useMemo(() => buildColumns(setDetail), []);

  const updateParam = useCallback(
    (key: AuditFilterKey, value: string) => {
      if (key === "search") {
        setSearchInput(value);
        return;
      }
      const next = new URLSearchParams(params);
      if (!value || value === "all") next.delete(key);
      else next.set(key, value);
      if (key === "target_kind") {
        const nextActions = getAuditActionOptions(value || "all");
        const currentAction = next.get("action");
        if (currentAction && !nextActions.some((option) => option.value === currentAction)) {
          next.delete("action");
        }
      }
      if (key !== "page") next.delete("page");
      setParams(next);
    },
    [params, setParams, setSearchInput],
  );

  const resetFilters = useCallback(() => {
    setSearchInput("");
    const next = new URLSearchParams();
    const rawPageSize = params.get("page_size");
    if (rawPageSize) next.set("page_size", rawPageSize);
    setParams(next);
  }, [params, setParams, setSearchInput]);

  useLayoutEffect(() => {
    setLoading(true);
    void query.load(
      {
        page,
        pageSize,
        search,
        targetKind,
        action,
        from: toDateBoundaryMs(startDate, false),
        to: toDateBoundaryMs(endDate, true),
      },
      setResult,
      (error) => notify("审计日志加载失败", errorMessage(error), "danger"),
      () => setLoading(false),
    );
    return query.abort;
  }, [page, pageSize, search, targetKind, action, startDate, endDate, notify, query]);

  const changePageSize = (value: number) => {
    updateParam("page_size", String(parsePageSize(value)));
  };

  return (
    <>
      <PageHeader
        title="审计日志"
        description={`记录管理员登录、凭据变更、批量操作和设置修改 · 共 ${total} 条记录`}
      />
      <Card>
        <div className="flex min-h-14 flex-wrap items-center gap-3 border-b border-app-border p-3">
          <Input
            aria-label="搜索审计日志"
            name="audit-search"
            autoComplete="off"
            spellCheck={false}
            className="max-w-sm"
            placeholder="搜索摘要、账号、目标 ID、请求 ID 或来源地址…"
            value={searchInput}
            onChange={(event) => updateParam("search", event.target.value)}
          />
          <Select
            ariaLabel="目标类型筛选"
            value={targetKind}
            onValueChange={(value) => updateParam("target_kind", value)}
            options={auditTargetKindOptions}
          />
          <Select
            ariaLabel="操作动作筛选"
            value={action}
            onValueChange={(value) => updateParam("action", value)}
            options={actionOptions}
          />
          <div className="flex items-center gap-1.5">
            <DatePicker
              aria-label="开始日期"
              placeholder="开始日期"
              className="w-36"
              value={startDate}
              max={endDate || undefined}
              onValueChange={(value) => updateParam("start_date", value)}
            />
            <span aria-hidden="true" className="text-xs text-app-subtle">
              至
            </span>
            <DatePicker
              aria-label="结束日期"
              placeholder="结束日期"
              className="w-36"
              value={endDate}
              min={startDate || undefined}
              onValueChange={(value) => updateParam("end_date", value)}
            />
          </div>
          {hasActiveFilters && (
            <Button size="sm" className="h-8" onClick={resetFilters}>
              重置
            </Button>
          )}
        </div>
        {loading ? (
          <LoadingPanel />
        ) : (
          <DataTable
            columns={columns}
            rows={items}
            emptyText={hasActiveFilters ? "没有符合筛选条件的审计记录" : "暂无审计记录"}
          />
        )}
        <Pagination
          page={page}
          totalPages={totalPages}
          pageSize={pageSize}
          onPageSizeChange={changePageSize}
          onPageChange={(value) => updateParam("page", String(value))}
        />
      </Card>
      {detail && <AuditDetailDialog key={detail.id} initialEntry={detail} onClose={() => setDetail(null)} />}
    </>
  );
}
