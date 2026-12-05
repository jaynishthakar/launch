CREATE TABLE device_sessions (
 token_hash TEXT PRIMARY KEY NOT NULL,
 owner TEXT NOT NULL,
 email TEXT NOT NULL,
 key_fingerprint TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL
);
CREATE INDEX device_session_expiry ON device_sessions(expires_at);
