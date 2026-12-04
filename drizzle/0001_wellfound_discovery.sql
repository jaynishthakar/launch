CREATE TABLE wellfound_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  payload TEXT NOT NULL,
  posted_at TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE wellfound_sync (
  id TEXT PRIMARY KEY NOT NULL,
  state TEXT NOT NULL,
  lease_until INTEGER DEFAULT 0 NOT NULL
);
