-- qb:generated
-- Issue workflow: assignment, priority, resolve-in-release, merging, comments, activity log, CODEOWNERS rules, and saved searches
ALTER TABLE issues ADD COLUMN IF NOT EXISTS assignee_email VARCHAR(255);
ALTER TABLE issues ADD COLUMN IF NOT EXISTS priority VARCHAR(16) NOT NULL DEFAULT 'medium';
ALTER TABLE issues ADD COLUMN IF NOT EXISTS resolved_in_release VARCHAR(128);
ALTER TABLE issues ADD COLUMN IF NOT EXISTS merged_into_issue_id VARCHAR(64);
ALTER TABLE issues ADD COLUMN IF NOT EXISTS substatus VARCHAR(32) NOT NULL DEFAULT 'ongoing';

CREATE INDEX IF NOT EXISTS idx_issues_project_assignee ON issues (project_id, assignee_email);
CREATE INDEX IF NOT EXISTS idx_issues_merged_into ON issues (merged_into_issue_id);

CREATE TABLE IF NOT EXISTS issue_comments (
  id VARCHAR(64) PRIMARY KEY,
  issue_id VARCHAR(64) NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  author_id INTEGER,
  author_email VARCHAR(255) NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_issue_comments_issue ON issue_comments (issue_id, created_at ASC);

CREATE TABLE IF NOT EXISTS issue_activities (
  id VARCHAR(64) PRIMARY KEY,
  issue_id VARCHAR(64) NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  actor_id INTEGER,
  actor_email VARCHAR(255),
  type VARCHAR(64) NOT NULL,
  data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_issue_activities_issue ON issue_activities (issue_id, created_at DESC);

CREATE TABLE IF NOT EXISTS project_ownership_rules (
  id VARCHAR(64) PRIMARY KEY,
  project_id VARCHAR(128) NOT NULL,
  matcher_type VARCHAR(32) NOT NULL DEFAULT 'path',
  pattern VARCHAR(255) NOT NULL,
  owner_email VARCHAR(255) NOT NULL,
  priority INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ownership_rules_project ON project_ownership_rules (project_id, priority DESC);

CREATE TABLE IF NOT EXISTS issue_saved_searches (
  id VARCHAR(64) PRIMARY KEY,
  project_id VARCHAR(128) NOT NULL,
  user_id INTEGER,
  name VARCHAR(128) NOT NULL,
  query TEXT NOT NULL,
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_saved_searches_project ON issue_saved_searches (project_id, is_pinned DESC, created_at DESC);
