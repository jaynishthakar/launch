CREATE TABLE agent_runs (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, objective TEXT NOT NULL,
 trigger_kind TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 steps INTEGER NOT NULL DEFAULT 0, api_calls INTEGER NOT NULL DEFAULT 0,
 tokens INTEGER NOT NULL DEFAULT 0, cost_microusd INTEGER NOT NULL DEFAULT 0,
 result TEXT, error TEXT, limits_json TEXT NOT NULL
);
CREATE INDEX agent_runs_owner ON agent_runs(owner,created_at DESC);
CREATE TABLE agent_steps (
 run_id TEXT NOT NULL, step_number INTEGER NOT NULL, tool TEXT NOT NULL,
 reason TEXT NOT NULL, status TEXT NOT NULL, started_at TEXT NOT NULL,
 completed_at TEXT, result TEXT, error TEXT, attempts INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(run_id,step_number)
);
CREATE TABLE network_policy (
 origin TEXT PRIMARY KEY, robots TEXT, checked_at INTEGER NOT NULL DEFAULT 0,
 robots_status INTEGER NOT NULL DEFAULT 0, next_request_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE request_limits (
 key TEXT PRIMARY KEY, window INTEGER NOT NULL, count INTEGER NOT NULL
);
CREATE TABLE account_connections (
 owner TEXT NOT NULL, provider TEXT NOT NULL, account_email TEXT NOT NULL,
 encrypted_token TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(owner,provider)
);
CREATE TABLE oauth_states (
 state_hash TEXT PRIMARY KEY, owner TEXT NOT NULL, verifier TEXT NOT NULL,
 expires_at INTEGER NOT NULL
);
CREATE TABLE daily_reports (
 owner TEXT NOT NULL, day TEXT NOT NULL, report TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(owner,day)
);
CREATE TABLE runtime_settings (
 key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL
);
