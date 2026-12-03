import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function DetailInfoItem({
  label,
  value,
  mono,
}: {
  label: string;
  value: ReactNode;
  mono?: boolean;
}) {
  return (
    <div>
      <dt className="text-xs text-app-subtle">{label}</dt>
      <dd className={cn("mt-1", mono && "font-mono text-xs")}>{value}</dd>
    </div>
  );
}
