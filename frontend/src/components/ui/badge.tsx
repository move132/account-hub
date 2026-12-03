import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import type { StatusTone } from "@/lib/status";

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: StatusTone }) {
  return (
    <span
      className={cn(
        "inline-flex w-fit max-w-full shrink-0 items-center justify-self-start self-start whitespace-nowrap rounded-full border px-1.5 py-0.5 text-xs",
        tone === "neutral" && "border-app-border bg-app-muted text-app-subtle",
        tone === "success" && "border-app-success/30 bg-app-success/10 text-app-success",
        tone === "warning" && "border-app-warning/30 bg-app-warning/10 text-app-warning",
        tone === "danger" && "border-app-danger/30 bg-app-danger/10 text-app-danger",
      )}
    >
      {children}
    </span>
  );
}
