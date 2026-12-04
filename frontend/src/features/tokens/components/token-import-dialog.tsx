import { BatchImportDialog, ImportRowStatusCell, type ImportPreviewRowBase } from "@/components/shared";
import type { Column } from "@/components/ui";

interface TokenPreviewRow extends ImportPreviewRowBase {
  name: string;
  note: string;
  access_token_masked: string;
  session_token_masked: string;
}

const previewColumns: Array<Column<TokenPreviewRow & { id: string }>> = [
  { key: "line", header: "行号", render: (row) => row.line },
  { key: "name", header: "名称", className: "min-w-40", render: (row) => row.name },
  {
    key: "access",
    header: "Access Token",
    className: "min-w-52",
    render: (row) => <span className="font-mono text-xs text-app-subtle">{row.access_token_masked || "—"}</span>,
  },
  {
    key: "session",
    header: "Session Token",
    className: "min-w-52",
    render: (row) => <span className="font-mono text-xs text-app-subtle">{row.session_token_masked || "—"}</span>,
  },
  { key: "note", header: "描述", className: "max-w-48 break-words", render: (row) => row.note || "—" },
  {
    key: "result",
    header: "状态",
    className: "min-w-44 max-w-64",
    render: (row) => <ImportRowStatusCell row={row} />,
  },
];

export function TokenImportDialog({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (jobId: string | null, skipped: number) => void;
}) {
  return (
    <BatchImportDialog<TokenPreviewRow>
      endpoint="/api/v1/token-imports"
      title="批量导入 GPT账号"
      description="可粘贴账号凭据，也可上传 TXT/CSV 文件。"
      previewDescription="重复的 Access Token 会自动跳过，格式错误的行需返回修改。"
      previewContentClassName="w-[min(96vw,1120px)]"
      tabsAriaLabel="GPT账号导入方式"
      listTitle="GPT账号列表"
      formatHelp={
        <>
          <p>1. 每行一个 Access Token；或</p>
          <p className="break-words font-mono">2. 每行格式：[名称],[Access Token],[Session Token],[描述(可选)]</p>
        </>
      }
      pasteAriaLabel="GPT账号导入内容"
      pasteName="token-import-content"
      pastePlaceholder="请粘贴 GPT账号导入内容..."
      fileHint="支持 .txt 和 .csv 格式，每行格式同上，无需表头。"
      fileAriaLabel="选择 GPT账号导入文件"
      fileName="token-import-file"
      dedupNotice="批量导入按 Access Token 去重并跳过已有记录；名称相同但 Access Token 不同的记录仍会新增。"
      jobCreatedTitle="GPT账号导入任务已创建"
      allSkippedTitle="重复 GPT账号已跳过"
      previewColumns={previewColumns}
      onClose={onClose}
      onImported={onImported}
    />
  );
}
