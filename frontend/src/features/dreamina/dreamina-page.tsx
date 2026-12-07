import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import CheckCircle from "lucide-react/dist/esm/icons/circle-check.mjs";
import Images from "lucide-react/dist/esm/icons/images.mjs";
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
  IconButton,
  Input,
  LoadingPanel,
  PageHeader,
  Pagination,
  Select,
  TooltipText,
  type Column,
} from "@/components/ui";
import { useImportJobPoller, type ImportJobTracker } from "@/hooks/use-job-poller";
import { useUrlListParams } from "@/hooks/use-url-list-params";
import { errorMessage, saveBlob } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { accountStatusLabel, accountStatusTone, checkStateLabel, checkStateTone } from "@/lib/status";
import { useToast } from "@/providers/toast-provider";
import {
  createDreaminaBatchJob,
  deleteDreaminaAccount,
  exportDreaminaSessions,
  fetchDreaminaAccountForEdit,
  fetchDreaminaAccounts,
  runDreaminaAction,
} from "./api";
import { DreaminaAssetsDialog } from "./components/dreamina-assets-dialog";
import { DreaminaFormDialog } from "./components/dreamina-form-dialog";
import { DreaminaImportDialog } from "./components/dreamina-import-dialog";
import type { DreaminaEditView, DreaminaView } from "./types";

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

export function DreaminaPage() {
  const { page, pageSize, search, debouncedSearch, status, checkState, updateParam } = useUrlListParams();
  const [items, setItems] = useState<DreaminaView[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(new Set<string>());
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DreaminaEditView | null>(null);
  const [deleting, setDeleting] = useState<DreaminaView | null>(null);
  const [assetsAccount, setAssetsAccount] = useState<DreaminaView | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importJob, setImportJob] = useState<ImportJobTracker | null>(null);
  const [batchJob, setBatchJob] = useState<ImportJobTracker | null>(null);
  const [exporting, setExporting] = useState(false);
  const { notify } = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchDreaminaAccounts({ page, pageSize, search: debouncedSearch, status, checkState });
      setItems(data.items);
      setTotal(data.total);
      setTotalPages(data.total_pages);
      setSelected(new Set());
    } catch (error) {
      notify("即梦账号加载失败", errorMessage(error), "danger");
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, debouncedSearch, status, checkState, notify]);

  useEffect(() => { void load(); }, [load]);

  const clearImportJob = useCallback(() => setImportJob(null), []);
  useImportJobPoller({ job: importJob, completedTitle: "Session 导入完成", onClear: clearImportJob, onComplete: load });
  const clearBatchJob = useCallback(() => setBatchJob(null), []);
  useImportJobPoller({ job: batchJob, completedTitle: "批量任务完成", onClear: clearBatchJob, onComplete: load });

  // 删除等操作后当前页可能越界，回退到最后一页
  useEffect(() => {
    const lastPage = Math.max(totalPages, 1);
    if (!loading && page > lastPage) updateParam("page", String(lastPage));
  }, [loading, page, totalPages, updateParam]);

  const openCreate = () => { setEditing(null); setFormOpen(true); };
  const openEdit = useCallback(async (item: DreaminaView) => {
    try {
      setEditing(await fetchDreaminaAccountForEdit(item.id));
      setFormOpen(true);
    } catch (error) {
      notify("加载编辑信息失败", errorMessage(error), "danger");
    }
  }, [notify]);

  const remove = async () => {
    if (!deleting) return;
    try {
      await deleteDreaminaAccount(deleting.id);
      notify("即梦账号已删除");
      setDeleting(null);
      await load();
    } catch (error) {
      notify("删除失败", errorMessage(error), "danger");
    }
  };

  const action = useCallback(async (item: DreaminaView, name: "checks" | "refreshes") => {
    try {
      await runDreaminaAction(item.id, name);
      notify(name === "checks" ? "检查完成" : "刷新完成");
      await load();
    } catch (error) {
      notify("操作失败", errorMessage(error), "danger");
    }
  }, [load, notify]);

  const batch = async (actionName: string) => {
    if (!selected.size) return;
    try {
      const data = await createDreaminaBatchJob(actionName, [...selected]);
      notify("批量任务已创建", data.job.id, "info");
      setSelected(new Set());
      setBatchJob({ id: data.job.id });
    } catch (error) {
      notify("创建任务失败", errorMessage(error), "danger");
    }
  };

  const exportData = async () => {
    setExporting(true);
    try {
      const data = await exportDreaminaSessions();
      saveBlob(data.filename, data.blob);
      notify("Session 导出成功");
    } catch (error) {
      notify("导出失败", errorMessage(error), "danger");
    } finally {
      setExporting(false);
    }
  };

  const columns = useMemo<Array<Column<DreaminaView>>>(() => [
    { key: "account", header: "账号", render: (item) => (
      <div>
        <Link className="font-medium hover:text-app-primary" to={`/dreamina/${item.id}`}>{item.email}</Link>
        <p className="mt-1 font-mono text-xs text-app-subtle">{item.session_id_masked || "无 Session"}</p>
      </div>
    ) },
    { key: "status", header: "状态", className: "whitespace-nowrap", render: (item) => (
      <div className="flex gap-1">
        <Badge tone={accountStatusTone(item.status)}>{accountStatusLabel(item.status)}</Badge>
        <Badge tone={checkStateTone(item.check_state)}>{checkStateLabel(item.check_state)}</Badge>
      </div>
    ) },
    { key: "credit", header: "积分", className: "whitespace-nowrap text-center", render: (item) => <span className="font-medium tabular-nums">{item.credit_balance?.trim() || "—"}</span> },
    { key: "sessionTime", header: "时间", className: "whitespace-nowrap", render: (item) => (
      <div className="grid gap-0.5 text-[11px] leading-4 text-app-subtle">
        <span>刷新：{formatDateTime(item.last_refreshed_at)}</span>
        <span>过期：{formatDateTime(item.session_expires_at)}</span>
      </div>
    ) },
    { key: "description", header: "描述", className: "min-w-[100px]", render: (item) => <span className="text-sm text-app-subtle">{item.note || ""}</span> },
    { key: "actions", header: "操作", className: "w-24 text-center", render: (item) => (
      <div className="flex items-center justify-center gap-1">
        <TooltipText label="历史作品">
          <IconButton aria-label="历史作品" title="历史作品" disabled={!item.has_session_id} onClick={() => setAssetsAccount(item)}><Images aria-hidden="true" /></IconButton>
        </TooltipText>
        <ActionMenu label="操作" items={[
          { label: "检查", icon: <CheckCircle aria-hidden="true" className="size-4" />, onSelect: () => action(item, "checks"), disabled: !item.has_session_id },
          { label: "刷新", icon: <RefreshCw aria-hidden="true" className="size-4" />, onSelect: () => action(item, "refreshes") },
          { label: "编辑", icon: <Pencil aria-hidden="true" className="size-4" />, onSelect: () => openEdit(item) },
          { label: "删除", icon: <Trash2 aria-hidden="true" className="size-4" />, onSelect: () => setDeleting(item), danger: true },
        ]} />
      </div>
    ) },
  ], [action, openEdit]);

  return (
    <>
      <PageHeader title="即梦账号" description={`管理 Session、积分与历史作品 · 共 ${total} 个账号`} actions={<>
        <Button onClick={() => setImportOpen(true)}>批量导入</Button>
        <Button disabled={exporting} onClick={() => void exportData()}>{exporting ? "导出中…" : "导出启用 Session"}</Button>
        <Button variant="primary" onClick={openCreate}>新增账号</Button>
      </>} />
      <Card>
        <div className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-app-border p-3">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <Input aria-label="搜索即梦账号" name="dreamina-search" autoComplete="off" spellCheck={false} className="max-w-sm" placeholder="搜索邮箱或备注…" value={search} onChange={(event) => updateParam("search", event.target.value)} />
            <Select ariaLabel="即梦账号状态筛选" value={status} onValueChange={(value) => updateParam("status", value)} options={statusFilterOptions} />
            <Select ariaLabel="即梦账号检查结果筛选" value={checkState} onValueChange={(value) => updateParam("check_state", value)} options={checkStateFilterOptions} />
            <IconButton aria-label="刷新列表" title="刷新列表" disabled={loading} onClick={() => void load()}>
              <RefreshCw aria-hidden="true" className={loading ? "animate-spin" : undefined} />
            </IconButton>
          </div>
          <BatchActionBar selectedCount={selected.size} entityLabel="即梦账号" onBatchAction={batch} />
        </div>
        {loading ? <LoadingPanel /> : <DataTable columns={columns} rows={items} selected={selected} onSelectionChange={setSelected} emptyText="还没有即梦账号" />}
        <Pagination page={page} totalPages={totalPages} pageSize={pageSize} onPageSizeChange={(value) => updateParam("page_size", String(value))} onPageChange={(value) => updateParam("page", String(value))} />
      </Card>
      <DreaminaAssetsDialog open={Boolean(assetsAccount)} onOpenChange={(open) => !open && setAssetsAccount(null)} accountId={assetsAccount?.id || ""} email={assetsAccount?.email || ""} hasSessionId={Boolean(assetsAccount?.has_session_id)} />
      <DreaminaFormDialog open={formOpen} editing={editing} onOpenChange={setFormOpen} onSaved={load} />
      {importOpen ? <DreaminaImportDialog onClose={() => setImportOpen(false)} onImported={(id, skipped) => { if (id) setImportJob({ id, skipped }); else void load(); }} /> : null}
      <ConfirmDialog open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)} title="删除即梦账号" description={`确定删除 ${deleting?.email || "该账号"}？凭据将立即删除。`} confirmLabel="删除" danger onConfirm={() => void remove()} />
    </>
  );
}
