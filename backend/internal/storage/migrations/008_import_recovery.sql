-- Keep the result for exactly the lifetime of its job item. Deleting the
-- account or rotating its credentials must not make the import runnable again.
ALTER TABLE job_items ADD COLUMN import_account_id TEXT;

-- Cover completion, failure, explicit cancellation and cancellation at startup.
-- Interrupted items returning to the queue still need their original payload.
CREATE TRIGGER clear_finished_import_input AFTER UPDATE OF state ON job_items
WHEN NEW.state IN ('succeeded','failed','cancelled') AND NEW.payload_json <> '{}'
    AND EXISTS (SELECT 1 FROM jobs WHERE id=NEW.job_id AND action='import')
BEGIN
    UPDATE job_items SET payload_json='{}' WHERE id=NEW.id;
END;

-- A job's origin survives account deletion and never depends on an import payload.
ALTER TABLE jobs ADD COLUMN trigger_kind TEXT NOT NULL DEFAULT 'auto'
    CHECK (trigger_kind IN ('auto','manual','api'));

UPDATE jobs SET trigger_kind = CASE
    WHEN total=1 AND EXISTS (
        SELECT 1 FROM job_items i WHERE i.job_id=jobs.id
        AND CASE WHEN json_valid(i.payload_json)
                 THEN trim(coalesce(json_extract(i.payload_json, '$.api_key_id'), '')) <> ''
                 ELSE 0 END
    ) THEN 'api'
    WHEN created_by IS NOT NULL THEN 'manual'
    ELSE 'auto'
END;

-- Deleting history discards the response, but a retry must not run the command
-- again before the key expires. Both explicit and age-based deletion use this.
CREATE TRIGGER retire_job_receipt AFTER DELETE ON jobs
BEGIN
    UPDATE idempotency_keys
       SET state='deleted', status_code=410, response_body='', response_headers='{}',
           resource_id='', resource_type='', owner_token='', lease_expires_at=0
     WHERE resource_type='job' AND resource_id=OLD.id;
END;
