-- Attempt history is paginated with ORDER BY started_at DESC, id DESC. The old
-- indexes only covered started_at, so every page needed a temporary sort. The
-- new indexes are strict prefixes that still serve the same predicates, which
-- makes the old ones redundant on a table written to by every scheduled refresh.
CREATE INDEX IF NOT EXISTS idx_token_attempts_token_started_id ON token_refresh_attempts(token_id, started_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_dreamina_attempts_account_started_id ON dreamina_refresh_attempts(account_id, started_at DESC, id DESC);
DROP INDEX IF EXISTS idx_token_attempts_token_started;
DROP INDEX IF EXISTS idx_dreamina_attempts_account_started;
