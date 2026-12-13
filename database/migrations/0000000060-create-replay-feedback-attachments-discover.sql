-- Wave 4: Session Replay, User Feedback, Event Attachments, and Custom Dashboards / Discover
CREATE TABLE IF NOT EXISTS session_replays (
  id VARCHAR(64) PRIMARY KEY,
  project_id VARCHAR(128) NOT NULL,
  session_id VARCHAR(128) NOT NULL,
  issue_id VARCHAR(64),
  url TEXT,
  environment VARCHAR(64) NOT NULL DEFAULT 'production',
  release VARCHAR(128),
  browser VARCHAR(128),
  os VARCHAR(128),
  user_id VARCHAR(128),
  duration_ms DOUBLE PRECISION NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  click_count INTEGER NOT NULL DEFAULT 0,
  dead_clicks INTEGER NOT NULL DEFAULT 0,
  rage_clicks INTEGER NOT NULL DEFAULT 0,
  segment_count INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, session_id)
);
CREATE INDEX IF NOT EXISTS idx_replays_project ON session_replays (project_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_replays_issue ON session_replays (issue_id);

CREATE TABLE IF NOT EXISTS replay_segments (
  id VARCHAR(64) PRIMARY KEY,
  replay_id VARCHAR(64) NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  segment_index INTEGER NOT NULL DEFAULT 0,
  storage_key TEXT,
  payload_json JSONB,
  byte_size INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_replay_segments_replay ON replay_segments (replay_id, segment_index ASC);

CREATE TABLE IF NOT EXISTS user_feedback (
  id VARCHAR(64) PRIMARY KEY,
  project_id VARCHAR(128) NOT NULL,
  issue_id VARCHAR(64),
  event_id VARCHAR(64),
  name VARCHAR(160),
  email VARCHAR(255),
  message TEXT NOT NULL,
  url TEXT,
  screenshot_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_feedback_project ON user_feedback (project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_feedback_issue ON user_feedback (issue_id);

CREATE TABLE IF NOT EXISTS event_attachments (
  id VARCHAR(64) PRIMARY KEY,
  project_id VARCHAR(128) NOT NULL,
  issue_id VARCHAR(64),
  event_id VARCHAR(64) NOT NULL,
  filename VARCHAR(255) NOT NULL,
  content_type VARCHAR(128) NOT NULL DEFAULT 'application/octet-stream',
  byte_size INTEGER NOT NULL DEFAULT 0,
  storage_key TEXT NOT NULL,
  sha256 VARCHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_event_attachments_event ON event_attachments (event_id);
CREATE INDEX IF NOT EXISTS idx_event_attachments_issue ON event_attachments (issue_id);

CREATE TABLE IF NOT EXISTS custom_dashboards (
  id VARCHAR(64) PRIMARY KEY,
  project_id VARCHAR(128) NOT NULL,
  user_id INTEGER,
  title VARCHAR(160) NOT NULL,
  description TEXT,
  widgets_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_custom_dashboards_project ON custom_dashboards (project_id, updated_at DESC);
