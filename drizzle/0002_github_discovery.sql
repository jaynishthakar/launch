CREATE TABLE github_sources (
 id TEXT PRIMARY KEY NOT NULL,
 state TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE github_source_jobs (
 source_id TEXT NOT NULL,
 job_key TEXT NOT NULL,
 payload TEXT NOT NULL,
 first_seen_at TEXT NOT NULL,
 last_seen_at TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 1,
 PRIMARY KEY(source_id,job_key)
);
--> statement-breakpoint
CREATE INDEX github_active_jobs ON github_source_jobs(active,job_key);
--> statement-breakpoint
CREATE TABLE github_sync (
 id TEXT PRIMARY KEY NOT NULL,
 state TEXT NOT NULL,
 lease_until INTEGER NOT NULL DEFAULT 0
);
