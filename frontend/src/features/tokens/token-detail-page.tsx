import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import HardDrive from "lucide-react/dist/esm/icons/hard-drive.mjs";
import { AttemptHistoryCard, DetailInfoItem, formatAccountError } from "@/components/shared";
import { Badge, Button, Card, CardHeader, ConfirmDialog, Dialog, LoadingPanel, PageHeader } from "@/components/ui";
import { useAttemptHistory } from "@/hooks/use-attempt-history";
import { errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { accountStatusLabel, accountStatusTone, checkStateLabel, checkStateTone } from "@/lib/status";
import { useToast } from "@/providers/toast-provider";
import { deleteToken, fetchToken, fetchTokenAttempts, fetchTokenForEdit, runTokenAction } from "./api";
import { TokenFormDialog } from "./components/token-form-dialog";
import type { TokenEditView, TokenView } from "./types";

const TokenContentDialog = lazy(() => import("./components/token-content-dialog"));

export function TokenDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [item, setItem] = useState<TokenView | null>(null);
  const [loading, setLoading] = useState(true);
  const [contentOpen, setContentOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TokenEditView | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const { notify } = useToast();
  const history = useAttemptHistory(id, fetchTokenAttempts);

  const loadAccount = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      setItem(await fetchToken(id));
    } catch (error) {
      notify("加载失败", errorMessage(error), "danger");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [id, notify]);

  useEffect(() => { void loadAccount(); }, [loadAccount]);

  const run = async (action: "checks" | "refreshes") => {
    try {
      await runTokenAction(id, action);
      notify("操作完成");
    } catch (error) {
      notify("操作失败", errorMessage(error), "danger");
    } finally {
      history.reloadFirstPage();
      await loadAccount(true);
    }
  };

  const openEdit = async () => {
    try {
      setEditing(await fetchTokenForEdit(id));
      setFormOpen(true);
    } catch (error) {
      notify("加载编辑信息失败", errorMessage(error), "danger");
    }
  };

  const remove = async () => {
    try {
      await deleteToken(id);
      notify("GPT账号已删除");
      setDeleteOpen(false);
      navigate("/tokens");
    } catch (error) {
      notify("删除失败", errorMessage(error), "danger");
    }
  };

  if (loading) return <LoadingPanel />;
  if (!item) return <Card className="p-8">GPT账号不存在</Card>;

  const displayLabel = item.email || item.name || "未命名账号";
  const lastError = formatAccountError(item.last_error_message, item.last_error_code);

  return (
    <>
      {contentOpen ? (
        <Suspense fallback={<Dialog open onOpenChange={(open) => { if (!open) setContentOpen(false); }} title="存储与聊天" description={displayLabel} contentClassName="w-[min(96vw,1200px)]"><LoadingPanel label="加载账号内容" /></Dialog>}>
          <TokenContentDialog key={id} tokenId={id} label={displayLabel} onClose={() => setContentOpen(false)} />
        </Suspense>
      ) : null}
      <PageHeader title={item.email || item.name || "GPT账号详情"} description={item.id} backTo="/tokens" actions={<>
        <Button onClick={() => void run("checks")}>检查</Button>
        <Button variant="glow-success" disabled={!item.has_session_token} onClick={() => void run("refreshes")}>刷新</Button>
        <Button onClick={() => void openEdit()}>编辑</Button>
        <Button variant="glow-danger" onClick={() => setDeleteOpen(true)}>删除</Button>
      </>} />
      <Card>
        <CardHeader title="账号状态" action={<Button size="sm" onClick={() => setContentOpen(true)}><HardDrive aria-hidden="true" className="size-3.5" />存储与聊天</Button>} />
        <dl className="grid gap-x-5 gap-y-4 p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <DetailInfoItem label="Access Token" value={item.access_token_masked} mono />
          <DetailInfoItem label="Session Token" value={item.session_token_masked || "—"} mono />
          <DetailInfoItem label="状态" value={<Badge tone={accountStatusTone(item.status)}>{accountStatusLabel(item.status)}</Badge>} />
          <DetailInfoItem label="检查结果" value={<Badge tone={checkStateTone(item.check_state)}>{checkStateLabel(item.check_state)}</Badge>} />
          <DetailInfoItem label="Access Token 过期" value={formatDateTime(item.access_expires_at)} />
          <DetailInfoItem label="最后检查" value={formatDateTime(item.last_checked_at)} />
          <DetailInfoItem label="最后刷新" value={formatDateTime(item.last_refreshed_at)} />
          <DetailInfoItem label="下次刷新" value={formatDateTime(item.next_refresh_at)} />
          <DetailInfoItem label="标注" value={item.note || "—"} />
          {lastError ? (
            <DetailInfoItem
              className="col-span-full"
              label="最近错误"
              value={<span className="break-words text-app-danger">{lastError}</span>}
            />
          ) : null}
        </dl>
      </Card>
      <AttemptHistoryCard history={history} />
      <TokenFormDialog open={formOpen} editing={editing} onOpenChange={setFormOpen} onSaved={() => { history.reloadFirstPage(); void loadAccount(true); }} />
      <ConfirmDialog open={deleteOpen} onOpenChange={setDeleteOpen} title="删除 GPT账号" description={`确定删除 ${displayLabel}？凭据将立即删除。`} confirmLabel="删除" danger onConfirm={() => void remove()} />
    </>
  );
}
