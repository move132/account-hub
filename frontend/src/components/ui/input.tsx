import { forwardRef, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import * as Label from "radix-ui/label";
import { cn } from "@/lib/cn";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "h-8 w-full rounded-md border border-app-border bg-app-surface px-2 text-xs text-app-foreground outline-none transition-colors placeholder:text-app-subtle focus:border-app-primary focus:ring-0 focus-visible:!outline-none disabled:opacity-50",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        "min-h-16 w-full resize-y rounded-md border border-app-border bg-app-surface px-2 py-1.5 text-xs text-app-foreground outline-none transition-colors placeholder:text-app-subtle focus:border-app-primary focus:ring-0 focus-visible:!outline-none",
        className,
      )}
      {...props}
    />
  ),
);
Textarea.displayName = "Textarea";

export const FileInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      type="file"
      className={cn(
        "block w-full rounded-md border border-app-border bg-app-surface p-1 text-xs text-app-subtle outline-none transition-colors file:mr-2 file:rounded file:border file:border-app-border file:bg-app-surface file:px-2 file:py-0.5 file:text-app-foreground focus:border-app-primary focus-visible:!outline-none file:hover:bg-app-nav-active file:hover:text-app-nav-active-foreground",
        className,
      )}
      {...props}
    />
  ),
);
FileInput.displayName = "FileInput";

export function Field({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: string }) {
  return (
    <Label.Root className="grid gap-1.5 text-sm font-medium">
      <span>{label}</span>
      {children}
      {hint && <span className="text-xs font-normal text-app-subtle">{hint}</span>}
    </Label.Root>
  );
}
