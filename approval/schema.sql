CREATE TABLE IF NOT EXISTS access (
 id TEXT PRIMARY KEY, receipt TEXT NOT NULL UNIQUE, birthday TEXT,
 status TEXT NOT NULL CHECK (status IN ('pending','approved','revoked')),
 created INTEGER NOT NULL, revision TEXT NOT NULL DEFAULT '', progress TEXT
);
CREATE TABLE IF NOT EXISTS exam (id TEXT PRIMARY KEY, json TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS status_created ON access(status, created);
CREATE TABLE IF NOT EXISTS throttle (key TEXT PRIMARY KEY, count INTEGER NOT NULL);
