package refreshpolicy

import (
	"context"
	"errors"
	"time"

	"account-hub/pkg/upstream"
)

type scheduledKey struct{}

func WithScheduled(ctx context.Context) context.Context {
	return context.WithValue(ctx, scheduledKey{}, true)
}

func IsScheduled(ctx context.Context) bool {
	scheduled, _ := ctx.Value(scheduledKey{}).(bool)
	return scheduled
}

// A committed scheduled failure must be replayed if its job acknowledgement
// is lost. An interrupted upstream call can still be retried after restart.
func ReplayScheduledFailure(ctx context.Context, err error) bool {
	return IsScheduled(ctx) && err != nil && (ctx.Err() == nil || !errors.Is(err, context.Canceled))
}

// SkipReason is the user-visible reason a queued refresh is no longer due.
type SkipReason string

func (r SkipReason) Error() string { return string(r) }

func CheckEligibility(enabled bool, status string, nextRefreshAt *int64, now time.Time) error {
	switch {
	case !enabled:
		return SkipReason("自动刷新已关闭")
	case status != "enabled":
		return SkipReason("账号已禁用")
	case nextRefreshAt != nil && *nextRefreshAt > now.UnixMilli():
		return SkipReason("尚未到账号的下次刷新时间")
	default:
		return nil
	}
}

// NextDeadline separates the normal refresh cadence from transient failures.
// Callers supply their persisted deadline and failure count; retry delay is bounded at one hour.
func NextDeadline(ctx context.Context, previousDeadline *int64, consecutiveFailures int, now time.Time, normalInterval time.Duration, operationErr error) int64 {
	if operationErr == nil {
		return now.Add(max(normalInterval, time.Hour)).UnixMilli()
	}
	if ctx.Err() != nil {
		if previousDeadline != nil {
			return *previousDeadline
		}
		return 0
	}
	switch upstream.Code(operationErr) {
	case upstream.NetworkError, upstream.Timeout, upstream.Unavailable, upstream.RateLimited:
		failures := min(max(consecutiveFailures, 0), 4)
		delay := min(5*time.Minute*time.Duration(1<<failures), time.Hour)
		return now.Add(delay).UnixMilli()
	default:
		// Invalid credentials and protocol/challenge errors require user action or
		// provider recovery. Keep the normal interval rather than hot-looping.
		return now.Add(max(normalInterval, time.Hour)).UnixMilli()
	}
}
