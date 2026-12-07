-- A saved refresh can resume its profile check only against these credentials.
ALTER TABLE token_refresh_attempts ADD COLUMN resume_credential_version INTEGER NOT NULL DEFAULT 0;
