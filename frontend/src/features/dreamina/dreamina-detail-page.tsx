import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { AttemptHistoryCard, DetailInfoItem, type AttemptRecord } from "@/components/shared";
import { Badge, Button, Card, CardHeader, ConfirmDialog, LoadingPanel, PageHeader } from "@/components/ui";
import { useAttemptHistory } from "@/hooks/use-attempt-history";
import { createRequestId, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { accountStatusLabel, accountStatusTone, checkStateLabel, checkStateTone } from "@/lib/status";
import { useToast } from "@/providers/toast-provider";
import { claimDreaminaCredit, fetchDreaminaAccount, fetchDreaminaAttempts, fetchDreaminaCredit, runDreaminaAction } from "./api";
import { claimErrorFeedback, claimFeedback, claimOperationFromError, readClaimOperation, type ClaimOperation } from "./claim-feedback";
import { DreaminaAssetsDialog } from "./components/dreamina-assets-dialog";
import type { DreaminaView } from "./types";

const resolveAttemptBadge = (attempt: AttemptRecord) =>
  attempt.error_code === "CLAIM_OUTCOME_UNCONFIRMED" ? { tone: "warning" as const, label: "待确认" } : null;

export function DreaminaDetailPage() {
  const { id = "" } = useParams();
  const [item, setItem] = useState<DreaminaView | null>(null);
  const [loading, setLoading] = useState(true);
  const [claimOpen, setClaimOpen] = useState(false);
  const [assetsOpen, setAssetsOpen] = useState(false);
  const [claimKey, setClaimKey] = useState("");
  const [claiming, setClaiming] = useState(false);
  const claimingRef = useRef(false);
  const { notify } = useToast();
  const history = useAttemptHistory(id, fetchDreaminaAttempts);

  const loadAccount = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      setItem(await fetchDreaminaAccount(id));
    } catch (error) {
      notify("加载失败", errorMessage(error), "danger");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [id, notify]);

  useEffect(() => { void loadAccount(); }, [loadAccount]);
  useEffect(() => { setClaimKey(""); setClaimOpen(false); }, [id]);

  const run = async (action: "checks" | "refreshes") => {
    try {
      await runDreaminaAction(id, action);
      notify("操作完成");
    } catch (error) {
      notify("操作失败", errorMessage(error), "danger");
    } finally {
      history.reloadFirstPage();
      await loadAccount(true);
    }
  };

  const queryCredit = async () => {
    try {
      const data = await fetchDreaminaCredit(id);
      notify("积分查询成功", `当前余额：${data.balance || "—"}`, "info");
    } catch (error) {
      notify("积分查询失败", errorMessage(error), "danger");
    } finally {
      history.reloadFirstPage();
      await loadAccount(true);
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
      operation = readClaimOperation(data.operation);
      const feedback = claimFeedback(operation);
      notify(feedback.title, feedback.description, feedback.tone);
      if (feedback.status !== "unconfirmed") setClaimKey("");
    } catch (error) {
      operation = claimOperationFromError(error);
      const feedback = claimErrorFeedback(error);
      notify(feedback.title, feedback.description, feedback.tone);
      if (feedback.status !== "unconfirmed") setClaimKey("");
    } finally {
      setClaimOpen(false);
      history.reloadFirstPage();
      await loadAccount(true);
      if (operation?.balance_refreshed && operation.balance?.trim()) {
        const balance = operation.balance;
        setItem((current) => (current?.id === id ? { ...current, credit_balance: balance } : current));
      }
      claimingRef.current = false;
      setClaiming(false);
    }
  };

  if (loading) return <LoadingPanel />;
  if (!item) return <Card className="p-8">即梦账号不存在</Card>;

  return (
    <>
      <PageHeader title={item.email} description={item.id} backTo="/dreamina" actions={<>
        <Button disabled={!item.has_session_id} onClick={() => void run("checks")}>检查</Button>
        <Button variant="primary" onClick={() => void run("refreshes")}>刷新 Session</Button>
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
          </dl>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!item.has_session_id} onClick={() => void queryCredit()}>查询积分</Button>
            <Button size="sm" disabled={!item.has_session_id || claiming} onClick={() => { setClaimKey((current) => current || createRequestId()); setClaimOpen(true); }}>领取积分</Button>
            <Button size="sm" disabled={!item.has_session_id} onClick={() => setAssetsOpen(true)}>查看历史作品</Button>
          </div>
        </div>
      </Card>
      <DreaminaAssetsDialog open={assetsOpen} onOpenChange={setAssetsOpen} accountId={item.id} email={item.email} hasSessionId={item.has_session_id} />
      <AttemptHistoryCard history={history} resolveBadge={resolveAttemptBadge} />
      <ConfirmDialog open={claimOpen} onOpenChange={(open) => { if (!claimingRef.current) setClaimOpen(open); }} title="领取即梦积分" description="该操作会调用即梦领取接口并产生真实副作用，确认继续吗？" confirmLabel={claiming ? "领取中…" : "确认领取"} pending={claiming} onConfirm={() => void claim()} />
    </>
  );
}
