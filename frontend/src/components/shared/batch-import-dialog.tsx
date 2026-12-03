import { useRef, useState, type ReactNode } from "react";
import {
  Badge,
  Button,
  DataTable,
  Dialog,
  Field,
  FileInput,
  Pagination,
  TabsContent,
  TabsList,
  TabsRoot,
  TabsTrigger,
  Textarea,
  type Column,
} from "@/components/ui";
import { api, createRequestId, errorMessage } from "@/lib/api";
import { useToast } from "@/providers/toast-provider";

export interface ImportPreviewRowBase {
  line: number;
  result_status: "new" | "duplicate" | "invalid";
  duplicate_reason: string;
  errors: string[];
}

export interface ImportPreviewResponse<Row extends ImportPreviewRowBase> {
  rows: Row[];
  total: number;
  valid: number;
  invalid: number;
  duplicates: number;
}

interface ImportCommitResponse {
  job: { id: string } | null;
  accepted: number;
  skipped: number;
}

export function ImportRowStatusCell({ row }: { row: ImportPreviewRowBase }) {
  return (
    <div className="grid gap-1">
      <Badge
        tone={row.result_status === "invalid" ? "danger" : row.result_status === "duplicate" ? "warning" : "success"}
      >
        {row.result_status === "invalid" ? "格式错误" : row.result_status === "duplicate" ? "重复，跳过" : "新增"}
      </Badge>
      {row.errors.map((message, index) => (
        <p key={index} className="text-xs text-app-danger">
          {message}
        </p>
      ))}
      {row.duplicate_reason ? <p className="text-xs text-app-subtle">{row.duplicate_reason}</p> : null}
    </div>
  );
}

export interface BatchImportDialogProps<Row extends ImportPreviewRowBase> {
  endpoint: string;
  title: string;
  description: string;
  previewDescription: string;
  previewContentClassName?: string;
  tabsAriaLabel: string;
  listTitle: string;
  formatHelp: ReactNode;
  pasteAriaLabel: string;
  pasteName: string;
  pastePlaceholder: string;
  fileHint: string;
  fileAriaLabel: string;
  fileName: string;
  dedupNotice: string;
  jobCreatedTitle: string;
  allSkippedTitle: string;
  previewColumns: Array<Column<Row & { id: string }>>;
  onClose: () => void;
  onImported: (jobId: string | null, skipped: number) => void;
}

const PREVIEW_PAGE_SIZE = 50;

function isSupportedImportFilename(filename: string) {
  return /\.(txt|csv)$/i.test(filename);
}

export function BatchImportDialog<Row extends ImportPreviewRowBase>({
  endpoint,
  title,
  description,
  previewDescription,
  previewContentClassName = "w-[min(96vw,1080px)]",
  tabsAriaLabel,
  listTitle,
  formatHelp,
  pasteAriaLabel,
  pasteName,
  pastePlaceholder,
  fileHint,
  fileAriaLabel,
  fileName,
  dedupNotice,
  jobCreatedTitle,
  allSkippedTitle,
  previewColumns,
  onClose,
  onImported,
}: BatchImportDialogProps<Row>) {
  const [method, setMethod] = useState("paste");
  const [content, setContent] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreviewResponse<Row> | null>(null);
  const [page, setPage] = useState(1);
  const [pending, setPending] = useState<"preview" | "import" | null>(null);
  const pendingRef = useRef(false);
  const { notify } = useToast();

  const hasContent = method === "paste" ? Boolean(content.trim()) : Boolean(file);

  const buildBody = () => {
    const body = new FormData();
    if (method === "upload" && file) body.set("file", file);
    else body.set("content", content);
    return body;
  };

  const run = async (action: "preview" | "import") => {
    if (pendingRef.current || !hasContent) return;
    pendingRef.current = true;
    setPending(action);
    try {
      const checked = await api<ImportPreviewResponse<Row>>(`${endpoint}?dry_run=true`, {
        method: "POST",
        body: buildBody(),
      });
      if (action === "preview" || checked.invalid > 0) {
        setPreview(checked);
        setPage(1);
        if (action === "import" && checked.invalid > 0) {
          notify("请修正格式错误后再导入", `有 ${checked.invalid} 行内容需要修改`, "danger");
        }
        return;
      }
      const result = await api<ImportCommitResponse>(`${endpoint}?dry_run=false`, {
        method: "POST",
        headers: { "Idempotency-Key": createRequestId() },
        body: buildBody(),
      });
      notify(
        result.job ? jobCreatedTitle : allSkippedTitle,
        result.job
          ? `导入 ${result.accepted} 条，跳过 ${result.skipped} 条重复记录`
          : `已跳过 ${result.skipped} 条重复记录`,
      );
      onImported(result.job?.id ?? null, result.skipped);
      onClose();
    } catch (error) {
      notify(action === "preview" ? "预览失败" : "导入失败", errorMessage(error), "danger");
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  };

  const previewRows =
    preview?.rows
      .slice((page - 1) * PREVIEW_PAGE_SIZE, page * PREVIEW_PAGE_SIZE)
      .map((row) => ({ ...row, id: String(row.line) })) ?? [];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pendingRef.current) onClose();
      }}
      title={preview ? `导入预览（${preview.total} 条）` : title}
      description={preview ? previewDescription : description}
      contentClassName={preview ? previewContentClassName : "w-[min(92vw,760px)]"}
    >
      {preview ? (
        <div className="grid gap-4">
          <div className="flex flex-wrap gap-2" role="status">
            <Badge tone="success">新增 {preview.valid} 条</Badge>
            <Badge tone="warning">重复 {preview.duplicates} 条</Badge>
            <Badge tone={preview.invalid > 0 ? "danger" : "neutral"}>格式错误 {preview.invalid} 条</Badge>
          </div>
          <div className="max-h-[48vh] overflow-auto rounded-lg border border-app-border">
            <DataTable columns={previewColumns} rows={previewRows} />
          </div>
          {preview.total > PREVIEW_PAGE_SIZE ? (
            <Pagination page={page} totalPages={Math.ceil(preview.total / PREVIEW_PAGE_SIZE)} onPageChange={setPage} />
          ) : null}
          <div className="flex justify-end gap-2 border-t border-app-border pt-4">
            <Button disabled={Boolean(pending)} onClick={() => setPreview(null)}>
              返回编辑
            </Button>
            <Button
              variant="primary"
              disabled={Boolean(pending) || preview.invalid > 0 || preview.valid === 0}
              onClick={() => void run("import")}
            >
              {pending === "import" ? "导入中…" : "确认导入"}
            </Button>
          </div>
        </div>
      ) : null}

      <div className={preview ? "hidden" : "grid gap-5"}>
        <TabsRoot value={method} onValueChange={setMethod}>
          <TabsList ariaLabel={tabsAriaLabel}>
            <TabsTrigger value="paste" disabled={Boolean(pending)}>
              粘贴内容
            </TabsTrigger>
            <TabsTrigger value="upload" disabled={Boolean(pending)}>
              上传文件
            </TabsTrigger>
          </TabsList>
          <div className="mb-3 grid gap-2">
            <p className="text-sm font-semibold">{listTitle}</p>
            <div className="rounded-lg border border-app-border bg-app-muted px-3 py-2.5 text-sm leading-6">
              {formatHelp}
            </div>
          </div>
          <TabsContent value="paste" className="outline-none">
            <Textarea
              aria-label={pasteAriaLabel}
              name={pasteName}
              autoComplete="off"
              spellCheck={false}
              rows={8}
              className="min-h-48 text-sm"
              placeholder={pastePlaceholder}
              value={content}
              disabled={Boolean(pending)}
              onChange={(event) => setContent(event.target.value)}
            />
          </TabsContent>
          <TabsContent value="upload" forceMount hidden={method !== "upload"} className="min-h-48">
            <Field label="选择文件" hint={fileHint}>
              <FileInput
                aria-label={fileAriaLabel}
                name={fileName}
                accept=".txt,.csv,text/plain,text/csv"
                disabled={Boolean(pending)}
                onChange={(event) => {
                  const selected = event.target.files?.[0] ?? null;
                  if (selected && !isSupportedImportFilename(selected.name)) {
                    notify("文件格式不支持", "请选择 .txt 或 .csv 文件", "danger");
                    event.target.value = "";
                    setFile(null);
                    return;
                  }
                  setFile(selected);
                }}
              />
            </Field>
          </TabsContent>
        </TabsRoot>
        <p className="rounded-lg border border-app-primary/25 bg-app-primary/5 px-3 py-2.5 text-sm leading-6 text-app-subtle">
          {dedupNotice}
        </p>
        <div className="flex justify-end gap-2 border-t border-app-border pt-4">
          <Button disabled={Boolean(pending)} onClick={onClose}>
            取消
          </Button>
          <Button disabled={!hasContent || Boolean(pending)} onClick={() => void run("preview")}>
            {pending === "preview" ? "预览中…" : "预览"}
          </Button>
          <Button variant="primary" disabled={!hasContent || Boolean(pending)} onClick={() => void run("import")}>
            {pending === "import" ? "导入中…" : "导入"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
