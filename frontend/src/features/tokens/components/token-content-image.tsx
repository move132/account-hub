import { useEffect, useRef, useState } from "react";
import ImageIcon from "lucide-react/dist/esm/icons/image.mjs";
import { Button, ImagePreview, Spinner } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { fetchTokenImage } from "../api";

const MAX_IMAGE_CONCURRENCY = 3;
const MAX_IMAGE_CACHE = 24;
const imageCache = new Map<string, string>();
let activeLoads = 0;
const waitQueue: Array<() => void> = [];

function acquireImageSlot(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new DOMException("Aborted", "AbortError"));
  if (activeLoads < MAX_IMAGE_CONCURRENCY) {
    activeLoads += 1;
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      const idx = waitQueue.indexOf(grant);
      if (idx >= 0) waitQueue.splice(idx, 1);
      reject(new DOMException("Aborted", "AbortError"));
    };
    const grant = () => {
      signal.removeEventListener("abort", onAbort);
      if (signal.aborted) {
        releaseImageSlot();
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
    waitQueue.push(grant);
  });
}

function releaseImageSlot() {
  const next = waitQueue.shift();
  if (next) next();
  else activeLoads = Math.max(0, activeLoads - 1);
}

async function loadTokenImage(tokenId: string, fileId: string, signal: AbortSignal): Promise<string> {
  const key = `${tokenId}:${fileId}`;
  const cached = imageCache.get(key);
  if (cached) {
    imageCache.delete(key);
    imageCache.set(key, cached);
    return cached;
  }
  await acquireImageSlot(signal);
  try {
    const dataURL = await fetchTokenImage(tokenId, fileId, signal);
    imageCache.delete(key);
    imageCache.set(key, dataURL);
    if (imageCache.size > MAX_IMAGE_CACHE) {
      const oldest = imageCache.keys().next().value;
      if (oldest) imageCache.delete(oldest);
    }
    return dataURL;
  } finally {
    releaseImageSlot();
  }
}

export function TokenContentImage({
  tokenId,
  fileId,
  onPreview,
}: {
  tokenId: string;
  fileId: string;
  onPreview: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [url, setURL] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const element = container.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    setError("");
    setURL("");
    void loadTokenImage(tokenId, fileId, controller.signal)
      .then((dataURL) => {
        if (!controller.signal.aborted) setURL(dataURL);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(failure));
      });
    return () => controller.abort();
  }, [tokenId, fileId, visible, retry]);

  return (
    <div ref={container} className="grid size-40 shrink-0 place-items-center overflow-hidden rounded-lg border border-app-border bg-app-muted">
      {url ? (
        <Button variant="ghost" className="!h-full w-full !p-0" aria-label="放大聊天图片" onClick={onPreview}>
          <img
            src={url}
            alt="聊天图片"
            width={160}
            height={160}
            loading="lazy"
            className="size-full object-cover"
            onError={() => {
              setURL("");
              setError("图片无法显示，请重试");
            }}
          />
        </Button>
      ) : error ? (
        <div className="grid gap-2 p-3 text-center">
          <ImageIcon aria-hidden="true" className="mx-auto size-5 text-app-subtle" />
          <p className="line-clamp-3 text-xs text-app-subtle" title={error}>{error}</p>
          <Button size="sm" onClick={() => setRetry((value) => value + 1)}>重试图片</Button>
        </div>
      ) : (
        <Spinner label="加载图片" />
      )}
    </div>
  );
}

export function TokenContentImagePreview({
  tokenId,
  fileId,
  label,
  index = 0,
  total = 1,
  onPrevious,
  onNext,
  onClose,
}: {
  tokenId: string;
  fileId: string;
  label: string;
  index?: number;
  total?: number;
  onPrevious?: () => void;
  onNext?: () => void;
  onClose: () => void;
}) {
  const [url, setURL] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setURL("");
    setError("");
    void loadTokenImage(tokenId, fileId, controller.signal)
      .then((dataURL) => {
        if (!controller.signal.aborted) setURL(dataURL);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(failure));
      });
    return () => controller.abort();
  }, [tokenId, fileId]);

  return (
    <ImagePreview
      image={url ? { url, label } : null}
      index={index}
      total={total}
      loading={!url && !error}
      error={error}
      onPrevious={onPrevious}
      onNext={onNext}
      onClose={onClose}
    />
  );
}
