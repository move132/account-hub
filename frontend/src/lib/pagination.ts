export const PAGE_SIZES = [10, 20, 50, 100, 200, 500] as const;

const allowedPageSizes = new Set<number>(PAGE_SIZES);

export function parsePageSize(value: string | number | null | undefined): number {
  const size = Number(value || 20);
  return allowedPageSizes.has(size) ? size : 20;
}
