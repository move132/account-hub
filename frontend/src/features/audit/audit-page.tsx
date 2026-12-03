import { useCallback, useEffect, useState } from "react";
import { Badge, Card, DataTable, LoadingPanel, PageHeader, Pagination, type Column } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { parsePageSize } from "@/lib/pagination";
import { auditActionLabel, targetKindLabel } from "@/lib/status";
import { useToast } from "@/providers/toast-provider";
import { fetchAuditLogs, type AuditEntry } from "./api";

const columns: Array<Column<AuditEntry>> = [
  {
    key: "action",
    header: "操作",
    render: (entry) => (
      <div>
        <p className="font-medium">{entry.summary}</p>
        <p className="mt-1 font-mono text-xs text-app-subtle">{auditActionLabel(entry.action)}</p>
        {entry.api_key_id && (
          <p className="mt-1 break-all font-mono text-xs text-app-subtle">API Key：{entry.api_key_id}</p>
        )}
      </div>
    ),
  },
  {
    key: "target",
    header: "目标",
    render: (entry) => (
      <div className="flex gap-1">
        <Badge tone="success">{targetKindLabel(entry.target_kind)}</Badge>
        <span className="mt-1 max-w-60 truncate font-mono text-xs text-app-subtle">{entry.target_id || ""}</span>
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
    render: (entry) => <span className="text-xs text-app-subtle">{formatDateTime(entry.created_at)}</span>,
  },
];

export function AuditPage() {
  const [items, setItems] = useState<AuditEntry[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const { notify } = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAuditLogs(page, pageSize);
      setItems(data.items);
      setTotalPages(data.total_pages);
    } catch (error) {
      notify("审计日志加载失败", errorMessage(error), "danger");
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const changePageSize = (value: number) => {
    setPageSize(parsePageSize(value));
    setPage(1);
  };

  return (
    <>
      <PageHeader title="审计日志" description="记录管理员登录、凭据变更、批量操作和设置修改" />
      <Card>
        {loading ? <LoadingPanel /> : <DataTable columns={columns} rows={items} emptyText="暂无审计记录" />}
        <Pagination
          page={page}
          totalPages={totalPages}
          pageSize={pageSize}
          onPageSizeChange={changePageSize}
          onPageChange={setPage}
        />
      </Card>
    </>
  );
}
