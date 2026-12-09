import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import KeyRound from "lucide-react/dist/esm/icons/key-round.mjs";
import { Button, PageHeader } from "@/components/ui";
import { buildApiEndpointDocs } from "./api-docs-data";
import { ApiDocsNav } from "./api-docs-nav";
import { ApiDocsSection } from "./api-docs-section";

function resolveInitialId(ids: string[]): string {
  if (typeof window === "undefined") return ids[0] ?? "";
  const hashId = window.location.hash.replace(/^#/, "");
  return ids.includes(hashId) ? hashId : (ids[0] ?? "");
}

export function ApiDocsPage() {
  const docs = useMemo(
    () => buildApiEndpointDocs(typeof window === "undefined" ? "" : window.location.origin),
    [],
  );
  const docIds = useMemo(() => docs.map((doc) => doc.id), [docs]);
  const [activeId, setActiveId] = useState(() => resolveInitialId(docIds));
  const lockUntilRef = useRef(0);

  const scrollToEndpoint = useCallback((id: string, behavior: ScrollBehavior) => {
    const target = document.getElementById(id);
    if (!target) return;
    target.scrollIntoView({ behavior, block: "start" });
  }, []);

  const handleSelect = useCallback(
    (id: string) => {
      setActiveId(id);
      lockUntilRef.current = Date.now() + 700;
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      scrollToEndpoint(id, reduced ? "auto" : "smooth");
      window.history.replaceState(null, "", `#${id}`);
    },
    [scrollToEndpoint],
  );

  useEffect(() => {
    const hashId = window.location.hash.replace(/^#/, "");
    if (hashId && docIds.includes(hashId)) scrollToEndpoint(hashId, "auto");
  }, [docIds, scrollToEndpoint]);

  useEffect(() => {
    let rafId = 0;
    const syncActive = () => {
      rafId = 0;
      if (Date.now() < lockUntilRef.current || docIds.length === 0) return;
      if (window.scrollY <= 16) {
        setActiveId(docIds[0]);
        return;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24) {
        setActiveId(docIds[docIds.length - 1]);
        return;
      }
      let current = docIds[0];
      for (const id of docIds) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= 140) current = id;
      }
      setActiveId(current);
    };
    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(syncActive);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [docIds]);

  return (
    <>
      <PageHeader
        title="接口调用"
        description="使用 API Key 调用 GPT 账号管理接口的参数说明与请求示例"
        actions={
          <Button asChild size="sm">
            <Link to="/settings">
              <KeyRound aria-hidden="true" className="size-3.5" />
              管理 API Key
            </Link>
          </Button>
        }
      />
      <div className="lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-10">
        <ApiDocsNav docs={docs} activeId={activeId} onSelect={handleSelect} />
        <div className="min-w-0">
          <p className="mb-6 rounded-md border border-app-border/70 bg-app-muted/35 px-3.5 py-2.5 text-xs leading-5 text-app-subtle">
            以下示例使用 Bash。将 <code>API_KEY</code> 设为完整 API Key（仅创建时显示一次，删除后立即失效），
            <code>TOKEN_ID</code> 设为目标 GPT 账号 ID，<code>RUN_ID</code> 为本次操作的唯一编号。
          </p>
          <div className="divide-y divide-app-border/70">
            {docs.map((doc) => (
              <ApiDocsSection key={doc.id} doc={doc} />
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
