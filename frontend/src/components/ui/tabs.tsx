import type { ReactNode } from "react";
import * as RadixTabs from "radix-ui/tabs";
import { cn } from "@/lib/cn";
import { Button } from "./button";

export const TabsRoot = RadixTabs.Root;
export const TabsContent = RadixTabs.Content;

export function TabsList({
  ariaLabel,
  className,
  children,
}: {
  ariaLabel: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <RadixTabs.List aria-label={ariaLabel} className={cn("mb-4 flex gap-1 border-b border-app-border", className)}>
      {children}
    </RadixTabs.List>
  );
}

export function TabsTrigger({
  value,
  disabled,
  size = "md",
  className,
  children,
}: {
  value: string;
  disabled?: boolean;
  size?: "sm" | "md";
  className?: string;
  children: ReactNode;
}) {
  return (
    <RadixTabs.Trigger value={value} asChild>
      <Button
        size={size}
        variant="ghost"
        disabled={disabled}
        className={cn(
          "rounded-none border-0 border-b-2 border-transparent px-3 pb-2 pt-1 data-[state=active]:border-app-primary data-[state=active]:text-app-primary",
          className,
        )}
      >
        {children}
      </Button>
    </RadixTabs.Trigger>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
}

export function SegmentedControl<T extends string>({
  ariaLabel,
  value,
  onChange,
  options,
  variant = "default",
  className,
}: {
  ariaLabel: string;
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<SegmentedOption<T>>;
  variant?: "default" | "pill";
  className?: string;
}) {
  const isPill = variant === "pill";
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex items-center gap-0.5 border bg-app-muted p-0.5",
        isPill ? "rounded-lg border-app-border/60" : "rounded-md border-app-border/70",
        className,
      )}
    >
      {options.map((option) => {
        const active = value === option.value;
        return (
          <Button
            key={option.value}
            type="button"
            size="sm"
            variant="ghost"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "cursor-pointer !border-0 !text-xs",
              isPill
                ? cn(
                    "!h-7 min-w-12 !rounded-md !px-3",
                    active
                      ? "!bg-app-surface !text-app-foreground shadow-sm ring-1 ring-app-border/50 dark:!bg-app-hover dark:ring-app-border/80"
                      : "text-app-subtle hover:!bg-transparent hover:text-app-foreground",
                  )
                : cn(
                    "!h-6 min-w-11 !rounded !px-2.5",
                    active ? "!bg-app-surface !text-app-primary shadow-sm" : "text-app-subtle",
                  ),
            )}
          >
            {option.label}
          </Button>
        );
      })}
    </div>
  );
}
