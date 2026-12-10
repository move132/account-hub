import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Copy from "lucide-react/dist/esm/icons/copy.mjs";
import Images from "lucide-react/dist/esm/icons/images.mjs";
import List from "lucide-react/dist/esm/icons/list.mjs";
import { Badge, Button, Dialog, EmptyState, ImagePreview, LoadingPanel, SegmentedControl, type SegmentedOption } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import { useToast } from "@/providers/toast-provider";
import { fetchDreaminaAssets } from "../api";
import { createAssetPager, initialAssetHistory } from "../asset-pager";
import { flattenHistoryMedia, type HistoryItem, type MediaItem } from "../media";

interface DreaminaAssetsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accountId: string;
  email: string;
  hasSessionId: boolean;
}
type HistoryViewMode = "detail" | "media";

const viewModeOptions: ReadonlyArray<SegmentedOption<HistoryViewMode>> = [
  { value: "detail", label: <><List aria-hidden="true" className="size-3.5" />完整信息</> },
  { value: "media", label: <><Images aria-hidden="true" className="size-3.5" />仅媒体</> },
];

export function DreaminaAssetsDialog(props: DreaminaAssetsDialogProps) {
  const [viewMode, setViewMode] = useState<HistoryViewMode>("detail");
  if (!props.open) return null;
  return <DreaminaAssets key={`${props.accountId}:${props.hasSessionId}`} {...props} viewMode={viewMode} setViewMode={setViewMode} />;
}

function DreaminaAssets({ open, onOpenChange, accountId, email, hasSessionId, viewMode, setViewMode }: DreaminaAssetsDialogProps & {
  viewMode: HistoryViewMode;
  setViewMode: (mode: HistoryViewMode) => void;
}) {
  const [{ items: history, nextOffset, loaded, loading }, setHistory] = useState(initialAssetHistory);
  const hasMoreAssets = loaded && nextOffset !== null;
  const [previewImageId, setPreviewImageId] = useState<string | null>(null);
  const pager = useRef<ReturnType<typeof createAssetPager> | null>(null);
  const navigation = useRef<AbortController | null>(null);
  const { notify } = useToast();
  const media = useMemo(() => flattenHistoryMedia(history), [history]);

  useLayoutEffect(() => {
    if (!accountId || !hasSessionId) return;
    const current = createAssetPager(
      (offset, signal) => fetchDreaminaAssets(accountId, offset, undefined, signal),
      setHistory,
      (error) => notify("历史作品加载失败", errorMessage(error), "danger"),
    );
    pager.current = current;
    void current.loadNext();
    return () => {
      current.abort();
      navigation.current?.abort();
      pager.current = null;
    };
  }, [accountId, hasSessionId, notify]);

  const previewImages = useMemo(() => flattenHistoryMedia(history, { includeUploads: viewMode === "detail" }).filter((item) => item.type === "image"), [history, viewMode]);
  const previewIndex = previewImageId ? previewImages.findIndex((item) => item.id === previewImageId) : -1;
  const previewImage = previewIndex >= 0 ? previewImages[previewIndex] : null;

  useEffect(() => {
    if (hasMoreAssets && previewIndex >= 0 && previewIndex >= previewImages.length - 5) {
      void pager.current?.loadNext();
    }
  }, [hasMoreAssets, previewIndex, previewImages.length]);

  const selectPreview = (id: string | null) => {
    navigation.current?.abort();
    setPreviewImageId(id);
  };

  const openPreview = (item: MediaItem) => { if (item.type === "image") selectPreview(item.id); };

  const advancePreview = async () => {
    if (!previewImageId || !pager.current) return;
    const loadedImage = previewImages[previewIndex + 1];
    if (loadedImage) {
      selectPreview(loadedImage.id);
      return;
    }
    navigation.current?.abort();
    const controller = new AbortController();
    navigation.current = controller;
    const next = await pager.current.nextImage(previewImageId, viewMode === "detail", controller.signal);
    if (next && !controller.signal.aborted) setPreviewImageId(next.id);
  };

  const copyPrompt = async (prompt: string) => {
    const current = pager.current;
    try {
      await copyText(prompt);
      if (current === pager.current) notify("提示词已复制");
    } catch {
      if (current === pager.current) notify("复制失败", "请检查浏览器剪贴板权限", "warning");
    }
  };

  return (
    <Dialog open={open} modal={!previewImage} onOpenChange={(nextOpen) => {
      if (!nextOpen && previewImage) return;
      onOpenChange(nextOpen);
    }} title="历史作品" description={email} contentClassName={previewImage ? "hidden" : "w-[min(96vw,1200px)]"}>
      {!hasSessionId ? <EmptyState title="无 Session ID" description="该账号无法加载历史作品" /> : (
        <>
          {previewImage ? (
            <ImagePreview image={{ url: previewImage.url, label: previewImage.source === "uploaded" ? "即梦上传图片" : "即梦历史作品" }}
              index={previewIndex} total={previewImages.length} canPrevious={previewIndex > 0} canNext={previewIndex < previewImages.length - 1 || hasMoreAssets}
              nextLoading={loading && previewIndex === previewImages.length - 1} onPrevious={previewImages.length > 1 ? () => { if (previewIndex > 0) selectPreview(previewImages[previewIndex - 1].id); } : undefined}
              onNext={previewImages.length > 0 ? advancePreview : undefined} onClose={() => selectPreview(null)} />
          ) : (
            <>
              {history.length > 0 && <div className="mb-3 flex justify-end"><SegmentedControl ariaLabel="历史记录显示方式" value={viewMode} onChange={setViewMode} options={viewModeOptions} /></div>}
              {loading && !loaded ? <LoadingPanel label="加载历史作品" /> : history.length === 0 ? <EmptyState title={loaded ? "暂无历史作品" : "尚未加载历史作品"} /> : viewMode === "media" ? <MediaOnlyGrid media={media} onPreview={openPreview} /> : <HistoryDetailGrid items={history} onPreview={openPreview} onCopyPrompt={copyPrompt} />}
            </>
          )}
          {hasMoreAssets && <div className="mt-4 flex justify-center border-t border-app-border pt-4"><Button disabled={loading} onClick={() => void pager.current?.loadNext()}>{loading ? "加载中..." : "加载更多"}</Button></div>}
        </>
      )}
    </Dialog>
  );
}

function MediaOnlyGrid({ media, onPreview }: { media: MediaItem[]; onPreview: (media: MediaItem) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {media.map((asset) => (
        <article key={asset.id} className="overflow-hidden rounded-lg border border-app-border bg-app-muted">
          <MediaElement media={asset} onPreview={onPreview} />
          <div className="flex items-center justify-between gap-2 p-2">
            <Badge>{asset.type === "image" ? "图片" : "视频"}</Badge>
            <Button size="sm" asChild><a href={asset.url} target="_blank" rel="noreferrer">打开原文件</a></Button>
          </div>
        </article>
      ))}
    </div>
  );
}

function HistoryDetailGrid({ items, onPreview, onCopyPrompt }: { items: HistoryItem[]; onPreview: (media: MediaItem) => void; onCopyPrompt: (prompt: string) => void | Promise<void> }) {
  return (
    <div className="grid items-start gap-3 lg:grid-cols-2">
      {items.map((item) => (
        <article key={`${item.type}-${item.id}`} className="grid gap-3 rounded-lg border border-app-border bg-app-muted p-3">
          {(item.modelName || item.resourceCount > 0) && (
            <div className="flex flex-wrap items-center gap-2">
              {item.modelName && <Badge>{item.modelName}</Badge>}
              {item.resourceCount > 0 && <Badge tone="success">上传 {item.resourceCount} 张图片</Badge>}
              {item.uploadedImages.map((media) => <MediaElement key={media.id} media={media} onPreview={onPreview} />)}
            </div>
          )}
          <div className="flex items-start gap-2">
            <p title={item.prompt || undefined} className={`line-clamp-2 min-w-0 flex-1 whitespace-pre-wrap break-words text-sm leading-5 ${item.prompt ? "" : "text-app-subtle"}`}>{item.prompt || "无提示词"}</p>
            {item.prompt && <Button type="button" size="sm" variant="ghost" aria-label="复制提示词" title="复制提示词" className="shrink-0 px-0" onClick={() => void onCopyPrompt(item.prompt)}><Copy aria-hidden="true" className="size-3" /></Button>}
          </div>
          <div className={item.type === "image" ? "grid grid-cols-2 gap-2 sm:grid-cols-4" : "grid gap-2"}>
            {item.media.map((media) => <MediaElement key={media.id} media={media} onPreview={onPreview} />)}
          </div>
        </article>
      ))}
    </div>
  );
}

function MediaElement({ media, onPreview }: { media: MediaItem; onPreview: (media: MediaItem) => void }) {
  if (media.type === "video") return <video aria-label="即梦历史视频" src={media.url} controls preload="metadata" className="aspect-video w-full rounded-md bg-black object-contain" />;
  const uploaded = media.source === "uploaded";
  const label = uploaded ? "即梦上传图片" : "即梦历史作品";
  const previewLabel = uploaded ? "放大查看上传图片" : "放大查看图片";
  return (
    <div role="button" tabIndex={0} aria-label={previewLabel} title={previewLabel}
      className={`group relative cursor-pointer overflow-hidden rounded-md border-0 !p-0 opacity-80 hover:opacity-100 ${uploaded ? "size-[25px] shrink-0 bg-app-surface" : "!h-auto aspect-video w-full"}`}
      onClick={() => onPreview(media)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onPreview(media); } }}>
      <img src={media.url} alt={label} width={uploaded ? 25 : 640} height={uploaded ? 25 : 360} loading="lazy" className={`size-full transition-transform duration-200 group-hover:scale-[1.03] ${uploaded ? "object-contain" : "object-cover"}`} />
    </div>
  );
}
