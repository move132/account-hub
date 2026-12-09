import type { ReactNode } from "react";
import * as Tooltip from "radix-ui/tooltip";

export function TooltipProvider({ children }: { children: ReactNode }) {
  return <Tooltip.Provider delayDuration={300}>{children}</Tooltip.Provider>;
}

export function TooltipText({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          sideOffset={6}
          className="z-50 max-w-xs break-words rounded-md border border-app-border bg-app-surface px-2.5 py-1.5 text-xs leading-relaxed shadow-lg"
        >
          {label}
          <Tooltip.Arrow className="fill-app-surface" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
