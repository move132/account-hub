import { useEffect, useMemo, useState } from "react";
import RefreshCw from "lucide-react/dist/esm/icons/refresh-cw.mjs";
import { Badge, Button, Card, EmptyState, LoadingPanel, Markdown, cn } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { fetchTokenConversation, fetchTokenConversations } from "../api";
import { mergeContentItems } from "../content-utils";
import type { ConversationDetail, ConversationSummary } from "../types";
import { TokenContentImage, TokenContentImagePreview } from "./token-content-image";

const roleLabels: Record<string, string> = { user: "用户", assistant: "助手", system: "系统", tool: "工具", unknown: "其他" };

export function TokenConversationsPanel({ tokenId, onPreviewChange }: { tokenId: string; onPreviewChange?: (open: boolean) => void }) {
  const [items, setItems] = useState<ConversationSummary[]>([]);
  const [offset, setOffset] = useState(0);
  const [nextOffset, setNextOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  const [selected, setSelected] = useState<ConversationSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => () => onPreviewChange?.(false), [onPreviewChange]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    if (offset === 0) { setItems([]); setSelected(null); }
    void fetchTokenConversations(tokenId, offset, 30, controller.signal)
      .then((page) => {
        if (controller.signal.aborted) return;
        setItems((current) => mergeContentItems(offset === 0 ? [] : current, page.items));
        setSelected((current) => current ?? page.items[0] ?? null);
        setTotal(page.total);
        setNextOffset(page.next_offset);
        setHasMore(page.has_more && page.next_offset > offset);
      })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(errorMessage(failure)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [tokenId, offset, reload]);

  const refresh = () => { setOffset(0); setReload((value) => value + 1); };

  return (
    <section aria-label="账号聊天记录" className="grid min-w-0 grid-cols-1 gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-app-subtle">{total !== null ? `共 ${total} 条会话` : `已加载 ${items.length} 条会话`}</p>
        <Button size="sm" disabled={loading} onClick={refresh}><RefreshCw aria-hidden="true" className="size-3.5" />刷新记录</Button>
      </div>
      <div className="grid min-w-0 grid-cols-1 items-start gap-3 md:grid-cols-[280px_minmax(0,1fr)]">
        <Card className="min-w-0 overflow-hidden">
          <h3 className="border-b border-app-border p-3 text-xs font-medium text-app-subtle">历史会话</h3>
          <div className="max-h-[48vh] overflow-y-auto md:max-h-[56vh]">
            {loading && items.length === 0 ? <LoadingPanel label="加载聊天记录" minHeight="min-h-40" /> : items.length === 0 ? (
              <EmptyState title={error ? "聊天记录加载失败" : "暂无聊天记录"} />
            ) : items.map((item) => (
              <Button key={item.id} variant="ghost" aria-label={`查看会话 ${item.title || "未命名会话"}`} aria-pressed={selected?.id === item.id}
                className={cn("!h-auto w-full flex-col !items-start rounded-none border-b border-app-border px-3 py-3 text-left", selected?.id === item.id && "bg-app-primary/10 text-app-primary")}
                onClick={() => setSelected(item)}>
                <span className="w-full truncate font-medium" title={item.title}>{item.title || "未命名会话"}</span>
                <span className="mt-1 text-xs font-normal text-app-subtle">{formatDateTime(item.update_time || item.create_time)}</span>
              </Button>
            ))}
          </div>
          {error ? <div role="alert" className="grid gap-2 p-3 text-xs text-app-danger"><p className="break-words">{error}</p><Button size="sm" onClick={refresh}>重新加载</Button></div> : null}
          {hasMore ? <div className="flex justify-center border-t border-app-border p-3"><Button size="sm" disabled={loading} onClick={() => setOffset(nextOffset)}>{loading ? "加载中…" : "加载更多会话"}</Button></div> : null}
        </Card>
        {selected ? <ConversationMessages key={`${selected.id}-${reload}`} tokenId={tokenId} summary={selected} onPreviewChange={onPreviewChange} /> : <Card className="grid min-h-72 place-items-center"><EmptyState title="选择一条会话查看内容" /></Card>}
      </div>
    </section>
  );
}

function ConversationMessages({ tokenId, summary, onPreviewChange }: { tokenId: string; summary: ConversationSummary; onPreviewChange?: (open: boolean) => void }) {
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [previewFileId, setPreviewFileId] = useState<string | null>(null);

  useEffect(() => { onPreviewChange?.(Boolean(previewFileId)); }, [onPreviewChange, previewFileId]);
  useEffect(() => () => onPreviewChange?.(false), [onPreviewChange]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setDetail(null);
    setPreviewFileId(null);
    void fetchTokenConversation(tokenId, summary.id, controller.signal)
      .then((conversation) => { if (!controller.signal.aborted) setDetail(conversation); })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(errorMessage(failure)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [tokenId, summary.id, retry]);

  const previewAssets = useMemo(() => {
    const seen = new Set<string>();
    return detail?.messages.flatMap((message) => message.assets).filter((asset) => {
      if (!asset.file_id || seen.has(asset.file_id)) return false;
      seen.add(asset.file_id);
      return true;
    }) ?? [];
  }, [detail]);

  const previewIndex = previewFileId ? previewAssets.findIndex((asset) => asset.file_id === previewFileId) : -1;
  const previewAsset = previewIndex >= 0 ? previewAssets[previewIndex] : null;
  const openPreview = (fileId: string) => { setPreviewFileId(fileId); onPreviewChange?.(true); };
  const closePreview = () => { setPreviewFileId(null); onPreviewChange?.(false); };

  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="border-b border-app-border p-3"><h3 className="break-words text-sm font-medium">{detail?.title || summary.title || "未命名会话"}</h3><p className="mt-1 text-xs text-app-subtle">{formatDateTime(detail?.update_time || summary.update_time || summary.create_time)}</p></div>
      <div aria-label="聊天内容" className="max-h-[56vh] min-h-72 space-y-4 overflow-y-auto p-4">
        {loading ? <LoadingPanel label="加载聊天内容" /> : error ? (
          <div role="alert" className="grid gap-3 text-sm text-app-danger"><p className="break-words">{error}</p><Button onClick={() => setRetry((value) => value + 1)}>重试聊天内容</Button></div>
        ) : detail?.messages.length ? detail.messages.map((message) => (
          <article key={message.id} className={cn("flex", message.role === "user" ? "justify-end" : "justify-start")}>
            <div className={cn("max-w-[95%] rounded-lg border border-app-border p-3 sm:max-w-[90%]", message.role === "user" ? "bg-app-primary/10" : "bg-app-muted")}>
              <div className="mb-2 flex flex-wrap items-center gap-2"><Badge>{roleLabels[message.role] || message.author || message.role}</Badge><span className="text-xs text-app-subtle">{formatDateTime(message.create_time)}</span></div>
              {message.content && !(message.content === "[图片]" && message.assets.length > 0) ? <Markdown>{message.content}</Markdown> : null}
              {message.assets.length > 0 ? <div className="mt-3 flex flex-wrap gap-2">{message.assets.map((asset) => <TokenContentImage key={asset.file_id} tokenId={tokenId} fileId={asset.file_id} onPreview={() => openPreview(asset.file_id)} />)}</div> : null}
            </div>
          </article>
        )) : <EmptyState title="暂无可展示的聊天内容" />}
      </div>
      {previewAsset && previewIndex >= 0 ? (
        <div className="border-t border-app-border p-4">
          <TokenContentImagePreview key={previewAsset.file_id} tokenId={tokenId} fileId={previewAsset.file_id} label="聊天图片" index={previewIndex} total={previewAssets.length}
            onPrevious={previewIndex > 0 ? () => openPreview(previewAssets[previewIndex - 1].file_id) : undefined}
            onNext={previewIndex < previewAssets.length - 1 ? () => openPreview(previewAssets[previewIndex + 1].file_id) : undefined}
            onClose={closePreview} />
        </div>
      ) : null}
    </Card>
  );
}
