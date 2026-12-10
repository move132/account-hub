import { flattenHistoryMedia, mergeHistoryItems, normalizeHistoryItems, type HistoryItem } from "./media";

export interface AssetHistoryState {
  items: HistoryItem[];
  nextOffset: number | null;
  loading: boolean;
  loaded: boolean;
}

export const initialAssetHistory: AssetHistoryState = { items: [], nextOffset: 0, loading: false, loaded: false };
const previewPageLimit = 20;

export function createAssetPager(
  fetchPage: (offset: number, signal: AbortSignal) => Promise<Record<string, unknown>>,
  publish: (history: AssetHistoryState) => void,
  reportError: (error: unknown) => void,
) {
  const controller = new AbortController();
  let state = initialAssetHistory;
  let pending: Promise<boolean> | undefined;

  async function readPage(offset: number) {
    publish({ ...state, loading: true });
    try {
      const page = await fetchPage(offset, controller.signal);
      if (controller.signal.aborted) return false;
      const count = Array.isArray(page.asset_list) ? page.asset_list.length : 0;
      const next = typeof page.next_offset === "number" ? page.next_offset : offset + count;
      state = {
        items: mergeHistoryItems(state.items, normalizeHistoryItems(page, offset)),
        nextOffset: page.has_more && Number.isSafeInteger(next) && next > offset ? next : null,
        loading: false,
        loaded: true,
      };
      return true;
    } catch (error) {
      if (!controller.signal.aborted) reportError(error);
      return false;
    } finally {
      if (!controller.signal.aborted) publish(state);
    }
  }

  function loadNext(): Promise<boolean> {
    if (controller.signal.aborted || state.nextOffset === null) return Promise.resolve(false);
    pending ??= readPage(state.nextOffset).finally(() => { pending = undefined; });
    return pending;
  }

  async function nextImage(afterId: string, includeUploads: boolean, signal: AbortSignal) {
    if (signal.aborted || controller.signal.aborted) return;
    const images = flattenHistoryMedia(state.items, { includeUploads }).filter((item) => item.type === "image");
    const index = images.findIndex((image) => image.id === afterId);
    if (index < 0) return;
    if (images[index + 1]) return images[index + 1];
    let seen = state.items.length;
    for (let page = 0; page < previewPageLimit && !signal.aborted; page += 1) {
      if (!await loadNext() || signal.aborted || controller.signal.aborted) return;
      const added = flattenHistoryMedia(state.items.slice(seen), { includeUploads });
      const image = added.find((item) => item.type === "image");
      if (image) return image;
      seen = state.items.length;
    }
  }

  return { loadNext, nextImage, abort: () => controller.abort() };
}
