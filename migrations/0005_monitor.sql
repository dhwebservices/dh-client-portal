-- Site monitor (monitor/ worker): failures in a row, whether we've told
-- ourselves it's down, and the domain's expiry date.
CREATE TABLE IF NOT EXISTS monitor (
  client_id TEXT PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
  fails INTEGER NOT NULL DEFAULT 0,
  down_since INTEGER,
  alerted INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  domain TEXT,
  domain_expires TEXT,          -- YYYY-MM-DD
  domain_checked_at INTEGER,
  domain_alerted_at INTEGER
);

-- When the monitor last ran, so outside callers can't make it run more than
-- every 4 minutes.
CREATE TABLE IF NOT EXISTS monitor_runs (id INTEGER PRIMARY KEY CHECK (id = 1), at INTEGER NOT NULL);
