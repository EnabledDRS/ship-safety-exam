CREATE TABLE IF NOT EXISTS birthday_login (token_hash TEXT PRIMARY KEY, access_id TEXT NOT NULL UNIQUE REFERENCES access(id));
