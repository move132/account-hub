import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { PAGE_SIZES } from "@/lib/pagination";
import { Button } from "./button";
import { Checkbox, Select } from "./controls";
import { EmptyState } from "./feedback";

const pageSizeOptions = PAGE_SIZES.map((value) => ({ value: String(value), label: `${value} / 页` }));
const pageButtonClass = "aria-disabled:pointer-events-none aria-disabled:opacity-45 focus-visible:ring-2 focus-visible:ring-app-ring/40";

export function Pagination({
  page,
  totalPages,
  onPageChange,
  pageSize,
  onPageSizeChange,
}: {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  pageSize?: number;
  onPageSizeChange?: (pageSize: number) => void;
}) {
  const hasPrevious = page > 1;
  const hasNext = page < totalPages;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-app-border px-4 py-2 text-xs text-app-subtle">
      <span>
        第 {page} / {Math.max(totalPages, 1)} 页
      </span>
      <div className="flex items-center gap-2">
        {pageSize && onPageSizeChange && (
          <Select
            ariaLabel="每页条数"
            value={String(pageSize)}
            onValueChange={(value) => onPageSizeChange(Number(value))}
            options={pageSizeOptions}
          />
        )}
        <Button
          type="button" size="sm" className={pageButtonClass} aria-disabled={!hasPrevious} tabIndex={hasPrevious ? undefined : -1}
          onClick={() => { if (hasPrevious) onPageChange(page - 1); }}
        >
          上一页
        </Button>
        <Button
          type="button" size="sm" className={pageButtonClass} aria-disabled={!hasNext} tabIndex={hasNext ? undefined : -1}
          onClick={() => { if (hasNext) onPageChange(page + 1); }}
        >
          下一页
        </Button>
      </div>
    </div>
  );
}

export interface Column<T> {
  key: string;
  header: string;
  className?: string;
  render: (row: T) => ReactNode;
}

export function DataTable<T extends { id: string }>({
  columns,
  rows,
  selected,
  onSelectionChange,
  isRowSelectable,
  emptyText = "暂无数据",
}: {
  columns: Array<Column<T>>;
  rows: T[];
  selected?: Set<string>;
  onSelectionChange?: (selected: Set<string>) => void;
  isRowSelectable?: (row: T) => boolean;
  emptyText?: string;
}) {
  const selectable = Boolean(selected && onSelectionChange);
  const selectableRows = isRowSelectable ? rows.filter(isRowSelectable) : rows;
  const allSelected =
    selectable && selectableRows.length > 0 && selectableRows.every((row) => selected!.has(row.id));
  const toggleAll = () =>
    onSelectionChange?.(allSelected ? new Set() : new Set(selectableRows.map((row) => row.id)));

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[880px] border-collapse text-left tabular-nums">
        <thead>
          <tr className="border-b border-app-border text-xs uppercase tracking-wide text-app-subtle">
            {selectable && (
              <th className="w-10 px-4 py-4">
                <Checkbox
                  label="选择全部"
                  checked={allSelected}
                  disabled={selectableRows.length === 0}
                  onCheckedChange={toggleAll}
                />
              </th>
            )}
            {columns.map((column) => (
              <th key={column.key} className={cn("px-3 py-4 font-bold", column.className)}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const rowSelectable = isRowSelectable?.(row) ?? true;
            return (
              <tr
                key={row.id}
                className="border-b border-app-border/70 transition-colors last:border-0 hover:bg-app-hover/50"
              >
                {selectable && (
                  <td className="px-4 py-3">
                    <Checkbox
                      label={`选择 ${row.id}`}
                      checked={selected!.has(row.id)}
                      disabled={!rowSelectable}
                      onCheckedChange={(checked) => {
                        const next = new Set(selected);
                        if (checked) next.add(row.id);
                        else next.delete(row.id);
                        onSelectionChange?.(next);
                      }}
                    />
                  </td>
                )}
                {columns.map((column) => (
                  <td key={column.key} className={cn("px-3 py-3 align-middle", column.className)}>
                    {column.render(row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 && <EmptyState title={emptyText} />}
    </div>
  );
}
