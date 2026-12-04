CREATE TABLE application_state (
  owner TEXT PRIMARY KEY NOT NULL,
  document TEXT NOT NULL,
  revision INTEGER DEFAULT 0 NOT NULL
);
