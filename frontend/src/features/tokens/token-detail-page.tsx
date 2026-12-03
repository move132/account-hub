import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import HardDrive from "lucide-react/dist/esm/icons/hard-drive.mjs";
import { AttemptHistoryCard, DetailInfoItem } from "@/components/shared";
import { Badge, Button, Card, CardHeader, Dialog, LoadingPanel, PageHeader } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { accountStatusLabel, accountStatusTone, checkStateLabel, checkStateTone } from "@/lib/status";
import { useToast } from "@/providers/toast-provider";
import { fetchToken, fetchTokenAttempts, runTokenAction } from "./api";
import type { TokenAttempt, TokenView } from "./types";

const TokenContentDialog = lazy(() => import("./components/token-content-dialog"));

export function TokenDetailPage() {
  const { id = "" } = useParams();
  const [item, setItem] = useState<TokenView | null>(null);
  const [attempts, setAttempts] = useState<TokenAttempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [contentOpen, setContentOpen] = useState(false);
  const { notify } = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [token, attemptItems] = await Promise.all([fetchToken(id), fetchTokenAttempts(id)]);
      setItem(token);
      setAttempts(attemptItems);
    } catch (error) {
      notify("加载失败", errorMessage(error), "danger");
    } finally {
      setLoading(false);
    }
  }, [id, notify]);

  useEffect(() => { void load(); }, [load]);

  const run = async (action: "checks" | "refreshes") => {
    try {
      await runTokenAction(id, action);
      notify("操作完成");
      await load();
    } catch (error) {
      notify("操作失败", errorMessage(error), "danger");
    }
  };

  if (loading) return <LoadingPanel />;
  if (!item) return <Card className="p-8">Token 不存在</Card>;

  const displayLabel = item.email || item.name || "未命名账号";

  return (
    <>
      {contentOpen ? (
        <Suspense fallback={<Dialog open onOpenChange={(open) => { if (!open) setContentOpen(false); }} title="存储与聊天" description={displayLabel} contentClassName="w-[min(96vw,1200px)]"><LoadingPanel label="加载账号内容" /></Dialog>}>
          <TokenContentDialog key={id} tokenId={id} label={displayLabel} onClose={() => setContentOpen(false)} />
        </Suspense>
      ) : null}
      <PageHeader title={item.email || item.name || "Token 详情"} description={item.id} backTo="/tokens" actions={<>
        <Button onClick={() => void run("checks")}>检查</Button>
        <Button variant="primary" disabled={!item.has_session_token} onClick={() => void run("refreshes")}>刷新</Button>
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
        </dl>
      </Card>
      <AttemptHistoryCard attempts={attempts} />
    </>
  );
}
