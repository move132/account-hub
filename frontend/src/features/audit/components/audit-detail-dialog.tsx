import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { DetailInfoItem } from "@/components/shared";
import { Badge, Dialog, LoadingPanel } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { auditActionLabel, targetKindLabel } from "@/lib/status";
import { fetchAuditLogDetail, type AuditEntry } from "../api";
import { AccountSnapshotSection, BatchTargetsSection, LibraryFilesSection } from "./audit-detail-sections";

function operatorLabel(entry: AuditEntry): string {
  if (entry.api_key_id) {
    return entry.api_key_name ? `API Key · ${entry.api_key_name} (${entry.api_key_id})` : `API Key · ${entry.api_key_id}`;
  }
  if (entry.admin_username) return `管理员 · ${entry.admin_username}`;
  if (entry.admin_id) return `管理员 · ${entry.admin_id}`;
  return "系统 / 未登录";
}

function isJobTarget(kind: string, id?: string): boolean {
  return Boolean(id) && (kind === "job" || Boolean(id?.startsWith("job_")));
}

function targetRoute(kind: string, id?: string): string | null {
  if (!id) return null;
  if (isJobTarget(kind, id)) return `/jobs?search=${encodeURIComponent(id)}`;
  if (kind === "token") return `/tokens/${encodeURIComponent(id)}`;
  if (kind === "dreamina") return `/dreamina/${encodeURIComponent(id)}`;
  return null;
}

export function AuditDetailDialog({
  initialEntry,
  onClose,
}: {
  initialEntry: AuditEntry;
  onClose: () => void;
}) {
  const [entry, setEntry] = useState<AuditEntry>(initialEntry);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(undefined);
    fetchAuditLogDetail(initialEntry.id, controller.signal)
      .then((loaded) => setEntry(loaded))
      .catch((cause) => {
        if (!controller.signal.aborted) setError(errorMessage(cause));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [initialEntry.id]);

  const jobTarget = isJobTarget(entry.target_kind, entry.target_id);
  const linkTo = entry.target_exists ? targetRoute(entry.target_kind, entry.target_id) : null;
  const isAccountTarget = !jobTarget && (entry.target_kind === "token" || entry.target_kind === "dreamina");
  const isAccountDelete = entry.action === "token_delete" || entry.action === "dreamina_delete";
  const showDeletedBadge =
    isAccountTarget &&
    Boolean(entry.target_id) &&
    (entry.target_exists === false || (entry.target_exists === undefined && isAccountDelete));
  const details = entry.details;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="审计日志详情"
      description={`${auditActionLabel(entry.action)} · ${formatDateTime(entry.created_at)}`}
    >
      <div className="grid gap-4">
        <dl className="grid gap-x-5 gap-y-3 text-sm sm:grid-cols-2">
          <DetailInfoItem
            className="sm:col-span-2"
            label="操作摘要"
            value={<span className="break-words font-medium">{entry.summary}</span>}
          />
          <DetailInfoItem
            label="操作动作"
            value={
              <span className="flex flex-wrap items-center gap-1.5">
                <span>{auditActionLabel(entry.action)}</span>
                <span className="font-mono text-xs text-app-subtle">{entry.action}</span>
              </span>
            }
          />
          <DetailInfoItem label="操作者" value={<span className="break-all">{operatorLabel(entry)}</span>} />
          <DetailInfoItem
            label="目标对象"
            value={
              <span className="flex flex-wrap items-center gap-1.5">
                <Badge tone="success">{targetKindLabel(entry.target_kind)}</Badge>
                {entry.target_label ? (
                  linkTo ? (
                    <Link className="break-all font-medium text-app-primary hover:underline" to={linkTo} onClick={onClose}>
                      {entry.target_label}
                    </Link>
                  ) : (
                    <span className="break-all font-medium">{entry.target_label}</span>
                  )
                ) : (
                  <span className="text-app-subtle">—</span>
                )}
                {showDeletedBadge && <Badge tone="danger">已删除</Badge>}
              </span>
            }
          />
          <DetailInfoItem
            label="目标 ID"
            value={
              entry.target_id ? (
                linkTo ? (
                  <Link className="break-all font-mono text-xs text-app-primary hover:underline" to={linkTo} onClick={onClose}>
                    {entry.target_id}
                  </Link>
                ) : (
                  <span className="break-all">{entry.target_id}</span>
                )
              ) : (
                "—"
              )
            }
            mono={Boolean(entry.target_id)}
          />
          <DetailInfoItem label="请求 ID" value={<span className="break-all">{entry.request_id || "—"}</span>} mono />
          <DetailInfoItem label="来源地址" value={<span className="break-all">{entry.remote_addr || "—"}</span>} mono />
          <DetailInfoItem label="审计记录 ID" value={<span className="break-all">{entry.id}</span>} mono />
          <DetailInfoItem label="记录时间" value={formatDateTime(entry.created_at)} />
        </dl>

        {error && <p role="alert" className="text-sm text-app-danger">加载详细信息失败：{error}</p>}
        {loading && <LoadingPanel label="加载详细信息" />}
        {!loading && details?.account && (
          <AccountSnapshotSection
            action={entry.action}
            account={details.account}
            updatedFields={details.updated_fields}
            errorCode={details.error_code}
            errorMessage={details.error_message}
          />
        )}
        {!loading && details?.targets && details.targets.length > 0 && (
          <BatchTargetsSection details={details} />
        )}
        {!loading && details?.files && details.files.length > 0 && (
          <LibraryFilesSection details={details} />
        )}
      </div>
    </Dialog>
  );
}
