import { useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AttemptHistoryCard, DetailInfoItem, formatAccountError, type AttemptRecord } from "@/components/shared";
import { Badge, Button, Card, CardHeader, ConfirmDialog, LoadingPanel, PageHeader } from "@/components/ui";
import { useAccountDetail } from "@/hooks/use-account-detail";
import { createRequestId, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { accountStatusLabel, accountStatusTone, checkStateLabel, checkStateTone } from "@/lib/status";
import { useToast } from "@/providers/toast-provider";
import {
  claimDreaminaCredit,
  deleteDreaminaAccount,
  fetchDreaminaAccount,
  fetchDreaminaAccountForEdit,
  fetchDreaminaAttempts,
  fetchDreaminaCredit,
  runDreaminaAction,
} from "./api";
import { claimErrorFeedback, claimFeedback, claimOperationFromError, readClaimOperation, type ClaimOperation } from "./claim-feedback";
import { DreaminaAssetsDialog } from "./components/dreamina-assets-dialog";
import { DreaminaFormDialog } from "./components/dreamina-form-dialog";

const resolveAttemptBadge = (attempt: AttemptRecord) =>
  attempt.error_code === "CLAIM_OUTCOME_UNCONFIRMED" ? { tone: "warning" as const, label: "待确认" } : null;

export function DreaminaDetailPage() {
  const { id = "" } = useParams();
  return <DreaminaDetail key={id} id={id} />;
}

function DreaminaDetail({ id }: { id: string }) {
  const navigate = useNavigate();
  const { item, loading, history, editing, formOpen, setFormOpen, openEdit, reload, isActive } =
    useAccountDetail(id, fetchDreaminaAccount, fetchDreaminaAccountForEdit, fetchDreaminaAttempts);
  const [claimOpen, setClaimOpen] = useState(false);
  const [assetsOpen, setAssetsOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [claimKey, setClaimKey] = useState("");
  const [claiming, setClaiming] = useState(false);
  const [checkingCredit, setCheckingCredit] = useState(false);
  const claimingRef = useRef(false);
  const { notify } = useToast();

  const run = async (action: "checks" | "refreshes") => {
    try {
      await runDreaminaAction(id, action);
      if (isActive()) notify("操作完成");
    } catch (error) {
      if (isActive()) notify("操作失败", errorMessage(error), "danger");
    } finally {
      await reload();
    }
  };

  const remove = async () => {
    try {
      await deleteDreaminaAccount(id);
      if (!isActive()) return;
      notify("即梦账号已删除");
      setDeleteOpen(false);
      navigate("/dreamina");
    } catch (error) {
      if (isActive()) notify("删除失败", errorMessage(error), "danger");
    }
  };

  const queryCredit = async () => {
    if (checkingCredit) return;
    setCheckingCredit(true);
    try {
      const { balance } = await fetchDreaminaCredit(id);
      if (isActive()) notify("积分查询成功", `当前余额：${balance || "—"}`, "info");
    } catch (error) {
      if (isActive()) notify("积分查询失败", errorMessage(error), "danger");
    } finally {
      if (isActive()) {
        setCheckingCredit(false);
        void reload();
      }
    }
  };

  const claim = async () => {
    if (claimingRef.current) return;
    claimingRef.current = true;
    setClaiming(true);
    const key = claimKey || createRequestId();
    setClaimKey(key);
    let operation: ClaimOperation | undefined;
    try {
      const data = await claimDreaminaCredit(id, key);
      if (!isActive()) return;
      operation = readClaimOperation(data.operation);
      const feedback = claimFeedback(operation);
      notify(feedback.title, feedback.description, feedback.tone);
      if (feedback.status !== "unconfirmed") setClaimKey("");
    } catch (error) {
      if (!isActive()) return;
      operation = claimOperationFromError(error);
      const feedback = claimErrorFeedback(error);
      notify(feedback.title, feedback.description, feedback.tone);
      if (feedback.status !== "unconfirmed") setClaimKey("");
    } finally {
      if (isActive()) {
        setClaimOpen(false);
        const balance = operation?.balance_refreshed ? operation.balance?.trim() : undefined;
        await reload(balance ? (account) => ({ ...account, credit_balance: balance }) : undefined);
        claimingRef.current = false;
        if (isActive()) setClaiming(false);
      }
    }
  };

  if (loading) return <LoadingPanel />;
  if (!item) return <Card className="p-8">即梦账号不存在</Card>;

  const lastError = formatAccountError(item.last_error_message, item.last_error_code);

  return (
    <>
      <PageHeader title={item.email} description={item.id} backTo="/dreamina" actions={<>
        <Button disabled={!item.has_session_id} onClick={() => void run("checks")}>检查</Button>
        <Button variant="glow-success" onClick={() => void run("refreshes")}>刷新 Session</Button>
        <Button onClick={() => void openEdit()}>编辑</Button>
        <Button variant="glow-danger" onClick={() => setDeleteOpen(true)}>删除</Button>
      </>} />
      <Card>
        <CardHeader title="账号状态" />
        <div className="grid gap-4 p-4">
          <dl className="grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
            <DetailInfoItem label="密码" value={item.password_masked} mono />
            <DetailInfoItem label="Session ID" value={item.session_id_masked || "—"} mono />
            <DetailInfoItem label="状态" value={<Badge tone={accountStatusTone(item.status)}>{accountStatusLabel(item.status)}</Badge>} />
            <DetailInfoItem label="检查结果" value={<Badge tone={checkStateTone(item.check_state)}>{checkStateLabel(item.check_state)}</Badge>} />
            <DetailInfoItem label="积分" value={item.credit_balance || "—"} />
            <DetailInfoItem label="Session 过期" value={formatDateTime(item.session_expires_at)} />
            <DetailInfoItem label="最后检查" value={formatDateTime(item.last_checked_at)} />
            <DetailInfoItem label="最后刷新" value={formatDateTime(item.last_refreshed_at)} />
            {lastError ? (
              <DetailInfoItem
                className="col-span-full"
                label="最近错误"
                value={<span className="break-words text-app-danger">{lastError}</span>}
              />
            ) : null}
          </dl>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!item.has_session_id || checkingCredit} onClick={() => void queryCredit()}>查询积分</Button>
            <Button size="sm" disabled={!item.has_session_id || claiming} onClick={() => { setClaimKey((current) => current || createRequestId()); setClaimOpen(true); }}>领取积分</Button>
            <Button size="sm" disabled={!item.has_session_id} onClick={() => setAssetsOpen(true)}>查看历史作品</Button>
          </div>
        </div>
      </Card>
      <DreaminaAssetsDialog open={assetsOpen} onOpenChange={setAssetsOpen} accountId={item.id} email={item.email} hasSessionId={item.has_session_id} />
      <DreaminaFormDialog open={formOpen} editing={editing} onOpenChange={setFormOpen} onSaved={reload} />
      <AttemptHistoryCard history={history} resolveBadge={resolveAttemptBadge} />
      <ConfirmDialog open={claimOpen} onOpenChange={(open) => { if (!claimingRef.current) setClaimOpen(open); }} title="领取即梦积分" description="该操作会调用即梦领取接口并产生真实副作用，确认继续吗？" confirmLabel={claiming ? "领取中…" : "确认领取"} pending={claiming} onConfirm={() => void claim()} />
      <ConfirmDialog open={deleteOpen} onOpenChange={setDeleteOpen} title="删除即梦账号" description={`确定删除 ${item.email}？凭据将立即删除。`} confirmLabel="删除" danger onConfirm={() => void remove()} />
    </>
  );
}
