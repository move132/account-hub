-- Keep state as the leading key for recovery. Sleep calculations need the
-- earliest available_at for a particular (state, job_id), not the whole queue.
DROP INDEX IF EXISTS idx_job_items_available;
CREATE INDEX idx_job_items_state_job_due ON job_items(state, job_id, available_at);

-- Match the scheduler's NULL-as-zero eligibility test and creation order.
-- Retain the status prefix for the account lists.
DROP INDEX IF EXISTS idx_tokens_status_next_refresh;
DROP INDEX IF EXISTS idx_dreamina_status_next_refresh;
CREATE INDEX idx_tokens_due ON tokens(status, COALESCE(next_refresh_at, 0), created_at);
CREATE INDEX idx_dreamina_due ON dreamina_accounts(status, COALESCE(next_refresh_at, 0), created_at);
