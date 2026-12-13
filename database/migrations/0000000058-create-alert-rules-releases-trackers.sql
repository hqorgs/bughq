-- Wave 2: Configurable alert rules, server-side releases/commits/deploys, and two-way issue tracker links
CREATE TABLE IF NOT EXISTS alert_rules (
  id VARCHAR(64) PRIMARY KEY,
  project_id VARCHAR(128) NOT NULL,
  name VARCHAR(160) NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  trigger_type VARCHAR(48) NOT NULL,
  threshold_count DOUBLE PRECISION NOT NULL DEFAULT 1,
  window_minutes INTEGER NOT NULL DEFAULT 5,
  environment VARCHAR(64),
  level VARCHAR(32),
  tag_filter VARCHAR(160),
  cooldown_minutes INTEGER NOT NULL DEFAULT 30,
  last_triggered_at TIMESTAMPTZ,
  actions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_alert_rules_project ON alert_rules (project_id, enabled);

CREATE TABLE IF NOT EXISTS alert_deliveries (
  id VARCHAR(64) PRIMARY KEY,
  rule_id VARCHAR(64) NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  issue_id VARCHAR(64),
  channel VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL,
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_alert_deliveries_project ON alert_deliveries (project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS releases (
  id VARCHAR(64) PRIMARY KEY,
  project_id VARCHAR(128) NOT NULL,
  version VARCHAR(128) NOT NULL,
  ref VARCHAR(128),
  url TEXT,
  date_released TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, version)
);
CREATE INDEX IF NOT EXISTS idx_releases_project ON releases (project_id, date_released DESC);

CREATE TABLE IF NOT EXISTS release_commits (
  id VARCHAR(64) PRIMARY KEY,
  release_id VARCHAR(64) NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  sha VARCHAR(64) NOT NULL,
  author_name VARCHAR(160),
  author_email VARCHAR(255),
  message TEXT NOT NULL,
  files_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  committed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_release_commits_release ON release_commits (release_id, committed_at DESC);
CREATE INDEX IF NOT EXISTS idx_release_commits_project ON release_commits (project_id, committed_at DESC);

CREATE TABLE IF NOT EXISTS release_deploys (
  id VARCHAR(64) PRIMARY KEY,
  release_id VARCHAR(64) NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  environment VARCHAR(64) NOT NULL,
  name VARCHAR(160),
  url TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_release_deploys_project ON release_deploys (project_id, finished_at DESC);

CREATE TABLE IF NOT EXISTS issue_external_links (
  id VARCHAR(64) PRIMARY KEY,
  issue_id VARCHAR(64) NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  provider VARCHAR(32) NOT NULL,
  external_id VARCHAR(128) NOT NULL,
  external_key VARCHAR(128),
  external_url TEXT,
  status VARCHAR(32) NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_issue_links_issue ON issue_external_links (issue_id);
CREATE INDEX IF NOT EXISTS idx_issue_links_external ON issue_external_links (provider, external_id);
