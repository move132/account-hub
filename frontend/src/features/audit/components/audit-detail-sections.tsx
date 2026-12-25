import { DetailInfoItem, formatAccountError } from "@/components/shared";
import { Badge } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import {
  accountStatusLabel,
  accountStatusTone,
  checkStateLabel,
  checkStateTone,
  resultStatusLabel,
  resultStatusTone,
} from "@/lib/status";
import type { AuditAccountSnapshot, AuditDetails } from "../api";

const updatedFieldLabels: Record<string, string> = {
  name: "名称",
  email: "邮箱",
  access_token: "Access Token",
  session_token: "Session Token",
  access_expires_at: "Access Token 过期时间",
  password: "密码",
  session_id: "Session ID",
  session_expires_at: "Session 过期时间",
  status: "状态",
  note: "标注",
};

export function AccountSnapshotSection({
  action,
  account,
  updatedFields,
  errorCode,
  errorMessage,
}: {
  action: string;
  account: AuditAccountSnapshot;
  updatedFields?: string[];
  errorCode?: string;
  errorMessage?: string;
}) {
  const title = action.endsWith("_delete") ? "已删除账号快照" : "账号信息快照";
  const lastError = formatAccountError(account.last_error_message, account.last_error_code);
  const opError = formatAccountError(errorMessage, errorCode);
  return (
    <section className="rounded-lg border border-app-border bg-app-muted/35 p-3.5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-app-foreground">{title}</h3>
        {updatedFields && updatedFields.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-xs text-app-subtle">变更字段：</span>
            {updatedFields.map((field) => (
              <Badge key={field} tone="neutral">{updatedFieldLabels[field] || field}</Badge>
            ))}
          </div>
        )}
      </div>
      <dl className="grid gap-x-5 gap-y-3 text-sm sm:grid-cols-2">
        {account.email && <DetailInfoItem label="邮箱" value={<span className="break-all">{account.email}</span>} />}
        {account.name && <DetailInfoItem label="名称" value={<span className="break-all">{account.name}</span>} />}
        {account.id && <DetailInfoItem label="账号 ID" value={<span className="break-all">{account.id}</span>} mono />}
        {account.status && (
          <DetailInfoItem
            label="状态"
            value={<Badge tone={accountStatusTone(account.status)}>{accountStatusLabel(account.status)}</Badge>}
          />
        )}
        {account.check_state && (
          <DetailInfoItem
            label="检查结果"
            value={<Badge tone={checkStateTone(account.check_state)}>{checkStateLabel(account.check_state)}</Badge>}
          />
        )}
        {account.access_token_masked && <DetailInfoItem label="Access Token" value={account.access_token_masked} mono />}
        {account.session_token_masked && <DetailInfoItem label="Session Token" value={account.session_token_masked} mono />}
        {account.session_id_masked && <DetailInfoItem label="Session ID" value={account.session_id_masked} mono />}
        {account.credit_balance && <DetailInfoItem label="积分余额" value={account.credit_balance} />}
        {account.access_expires_at && <DetailInfoItem label="Access Token 过期" value={formatDateTime(account.access_expires_at)} />}
        {account.session_expires_at && <DetailInfoItem label="Session 过期" value={formatDateTime(account.session_expires_at)} />}
        {Boolean(account.last_checked_at) && <DetailInfoItem label="最后检查" value={formatDateTime(account.last_checked_at)} />}
        {Boolean(account.last_refreshed_at) && <DetailInfoItem label="最后刷新" value={formatDateTime(account.last_refreshed_at)} />}
        {Boolean(account.created_at) && <DetailInfoItem label="创建时间" value={formatDateTime(account.created_at)} />}
        {account.note && <DetailInfoItem className="sm:col-span-2" label="标注" value={<span className="break-words">{account.note}</span>} />}
        {opError && (
          <DetailInfoItem className="sm:col-span-2" label="本次操作错误" value={<span className="break-words text-app-danger">{opError}</span>} />
        )}
        {lastError && lastError !== opError && (
          <DetailInfoItem className="sm:col-span-2" label="账号最近错误" value={<span className="break-words text-app-danger">{lastError}</span>} />
        )}
      </dl>
    </section>
  );
}

export function BatchTargetsSection({ details }: { details: AuditDetails }) {
  const targets = details.targets ?? [];
  const total = typeof details.total === "number" ? details.total : targets.length;
  return (
    <section className="grid gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-app-foreground">
          涉及账号（共 {total} 个{details.truncated ? `，仅展示前 ${targets.length} 个` : ""}）
        </h3>
        {details.state && (
          <div className="flex items-center gap-2 text-xs">
            <Badge tone={resultStatusTone(details.state)}>{resultStatusLabel(details.state)}</Badge>
            {typeof details.succeeded === "number" && <span className="text-app-success">成功 {details.succeeded}</span>}
            {typeof details.failed === "number" && <span className="text-app-danger">失败 {details.failed}</span>}
          </div>
        )}
      </div>
      <div className="max-h-72 divide-y divide-app-border overflow-auto rounded-lg border border-app-border">
        {targets.map((item, index) => (
          <div
            key={`${item.id || item.label}-${index}`}
            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
          >
            <div className="min-w-0 flex-1">
              <p className="break-all font-medium text-app-foreground">{item.label || item.id || "—"}</p>
              {item.id && item.id !== item.label && (
                <p className="mt-0.5 break-all font-mono text-[11px] text-app-subtle">{item.id}</p>
              )}
              {item.error_message && (
                <p className="mt-0.5 break-words text-app-danger">{item.error_message}</p>
              )}
            </div>
            {item.state && (
              <Badge tone={resultStatusTone(item.state)}>{resultStatusLabel(item.state)}</Badge>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

export function LibraryFilesSection({ details }: { details: AuditDetails }) {
  const files = details.files ?? [];
  return (
    <section className="grid gap-2">
      <h3 className="text-xs font-semibold text-app-foreground">
        涉及图片（共 {files.length} 个）
      </h3>
      <div className="max-h-56 divide-y divide-app-border overflow-auto rounded-lg border border-app-border">
        {files.map((name, index) => (
          <div key={`${name}-${index}`} className="break-all px-3 py-2 font-mono text-xs text-app-foreground">
            {name}
          </div>
        ))}
      </div>
    </section>
  );
}
