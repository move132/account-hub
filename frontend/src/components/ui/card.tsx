import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-lg border border-app-border bg-app-surface", className)}>
      {children}
    </section>
  );
}

export function CardHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="flex items-start justify-between gap-3 border-b border-app-border px-4 py-3">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="mt-1 text-xs text-app-subtle">{description}</p>}
      </div>
      {action}
    </header>
  );
}
