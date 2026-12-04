import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import ChevronRight from "lucide-react/dist/esm/icons/chevron-right.mjs";
import KeyRound from "lucide-react/dist/esm/icons/key-round.mjs";
import { Badge, Button, Card, DataTable, PageHeader, cn, type Column } from "@/components/ui";
import { CodeBlock } from "@/components/ui/code-block";
import { buildApiEndpointDocs, type ApiEndpointDoc, type ApiEndpointParam } from "./api-docs-data";

const paramColumns: Array<Column<ApiEndpointParam>> = [
  {
    key: "name",
    header: "参数名",
    className: "w-40 whitespace-nowrap",
    render: (row) => <code className="font-mono text-xs font-semibold text-app-foreground">{row.name}</code>,
  },
  {
    key: "location",
    header: "位置",
    className: "w-24 whitespace-nowrap text-app-subtle",
    render: (row) => row.location,
  },
  {
    key: "type",
    header: "类型",
    className: "w-24 whitespace-nowrap text-app-subtle",
    render: (row) => row.type,
  },
  {
    key: "required",
    header: "是否必填",
    className: "w-24 whitespace-nowrap text-app-subtle",
    render: (row) => (row.required ? "必填" : "选填"),
  },
  {
    key: "description",
    header: "填写说明",
    className: "min-w-[260px] leading-5 text-app-subtle",
    render: (row) => row.description,
  },
];

function EndpointItem({ doc, defaultOpen }: { doc: ApiEndpointDoc; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="overflow-hidden rounded-md border border-app-border bg-app-muted/20"
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-3 py-2.5 outline-none focus:outline-none focus-visible:outline-none select-none hover:bg-app-hover/40 [&::-webkit-details-marker]:hidden">
        <ChevronRight
          aria-hidden="true"
          className={cn("size-3.5 shrink-0 text-app-subtle transition-transform", open && "rotate-90")}
        />
        <span className="text-xs font-semibold text-app-foreground">{doc.title}</span>
        <Badge tone="warning">{doc.method} </Badge>
        <code className="font-mono text-xs text-app-subtle">
          {doc.path}
        </code>
      </summary>
      {open && (
        <div className="space-y-3 border-t border-app-border px-3.5 py-3">
          <p className="text-xs leading-5 text-app-subtle">{doc.summary}</p>
          <div className="text-xs [&_table]:min-w-[580px] [&_td]:py-2 [&_td]:align-top [&_th]:py-2 [&_th]:font-medium [&_th]:normal-case">
            <DataTable columns={paramColumns} rows={doc.params} />
          </div>
          <CodeBlock title="curl 示例" code={doc.curl} language="shell" copyable />
          <CodeBlock title="响应示例" code={doc.response} language="json" />
        </div>
      )}
    </details>
  );
}

export function ApiDocsPage() {
  const docs = useMemo(
    () => buildApiEndpointDocs(typeof window === "undefined" ? "" : window.location.origin),
    [],
  );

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
      <Card className="min-w-0 space-y-2.5 p-3 sm:p-4">
        <p className="text-xs leading-5 text-app-subtle">
          以下示例使用 Bash。将 <code>API_KEY</code> 设为完整 API Key（仅创建时显示一次，删除后立即失效），
          <code>TOKEN_ID</code> 设为目标 GPT 账号 ID，<code>RUN_ID</code> 为本次操作的唯一编号。
        </p>
        <div className="space-y-2">
          {docs.map((doc, index) => (
            <EndpointItem key={doc.id} doc={doc} defaultOpen={index === 0} />
          ))}
        </div>
      </Card>
    </>
  );
}
