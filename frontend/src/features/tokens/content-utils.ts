import type { LibraryFile, StorageUsage } from "./types";

export function mergeContentItems<T extends { id: string }>(current: T[], incoming: T[]): T[] {
  const items = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) {
    if (item.id) items.set(item.id, item);
  }
  return [...items.values()];
}

export function usagePercentage(usage: StorageUsage): number {
  return usage.allowed_bytes > 0 ? Math.max(0, Math.min(100, (usage.used_bytes / usage.allowed_bytes) * 100)) : 0;
}

export function canDeleteLibraryFile(file: LibraryFile): boolean {
  return (
    /^libfile_[a-zA-Z0-9_-]+$/.test(file.id) &&
    /^file_[a-zA-Z0-9]+$/.test(file.file_id) &&
    Boolean(file.parent_directory_id?.trim() && file.name?.trim())
  );
}

export function contentPath(tokenId: string): string {
  return `/api/v1/tokens/${encodeURIComponent(tokenId)}`;
}
