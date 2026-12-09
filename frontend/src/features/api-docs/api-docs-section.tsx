import { DataTable, cn, type Column } from "@/components/ui";
import { CodeBlock } from "@/components/ui/code-block";
import type { ApiEndpointDoc, ApiEndpointOutput, ApiEndpointParam } from "./api-docs-data";

const methodBadgeTone: Record<ApiEndpointDoc["method"], string> = {
  GET: "bg-app-success/12 text-app-success",
  POST: "bg-app-muted text-app-foreground",
  DELETE: "bg-app-danger/12 text-app-danger",
};

const tableWrapperClass =
  "text-xs [&_table]:min-w-0 [&_thead_tr]:border-app-border/80 [&_th]:px-2 [&_th]:py-2 [&_th:first-child]:pl-0 [&_th:last-child]:pr-0 [&_th]:font-normal [&_th]:normal-case [&_th]:tracking-normal [&_td]:px-2 [&_td]:py-2.5 [&_td:first-child]:pl-0 [&_td:last-child]:pr-0 [&_td]:align-top [&_tbody_tr]:border-app-border/50 [&_tbody_tr]:hover:bg-transparent";

const inputColumns: Array<Column<ApiEndpointParam>> = [
  {
    key: "name",
    header: "参数",
    className: "w-36 whitespace-nowrap",
    render: (row) => (
      <div>
        <code className="font-mono text-xs font-medium text-app-foreground">{row.name}</code>
        <div className="mt-0.5 text-[11px] text-app-subtle">
          {row.location}
          {row.required && <span className="text-app-warning"> · 必填</span>}
        </div>
      </div>
    ),
  },
  {
    key: "type",
    header: "类型",
    className: "w-20 whitespace-nowrap text-app-subtle",
    render: (row) => row.type,
  },
  {
    key: "description",
    header: "说明",
    className: "leading-5 text-app-subtle",
    render: (row) => row.description,
  },
];

const outputColumns: Array<Column<ApiEndpointOutput>> = [
  {
    key: "name",
    header: "参数",
    className: "w-36 whitespace-nowrap",
    render: (row) => <code className="font-mono text-xs font-medium text-app-foreground">{row.name}</code>,
  },
  {
    key: "type",
    header: "类型",
    className: "w-20 whitespace-nowrap font-mono text-app-subtle",
    render: (row) => row.type,
  },
  {
    key: "description",
    header: "说明",
    className: "leading-5 text-app-subtle",
    render: (row) => row.description,
  },
];

export function ApiDocsSection({ doc }: { doc: ApiEndpointDoc }) {
  return (
    <section id={doc.id} className="scroll-mt-28 py-8 first:pt-0 md:scroll-mt-16 lg:scroll-mt-6">
      <h2 className="text-base font-semibold tracking-tight text-app-foreground">{doc.title}</h2>
      <div className="mt-2 flex flex-wrap items-center gap-2.5">
        <span
          className={cn(
            "inline-flex items-center rounded px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wide",
            methodBadgeTone[doc.method],
          )}
        >
          {doc.method}
        </span>
        <code className="font-mono text-xs text-app-subtle">{doc.path}</code>
      </div>
      <p className="mt-2.5 text-xs leading-5 text-app-subtle">{doc.summary}</p>
      <div className="mt-5 grid grid-cols-1 gap-8 xl:grid-cols-2">
        <div className="min-w-0">
          <h3 className="mb-1.5 text-xs font-medium text-app-foreground">输入参数</h3>
          <div className={tableWrapperClass}>
            <DataTable columns={inputColumns} rows={doc.params} />
          </div>
        </div>
        <div className="min-w-0">
          <h3 className="mb-1.5 text-xs font-medium text-app-foreground">输出参数</h3>
          <div className={tableWrapperClass}>
            <DataTable columns={outputColumns} rows={doc.outputs} />
          </div>
        </div>
      </div>
      <div className="mt-6 space-y-4">
        <CodeBlock title="请求示例" code={doc.curl} language="shell" copyable />
        <CodeBlock title="响应示例" code={doc.response} language="json" copyable />
      </div>
    </section>
  );
}
