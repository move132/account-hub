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
  className,
}: {
  ariaLabel: string;
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<SegmentedOption<T>>;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn("inline-flex gap-0.5 rounded-md border border-app-border/70 bg-app-muted p-0.5", className)}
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
              "!h-6 min-w-11 !rounded !border-0 !px-2.5 !text-xs",
              active ? "!bg-app-surface !text-app-primary shadow-sm" : "text-app-subtle",
            )}
          >
            {option.label}
          </Button>
        );
      })}
    </div>
  );
}
