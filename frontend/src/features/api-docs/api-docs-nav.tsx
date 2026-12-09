import { cn } from "@/components/ui";
import type { ApiEndpointDoc } from "./api-docs-data";

const methodTextTone: Record<ApiEndpointDoc["method"], string> = {
  GET: "text-app-success",
  POST: "text-app-accent",
  DELETE: "text-app-danger",
};

export function ApiDocsNav({
  docs,
  activeId,
  onSelect,
}: {
  docs: ApiEndpointDoc[];
  activeId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <>
      <nav
        aria-label="接口快速导航"
        className="sticky top-12 z-10 -mx-4 mb-4 border-y border-app-border/70 bg-app-surface/95 px-4 py-2 backdrop-blur md:top-0 md:-mx-6 md:px-6 dark:bg-app-background/95 lg:hidden"
      >
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {docs.map((doc) => {
            const active = doc.id === activeId;
            return (
              <a
                key={doc.id}
                href={`#${doc.id}`}
                aria-current={active ? "location" : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  onSelect(doc.id);
                }}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-colors",
                  active
                    ? "bg-app-hover font-medium text-app-foreground"
                    : "text-app-subtle hover:bg-app-muted/70 hover:text-app-foreground",
                )}
              >
                <span className={cn("font-mono text-[10px] font-semibold uppercase", methodTextTone[doc.method])}>
                  {doc.method}
                </span>
                <span>{doc.title}</span>
              </a>
            );
          })}
        </div>
      </nav>
      <aside className="hidden lg:block">
        <nav aria-label="接口目录" className="sticky top-6 max-h-[calc(100dvh-3rem)] overflow-y-auto pr-2">
          <p className="px-3 pb-2 text-xs font-medium text-app-subtle">接口</p>
          <ul className="space-y-1">
            {docs.map((doc) => {
              const active = doc.id === activeId;
              return (
                <li key={doc.id}>
                  <a
                    href={`#${doc.id}`}
                    aria-current={active ? "location" : undefined}
                    onClick={(event) => {
                      event.preventDefault();
                      onSelect(doc.id);
                    }}
                    className={cn(
                      "flex items-center gap-2.5 rounded-full px-3 py-2 text-[13px] transition-colors",
                      active
                        ? "bg-app-hover font-medium text-app-foreground"
                        : "text-app-subtle hover:bg-app-muted/70 hover:text-app-foreground",
                    )}
                  >
                    <span
                      className={cn(
                        "w-11 shrink-0 font-mono text-[10px] font-semibold tracking-wider uppercase",
                        methodTextTone[doc.method],
                      )}
                    >
                      {doc.method}
                    </span>
                    <span className="truncate">{doc.title}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>
      </aside>
    </>
  );
}
