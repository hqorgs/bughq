-- qb:generated
-- Per-project inbound filters, custom grouping/fingerprint rules, server-side PII scrubbing, and spike protection
ALTER TABLE projects ADD COLUMN IF NOT EXISTS ingest_rules JSONB;
