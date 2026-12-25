import type { ReactNode } from "react";
import * as RadixDialog from "radix-ui/dialog";
import * as AlertDialog from "radix-ui/alert-dialog";
import X from "lucide-react/dist/esm/icons/x.mjs";
import { cn } from "@/lib/cn";
import { Button } from "./button";

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  contentClassName,
  modal = true,
  pending = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  contentClassName?: string;
  modal?: boolean;
  pending?: boolean;
}) {
  return (
    <RadixDialog.Root open={open} onOpenChange={pending ? undefined : onOpenChange} modal={modal}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-black/70 backdrop-blur-[2px]" />
        <RadixDialog.Content
          className={cn(
            "fixed left-1/2 top-1/2 z-50 max-h-[88vh] w-[min(92vw,680px)] -translate-x-1/2 -translate-y-1/2 overflow-auto overscroll-contain rounded-xl border border-app-border bg-app-surface p-5 shadow-2xl outline-none",
            contentClassName,
          )}
        >
          <div className="mb-4 pr-7">
            <RadixDialog.Title className="text-balance text-base font-semibold">{title}</RadixDialog.Title>
            {description && (
              <RadixDialog.Description className="mt-1 break-all text-sm text-app-subtle">
                {description}
              </RadixDialog.Description>
            )}
          </div>
          {children}
          <RadixDialog.Close
            disabled={pending}
            className="absolute right-3 top-3 grid size-7 place-items-center rounded-md text-app-subtle outline-none hover:bg-app-hover hover:text-app-foreground disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="关闭"
          >
            <X aria-hidden="true" className="size-3.5" />
          </RadixDialog.Close>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "确认",
  onConfirm,
  danger,
  pending,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => void;
  danger?: boolean;
  pending?: boolean;
}) {
  const managed = pending !== undefined;
  const isPending = Boolean(pending);
  const confirmButton = (
    <Button variant={danger ? "danger" : "primary"} disabled={isPending} onClick={onConfirm}>
      {confirmLabel}
    </Button>
  );

  return (
    <AlertDialog.Root open={open} onOpenChange={isPending ? undefined : onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-40 bg-black/70" />
        <AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 overscroll-contain rounded-xl border border-app-border bg-app-surface p-5 shadow-2xl">
          <AlertDialog.Title className="text-balance text-base font-semibold">{title}</AlertDialog.Title>
          <AlertDialog.Description className="mt-1.5 text-sm leading-5 text-app-subtle">
            {description}
          </AlertDialog.Description>
          <div className="mt-5 flex justify-end gap-2">
            <AlertDialog.Cancel asChild>
              <Button disabled={isPending}>取消</Button>
            </AlertDialog.Cancel>
            {managed ? confirmButton : <AlertDialog.Action asChild>{confirmButton}</AlertDialog.Action>}
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
