import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import ArrowLeft from "lucide-react/dist/esm/icons/arrow-left.mjs";
import { Button } from "./button";

export function PageHeader({
  title,
  description,
  backTo,
  leading,
  actions,
}: {
  title: string;
  description?: string;
  backTo?: string;
  leading?: ReactNode;
  actions?: ReactNode;
}) {
  const leadingNode =
    leading ??
    (backTo ? (
      <Button
        asChild
        variant="ghost"
        className="w-9 shrink-0 bg-app-hover! px-0! text-app-subtle hover:text-app-foreground"
      >
        <Link to={backTo} aria-label="返回列表" title="返回列表">
          <ArrowLeft aria-hidden="true" className="size-4" />
        </Link>
      </Button>
    ) : null);

  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="flex min-w-0 max-w-full items-center gap-3">
        {leadingNode}
        <div className="min-w-0">
          <h1 className="break-words text-balance text-xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="mt-1 break-words text-sm text-app-subtle">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
