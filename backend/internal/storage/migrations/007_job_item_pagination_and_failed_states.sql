-- For each job this index visits items in their original rowid order.
CREATE INDEX IF NOT EXISTS idx_job_items_job_id ON job_items(job_id);

UPDATE jobs SET state = 'failed'
WHERE state = 'partially_succeeded' AND cancel_requested = 0
  AND pending = 0 AND running = 0 AND succeeded = 0 AND failed > 0;
