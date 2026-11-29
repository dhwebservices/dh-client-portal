-- One platform (Nov 2026): passwords, roles, website content, enquiries.
-- Additive only: preview branches share this database with production.

-- Clients: branded sign-in link, which editor blueprint, and the site kit link.
ALTER TABLE clients ADD COLUMN slug TEXT;
ALTER TABLE clients ADD COLUMN blueprint TEXT;
ALTER TABLE clients ADD COLUMN site_origin TEXT;       -- e.g. https://rctpride-preview.pages.dev
ALTER TABLE clients ADD COLUMN site_secret_hash TEXT;  -- sha256 of the site kit secret
CREATE UNIQUE INDEX IF NOT EXISTS clients_slug ON clients(slug);

-- People: a role inside their business. limited = only the website sections listed.
ALTER TABLE people ADD COLUMN role TEXT NOT NULL DEFAULT 'admin';
ALTER TABLE people ADD COLUMN sections TEXT;            -- JSON list, for limited
ALTER TABLE people ADD COLUMN status TEXT NOT NULL DEFAULT 'active';   -- active | blocked

CREATE TABLE IF NOT EXISTS passwords (
  email TEXT PRIMARY KEY,
  hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  iterations INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Single-use set-password links: invite (7 days) or reset (2 hours).
CREATE TABLE IF NOT EXISTS pw_tokens (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  kind TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pw_tokens_email ON pw_tokens(email);

-- Wrong-password counters per email (em:), connection (ip:) and reset form (fg:).
CREATE TABLE IF NOT EXISTS login_fails (
  k TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  since INTEGER NOT NULL
);

-- Website content: one JSON value per collection (events, posts...).
CREATE TABLE IF NOT EXISTS site_content (
  client_id TEXT NOT NULL,
  coll TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT,
  PRIMARY KEY (client_id, coll)
);

-- The value before each save, for undo. The last 30 per collection are kept.
CREATE TABLE IF NOT EXISTS site_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id TEXT NOT NULL,
  coll TEXT NOT NULL,
  value TEXT,
  created_at INTEGER NOT NULL,
  created_by TEXT
);
CREATE INDEX IF NOT EXISTS site_versions_coll ON site_versions(client_id, coll, id);

-- Photos uploaded in the editor, in 1 MB chunks (R2 isn't enabled).
CREATE TABLE IF NOT EXISTS site_photos (
  key TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  type TEXT NOT NULL,
  size INTEGER NOT NULL,
  chunks INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  created_by TEXT
);
CREATE TABLE IF NOT EXISTS site_photo_chunks (
  key TEXT NOT NULL,
  idx INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (key, idx)
);

-- Form entries from the client's website.
CREATE TABLE IF NOT EXISTS enquiries (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  form TEXT NOT NULL,
  fields TEXT NOT NULL,
  email TEXT,
  name TEXT,
  status TEXT NOT NULL DEFAULT 'new',   -- new | replied | done
  note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER
);
CREATE INDEX IF NOT EXISTS enquiries_client ON enquiries(client_id, created_at);
