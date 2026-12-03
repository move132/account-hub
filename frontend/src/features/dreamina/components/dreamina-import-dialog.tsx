import { BatchImportDialog, ImportRowStatusCell, type ImportPreviewRowBase } from "@/components/shared";
import type { Column } from "@/components/ui";

interface DreaminaPreviewRow extends ImportPreviewRowBase {
  email: string;
  password_masked: string;
  session_id_masked: string;
  note: string;
}

const previewColumns: Array<Column<DreaminaPreviewRow & { id: string }>> = [
  { key: "line", header: "行号", render: (row) => row.line },
  { key: "email", header: "账户邮箱", render: (row) => <span className="break-all">{row.email || "—"}</span> },
  { key: "password", header: "账户密码", render: (row) => <span className="font-mono text-xs">{row.password_masked || "—"}</span> },
  { key: "session", header: "Session ID", render: (row) => <span className="font-mono text-xs">{row.session_id_masked || "—"}</span> },
  { key: "note", header: "描述", className: "max-w-48 break-words", render: (row) => row.note || "—" },
  { key: "result", header: "状态", className: "min-w-36 max-w-64", render: (row) => <ImportRowStatusCell row={row} /> },
];

export function DreaminaImportDialog({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (jobId: string | null, skipped: number) => void;
}) {
  return (
    <BatchImportDialog<DreaminaPreviewRow>
      endpoint="/api/v1/dreamina-imports"
      title="批量导入 Session"
      description="每行一个 Session，可粘贴内容或上传文件。"
      previewDescription="确认新增和重复的 Session，格式错误的行需返回修改。"
      tabsAriaLabel="Session 导入方式"
      listTitle="Session 列表"
      formatHelp={
        <>
          <p>1. 每行一个 Session</p>
          <p className="break-words font-mono">2. 每行格式：[账户邮箱],[账户密码],[Session ID],[描述(可选)]</p>
        </>
      }
      pasteAriaLabel="Session 内容"
      pasteName="dreamina-import-content"
      pastePlaceholder="请粘贴 Session 内容..."
      fileHint="支持 .txt 和 .csv 格式文件，每行格式同上，无需表头。"
      fileAriaLabel="选择 Session 文件"
      fileName="dreamina-import-file"
      dedupNotice="批量导入将跳过重复的 Session ID。如果账户邮箱重复但 Session ID 不同，将作为新 Session 添加。"
      jobCreatedTitle="导入任务已创建"
      allSkippedTitle="重复 Session 已跳过"
      previewColumns={previewColumns}
      onClose={onClose}
      onImported={onImported}
    />
  );
}
