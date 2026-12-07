import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import CheckCircle from "lucide-react/dist/esm/icons/circle-check.mjs";
import HardDrive from "lucide-react/dist/esm/icons/hard-drive.mjs";
import Pencil from "lucide-react/dist/esm/icons/pencil.mjs";
import RefreshCw from "lucide-react/dist/esm/icons/refresh-cw.mjs";
import Trash2 from "lucide-react/dist/esm/icons/trash-2.mjs";
import { BatchActionBar } from "@/components/shared";
import {
  ActionMenu,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  Dialog,
  IconButton,
  Input,
  LoadingPanel,
  PageHeader,
  Pagination,
  Select,
  Spinner,
  type Column,
} from "@/components/ui";
import { useImportJobPoller, type ImportJobTracker } from "@/hooks/use-job-poller";
import { useUrlListParams } from "@/hooks/use-url-list-params";
import { errorMessage, saveBlob } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { accountStatusLabel, accountStatusTone, checkStateLabel, checkStateTone } from "@/lib/status";
import { useToast } from "@/providers/toast-provider";
import { createTokenBatchJob, deleteToken, exportTokens, fetchTokenForEdit, fetchTokens, runTokenAction } from "./api";
import { TokenFormDialog } from "./components/token-form-dialog";
import type { TokenEditView, TokenView } from "./types";

const TokenContentDialog = lazy(() => import("./components/token-content-dialog"));
const TokenImportDialog = lazy(() =>
  import("./components/token-import-dialog").then((module) => ({ default: module.TokenImportDialog })),
);

const statusFilterOptions = [
  { value: "all", label: "全部状态" },
  { value: "enabled", label: "已启用" },
  { value: "disabled", label: "已禁用" },
];

const checkStateFilterOptions = [
  { value: "all", label: "全部检查结果" },
  { value: "valid", label: "有效" },
  { value: "invalid", label: "无效" },
  { value: "unchecked", label: "未检查" },
  { value: "error", label: "异常" },
];

export function TokensPage() {
  const { page, pageSize, search, debouncedSearch, status, checkState, updateParam } = useUrlListParams();
  const [items, setItems] = useState<TokenView[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(new Set<string>());
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TokenEditView | null>(null);
  const [deleting, setDeleting] = useState<TokenView | null>(null);
  const [content, setContent] = useState<TokenView | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importJob, setImportJob] = useState<ImportJobTracker | null>(null);
  const [batchJob, setBatchJob] = useState<ImportJobTracker | null>(null);
  const [exporting, setExporting] = useState(false);
  const { notify } = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchTokens({ page, pageSize, search: debouncedSearch, status, checkState });
      setItems(data.items);
      setTotal(data.total);
      setTotalPages(data.total_pages);
      setSelected(new Set());
    } catch (error) {
      notify("GPT账号加载失败", errorMessage(error), "danger");
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, debouncedSearch, status, checkState, notify]);

  useEffect(() => { void load(); }, [load]);
  const clearImportJob = useCallback(() => setImportJob(null), []);
  useImportJobPoller({ job: importJob, completedTitle: "GPT账号导入完成", onClear: clearImportJob, onComplete: load });
  const clearBatchJob = useCallback(() => setBatchJob(null), []);
  useImportJobPoller({ job: batchJob, completedTitle: "批量任务完成", onClear: clearBatchJob, onComplete: load });

  // 删除等操作后当前页可能越界，回退到最后一页
  useEffect(() => {
    const lastPage = Math.max(totalPages, 1);
    if (!loading && page > lastPage) updateParam("page", String(lastPage));
  }, [loading, page, totalPages, updateParam]);

  const openCreate = () => { setEditing(null); setFormOpen(true); };
  const openEdit = useCallback(async (item: TokenView) => {
    try {
      setEditing(await fetchTokenForEdit(item.id));
      setFormOpen(true);
    } catch (error) {
      notify("加载编辑信息失败", errorMessage(error), "danger");
    }
  }, [notify]);

  const remove = async () => {
    if (!deleting) return;
    try {
      await deleteToken(deleting.id);
      notify("GPT账号已删除");
      setDeleting(null);
      await load();
    } catch (error) {
      notify("删除失败", errorMessage(error), "danger");
    }
  };

  const action = useCallback(async (item: TokenView, name: "checks" | "refreshes") => {
    try {
      await runTokenAction(item.id, name);
      notify(name === "checks" ? "检查完成" : "刷新完成");
      await load();
    } catch (error) {
      notify("操作失败", errorMessage(error), "danger");
    }
  }, [load, notify]);

  const batch = async (actionName: string) => {
    if (!selected.size) return;
    try {
      const data = await createTokenBatchJob(actionName, [...selected]);
      notify("批量任务已创建", data.job.id, "info");
      setSelected(new Set());
      setBatchJob({ id: data.job.id });
    } catch (error) {
      notify("创建任务失败", errorMessage(error), "danger");
    }
  };

  const exportSelected = async () => {
    if (selected.size === 0) return;
    const count = selected.size;
    setExporting(true);
    try {
      const data = await exportTokens([...selected]);
      saveBlob(data.filename, data.blob);
      notify(`已导出 ${count} 个 GPT账号`);
    } catch (error) {
      notify("导出失败", errorMessage(error), "danger");
    } finally {
      setExporting(false);
    }
  };

  const columns = useMemo<Array<Column<TokenView>>>(() => [
    { key: "account", header: "账号", render: (item) => (
      <div>
        <Link className="font-medium hover:text-app-primary" to={`/tokens/${item.id}`}>{item.email || item.name || "未命名"}</Link>
        <p className="mt-1 font-mono text-xs text-app-subtle">{item.name}</p>
        <p className="mt-1 font-mono text-xs text-app-subtle">{item.access_token_masked}</p>
      </div>
    ) },
    { key: "session", header: "Session", render: (item) => <span className="font-mono text-xs text-app-subtle">{item.session_token_masked || "—"}</span> },
    { key: "status", header: "账号状态", render: (item) => (
      <div className="flex flex-wrap gap-1">
        <Badge tone={accountStatusTone(item.status)}>{accountStatusLabel(item.status)}</Badge>
        <Badge tone={checkStateTone(item.check_state)}>{checkStateLabel(item.check_state)}</Badge>
      </div>
    ) },
    { key: "note", header: "标注", render: (item) => <span className="block max-w-64 truncate text-xs text-app-subtle" title={item.note || undefined}>{item.note || "—"}</span> },
    { key: "updated", header: "更新时间", render: (item) => <span className="text-xs text-app-subtle">{formatDateTime(item.updated_at)}</span> },
    { key: "actions", header: "操作", className: "w-24 text-center", render: (item) => (
      <div className="flex items-center justify-center gap-1">
        <IconButton aria-label="存储与聊天" title="存储与聊天" onClick={() => setContent(item)}><HardDrive aria-hidden="true" /></IconButton>
        <ActionMenu label="操作" items={[
          { label: "检查", icon: <CheckCircle aria-hidden="true" className="size-4" />, onSelect: () => action(item, "checks") },
          { label: "刷新", icon: <RefreshCw aria-hidden="true" className="size-4" />, onSelect: () => action(item, "refreshes"), disabled: !item.has_session_token },
          { label: "编辑", icon: <Pencil aria-hidden="true" className="size-4" />, onSelect: () => openEdit(item) },
          { label: "删除", icon: <Trash2 aria-hidden="true" className="size-4" />, onSelect: () => setDeleting(item), danger: true },
        ]} />
      </div>
    ) },
  ], [action, openEdit]);

  return (
    <>
      {importOpen ? (
        <Suspense fallback={<Dialog open onOpenChange={setImportOpen} title="导入 GPT账号"><Spinner label="加载导入工具" /></Dialog>}>
          <TokenImportDialog onClose={() => setImportOpen(false)} onImported={(id, skipped) => { if (id) setImportJob({ id, skipped }); }} />
        </Suspense>
      ) : null}
      {content ? (
        <Suspense fallback={<Dialog open onOpenChange={(open) => { if (!open) setContent(null); }} title="存储与聊天" description={content.email || content.name || "未命名账号"} contentClassName="w-[min(96vw,1200px)]"><LoadingPanel label="加载账号内容" /></Dialog>}>
          <TokenContentDialog key={content.id} tokenId={content.id} label={content.email || content.name || "未命名账号"} onClose={() => setContent(null)} />
        </Suspense>
      ) : null}
      <PageHeader title="GPT账号" description={`管理账号凭据、检查与刷新 · 共 ${total} 个账号`} actions={<>
        <Button onClick={() => setImportOpen(true)}>批量导入</Button>
        <Button disabled={selected.size === 0 || exporting} onClick={() => void exportSelected()}>{exporting ? "导出中…" : "导出选中"}</Button>
        <Button variant="primary" onClick={openCreate}>新增账号</Button>
      </>} />
      <Card>
        <div className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-app-border p-3">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <Input aria-label="搜索 GPT账号" name="token-search" autoComplete="off" spellCheck={false} className="max-w-sm" placeholder="搜索名称、邮箱或标注…" value={search} onChange={(event) => updateParam("search", event.target.value)} />
            <Select ariaLabel="GPT账号状态筛选" value={status} onValueChange={(value) => updateParam("status", value)} options={statusFilterOptions} />
            <Select ariaLabel="GPT账号检查结果筛选" value={checkState} onValueChange={(value) => updateParam("check_state", value)} options={checkStateFilterOptions} />
            <IconButton aria-label="刷新列表" title="刷新列表" disabled={loading} onClick={() => void load()}>
              <RefreshCw aria-hidden="true" className={loading ? "animate-spin" : undefined} />
            </IconButton>
          </div>
          <BatchActionBar selectedCount={selected.size} entityLabel=" GPT账号" onBatchAction={batch} />
        </div>
        {loading ? <LoadingPanel /> : <DataTable columns={columns} rows={items} selected={selected} onSelectionChange={setSelected} emptyText="还没有 GPT账号" />}
        <Pagination page={page} totalPages={totalPages} pageSize={pageSize} onPageSizeChange={(value) => updateParam("page_size", String(value))} onPageChange={(value) => updateParam("page", String(value))} />
      </Card>
      <TokenFormDialog open={formOpen} editing={editing} onOpenChange={setFormOpen} onSaved={load} />
      <ConfirmDialog open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)} title="删除 GPT账号" description={`确定删除 ${deleting?.email || deleting?.name || "该 GPT账号"}？凭据将立即删除。`} confirmLabel="删除" danger onConfirm={() => void remove()} />
    </>
  );
}
