-- What our four demo businesses announced. for_ref limits a demonstration change to one event.
CREATE TABLE vendor_notices (partner TEXT NOT NULL, version INTEGER NOT NULL, at TEXT NOT NULL, for_ref TEXT, subject TEXT NOT NULL, change TEXT NOT NULL, PRIMARY KEY (partner, version));
CREATE INDEX vendor_notices_subject ON vendor_notices(partner, subject, version);

-- One row for each public feed, however many weddings watch it. A private one belongs to one wedding.
CREATE TABLE feeds (
  id TEXT PRIMARY KEY, scope TEXT NOT NULL, url TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('feed','site','service')), version INTEGER NOT NULL DEFAULT 0, etag TEXT, digest TEXT,
  quiet INTEGER NOT NULL DEFAULT 0, fails INTEGER NOT NULL DEFAULT 0, problem TEXT, checked_at TEXT, next_at TEXT NOT NULL, UNIQUE (scope, url)
);
CREATE INDEX feeds_due ON feeds(next_at);

-- A business's change that matters to this wedding. One that does not matter is never stored.
CREATE TABLE vendor_changes (
  tenant_id TEXT NOT NULL REFERENCES tenants(id), id TEXT NOT NULL, vendor_key TEXT NOT NULL, version INTEGER NOT NULL, subject TEXT NOT NULL, change TEXT NOT NULL,
  via TEXT NOT NULL CHECK (via IN ('notice','check')), status TEXT NOT NULL CHECK (status IN ('open','applied','dismissed','replaced')), at TEXT NOT NULL, decided_at TEXT, PRIMARY KEY (tenant_id, id)
);

-- Time-limited help with pick-ups, and what the helper reported.
CREATE TABLE passes (
  tenant_id TEXT NOT NULL REFERENCES tenants(id), id TEXT NOT NULL, name TEXT NOT NULL, trips TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, revoked_at TEXT, created_at TEXT NOT NULL, PRIMARY KEY (tenant_id, id)
);
CREATE TABLE pickup_log (tenant_id TEXT NOT NULL REFERENCES tenants(id), trip TEXT NOT NULL, status TEXT NOT NULL, late INTEGER NOT NULL DEFAULT 0, who TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (tenant_id, trip));

-- Sessions gain the role "helper". SQLite cannot alter a CHECK, so the table is copied.
CREATE TABLE sessions_new (
  token_hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id), label TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('couple','guest','delegate','vendor','helper')), subject TEXT, expires_at TEXT NOT NULL, account_id TEXT, created_at TEXT
);
INSERT INTO sessions_new (token_hash, tenant_id, label, role, subject, expires_at, account_id, created_at) SELECT token_hash, tenant_id, label, role, subject, expires_at, account_id, created_at FROM sessions;
DROP TABLE sessions;
ALTER TABLE sessions_new RENAME TO sessions;
