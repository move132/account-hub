import { Badge, TooltipText } from "@/components/ui";
import { accountStatusLabel, accountStatusTone, checkStateLabel, checkStateTone } from "@/lib/status";

export function formatAccountError(errorMessage?: string, errorCode?: string) {
  const message = errorMessage?.trim();
  const code = errorCode?.trim();
  if (message && code && !message.includes(code)) return `${message} (${code})`;
  return message || code || "";
}

export function AccountStatusBadges({
  status,
  checkState,
  lastErrorMessage,
  lastErrorCode,
}: {
  status: string;
  checkState: string;
  lastErrorMessage?: string;
  lastErrorCode?: string;
}) {
  const errorText = formatAccountError(lastErrorMessage, lastErrorCode);
  const checkFailed = checkState === "invalid" || checkState === "error";

  return (
    <div className="flex flex-wrap gap-1">
      <Badge tone={accountStatusTone(status)}>{accountStatusLabel(status)}</Badge>
      {errorText && checkFailed ? (
        <TooltipText label={errorText}>
          <Badge tone={checkStateTone(checkState)} className="cursor-help">
            {checkStateLabel(checkState)}
          </Badge>
        </TooltipText>
      ) : (
        <Badge tone={checkStateTone(checkState)}>{checkStateLabel(checkState)}</Badge>
      )}
      {errorText && !checkFailed ? (
        <TooltipText label={errorText}>
          <Badge tone="warning" className="cursor-help">
            最近异常
          </Badge>
        </TooltipText>
      ) : null}
    </div>
  );
}
