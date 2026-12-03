import { Badge, Card, CardHeader } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { operationLabel, resultStatusLabel, type StatusTone } from "@/lib/status";

export interface AttemptRecord {
  id: string;
  operation: string;
  status: string;
  error_code?: string;
  error_message?: string;
  started_at: number;
}

export function AttemptHistoryCard({
  attempts,
  emptyErrorPlaceholder = "—",
  resolveBadge,
}: {
  attempts: AttemptRecord[];
  emptyErrorPlaceholder?: string;
  resolveBadge?: (attempt: AttemptRecord) => { tone: StatusTone; label: string } | null;
}) {
  return (
    <Card className="mt-4">
      <CardHeader title="执行记录" />
      <div className="divide-y divide-app-border">
        {attempts.length ? (
          attempts.map((attempt) => {
            const custom = resolveBadge?.(attempt);
            const tone: StatusTone = custom?.tone ?? (attempt.status === "succeeded" ? "success" : "danger");
            const label = custom?.label ?? resultStatusLabel(attempt.status);
            return (
              <div key={attempt.id} className="grid gap-2 px-4 py-3 sm:grid-cols-[140px_120px_1fr_180px]">
                <span>{operationLabel(attempt.operation)}</span>
                <Badge tone={tone}>{label}</Badge>
                <span className="text-sm text-app-subtle">{attempt.error_message || emptyErrorPlaceholder}</span>
                <span className="text-xs text-app-subtle">{formatDateTime(attempt.started_at)}</span>
              </div>
            );
          })
        ) : (
          <p className="p-4 text-app-subtle">暂无执行记录</p>
        )}
      </div>
    </Card>
  );
}
