-- Wave 3: Performance monitoring (APM / Distributed Tracing), Continuous Profiling, Cron Monitors, and Uptime Monitoring
CREATE TABLE IF NOT EXISTS perf_transactions (
  id VARCHAR(64) PRIMARY KEY,
  project_id VARCHAR(128) NOT NULL,
  trace_id VARCHAR(64) NOT NULL,
  span_id VARCHAR(64) NOT NULL,
  parent_span_id VARCHAR(64),
  name VARCHAR(255) NOT NULL,
  op VARCHAR(64) NOT NULL DEFAULT 'http.server',
  status VARCHAR(32) NOT NULL DEFAULT 'ok',
  duration_ms DOUBLE PRECISION NOT NULL DEFAULT 0,
  environment VARCHAR(64) NOT NULL DEFAULT 'production',
  release VARCHAR(128),
  url TEXT,
  http_method VARCHAR(16),
  http_status INTEGER,
  user_id VARCHAR(128),
  lcp_ms DOUBLE PRECISION,
  inp_ms DOUBLE PRECISION,
  cls DOUBLE PRECISION,
  fcp_ms DOUBLE PRECISION,
  ttfb_ms DOUBLE PRECISION,
  tags_json JSONB,
  measurements_json JSONB,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_perf_tx_project_ts ON perf_transactions (project_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_perf_tx_trace ON perf_transactions (project_id, trace_id);
CREATE INDEX IF NOT EXISTS idx_perf_tx_name ON perf_transactions (project_id, name);

CREATE TABLE IF NOT EXISTS perf_spans (
  id VARCHAR(64) PRIMARY KEY,
  transaction_id VARCHAR(64) NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  trace_id VARCHAR(64) NOT NULL,
  span_id VARCHAR(64) NOT NULL,
  parent_span_id VARCHAR(64),
  op VARCHAR(64) NOT NULL DEFAULT 'function',
  description TEXT,
  status VARCHAR(32) NOT NULL DEFAULT 'ok',
  start_offset_ms DOUBLE PRECISION NOT NULL DEFAULT 0,
  duration_ms DOUBLE PRECISION NOT NULL DEFAULT 0,
  data_json JSONB
);
CREATE INDEX IF NOT EXISTS idx_perf_spans_tx ON perf_spans (transaction_id);
CREATE INDEX IF NOT EXISTS idx_perf_spans_trace ON perf_spans (project_id, trace_id);

CREATE TABLE IF NOT EXISTS perf_profiles (
  id VARCHAR(64) PRIMARY KEY,
  project_id VARCHAR(128) NOT NULL,
  transaction_id VARCHAR(64),
  trace_id VARCHAR(64),
  platform VARCHAR(32),
  duration_ms DOUBLE PRECISION NOT NULL DEFAULT 0,
  sample_count INTEGER NOT NULL DEFAULT 0,
  flamegraph_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_perf_profiles_project ON perf_profiles (project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_perf_profiles_trace ON perf_profiles (project_id, trace_id);

CREATE TABLE IF NOT EXISTS cron_monitors (
  id VARCHAR(64) PRIMARY KEY,
  project_id VARCHAR(128) NOT NULL,
  slug VARCHAR(128) NOT NULL,
  name VARCHAR(160) NOT NULL,
  schedule VARCHAR(128) NOT NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
  checkin_margin_min INTEGER NOT NULL DEFAULT 5,
  max_runtime_min INTEGER NOT NULL DEFAULT 30,
  status VARCHAR(32) NOT NULL DEFAULT 'waiting',
  last_checkin_at TIMESTAMPTZ,
  next_expected_at TIMESTAMPTZ,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, slug)
);
CREATE INDEX IF NOT EXISTS idx_cron_monitors_project ON cron_monitors (project_id, enabled);

CREATE TABLE IF NOT EXISTS cron_checkins (
  id VARCHAR(64) PRIMARY KEY,
  monitor_id VARCHAR(64) NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  status VARCHAR(32) NOT NULL,
  duration_ms DOUBLE PRECISION,
  environment VARCHAR(64) NOT NULL DEFAULT 'production',
  payload_json JSONB,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_cron_checkins_monitor ON cron_checkins (monitor_id, started_at DESC);

CREATE TABLE IF NOT EXISTS uptime_monitors (
  id VARCHAR(64) PRIMARY KEY,
  project_id VARCHAR(128) NOT NULL,
  name VARCHAR(160) NOT NULL,
  url TEXT NOT NULL,
  method VARCHAR(16) NOT NULL DEFAULT 'GET',
  expected_status INTEGER NOT NULL DEFAULT 200,
  expected_body VARCHAR(255),
  interval_sec INTEGER NOT NULL DEFAULT 60,
  timeout_ms INTEGER NOT NULL DEFAULT 10000,
  status VARCHAR(32) NOT NULL DEFAULT 'unknown',
  last_status_code INTEGER,
  last_latency_ms DOUBLE PRECISION,
  last_checked_at TIMESTAMPTZ,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_uptime_monitors_project ON uptime_monitors (project_id, enabled);

CREATE TABLE IF NOT EXISTS uptime_checks (
  id VARCHAR(64) PRIMARY KEY,
  monitor_id VARCHAR(64) NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  ok BOOLEAN NOT NULL,
  status_code INTEGER,
  latency_ms DOUBLE PRECISION NOT NULL DEFAULT 0,
  error TEXT,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_uptime_checks_monitor ON uptime_checks (monitor_id, checked_at DESC);
