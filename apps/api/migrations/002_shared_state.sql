CREATE TABLE files (name text PRIMARY KEY, data bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE rate_limits (key text PRIMARY KEY, hits int NOT NULL, reset_at timestamptz NOT NULL);
