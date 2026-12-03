import type { ReactNode } from "react";
import LoaderCircle from "lucide-react/dist/esm/icons/loader-circle.mjs";

export function Spinner({ label = "加载中" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-app-subtle">
      <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin text-app-primary" />
      {label}
    </span>
  );
}

export function EmptyState({ title = "暂无数据", description }: { title?: string; description?: string }) {
  return (
    <div className="grid min-h-32 place-items-center p-5 text-center">
      <div>
        <p className="font-medium">{title}</p>
        {description && <p className="mt-1 text-sm text-app-subtle">{description}</p>}
      </div>
    </div>
  );
}

export function LoadingPanel({ label, minHeight = "min-h-48" }: { label?: string; minHeight?: string }) {
  return (
    <div role="status" className={`grid ${minHeight} place-items-center`}>
      <Spinner label={label} />
    </div>
  );
}

export function PageCardFallback({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-app-border bg-app-surface p-8 text-sm text-app-subtle">
      {children}
    </div>
  );
}
