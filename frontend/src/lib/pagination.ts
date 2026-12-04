export const PAGE_SIZES = [10, 20, 50, 100, 200, 500] as const;

const allowedPageSizes = new Set<number>(PAGE_SIZES);

export function parsePageSize(value: string | number | null | undefined, fallback = 20): number {
  const size = Number(value || fallback);
  return allowedPageSizes.has(size) ? size : fallback;
}
