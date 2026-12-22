import { forwardRef, type ButtonHTMLAttributes } from "react";
import * as Slot from "radix-ui/slot";
import { cn } from "@/lib/cn";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost" | "link" | "glow-success" | "glow-danger";
  size?: "sm" | "md";
  asChild?: boolean;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "secondary", size = "md", asChild, ...props }, ref) => {
    const Component = asChild ? Slot.Root : "button";
    return (
      <Component
        ref={ref}
        className={cn(
          "inline-flex items-center justify-center gap-1.5 font-medium transition-[color,background-color,border-color,box-shadow] outline-none disabled:pointer-events-none disabled:opacity-45",
          variant !== "link" && "rounded-md border",
          variant !== "link" && (size === "sm" ? "h-7 px-2.5 text-xs" : "h-9 px-3.5 text-sm"),
          variant === "primary" && "border-app-primary bg-app-primary text-white hover:bg-app-primary/90",
          variant === "secondary" && "border-app-border bg-app-surface hover:bg-app-hover",
          variant === "danger" && "border-app-danger/35 bg-app-danger/10 text-app-danger hover:bg-app-danger/20",
          variant === "ghost" && "border-transparent bg-transparent hover:bg-app-hover",
          variant === "link" && "h-auto cursor-pointer border-0 bg-transparent p-0 text-app-primary hover:underline",
          variant === "glow-success" &&
            "border-app-success/45 bg-app-success/5 text-app-success shadow-[0_0_14px_-4px_color-mix(in_srgb,var(--success)_60%,transparent),inset_0_0_10px_-6px_color-mix(in_srgb,var(--success)_40%,transparent)] hover:border-app-success/75 hover:bg-app-success/10 hover:shadow-[0_0_18px_-3px_color-mix(in_srgb,var(--success)_75%,transparent),inset_0_0_12px_-6px_color-mix(in_srgb,var(--success)_50%,transparent)]",
          variant === "glow-danger" &&
            "border-app-danger/45 bg-app-danger/5 text-app-danger shadow-[0_0_14px_-4px_color-mix(in_srgb,var(--danger)_60%,transparent),inset_0_0_10px_-6px_color-mix(in_srgb,var(--danger)_40%,transparent)] hover:border-app-danger/75 hover:bg-app-danger/10 hover:shadow-[0_0_18px_-3px_color-mix(in_srgb,var(--danger)_75%,transparent),inset_0_0_12px_-6px_color-mix(in_srgb,var(--danger)_50%,transparent)]",
          className,
        )}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

export type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  "aria-label": string;
  tone?: "neutral" | "danger";
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ className, tone = "neutral", type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-app-ring/40 disabled:pointer-events-none disabled:opacity-45 [&>svg]:size-[13px] [&>svg]:shrink-0 [&>svg]:[stroke-width:1.75]",
        tone === "danger"
          ? "text-app-danger hover:bg-app-danger/10 hover:text-app-danger"
          : "text-app-subtle hover:bg-app-hover hover:text-app-foreground",
        className,
      )}
      {...props}
    />
  ),
);
IconButton.displayName = "IconButton";
