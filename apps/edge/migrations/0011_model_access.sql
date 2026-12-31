-- Questions paid for by a couple instead of by whoever asks. Money is in millionths of a dollar. No questions or answers are kept.
CREATE TABLE ai_allowances (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id), status TEXT NOT NULL CHECK (status IN ('on','off')), roles TEXT NOT NULL, budget INTEGER NOT NULL, spent INTEGER NOT NULL DEFAULT 0, held INTEGER NOT NULL DEFAULT 0,
  told INTEGER NOT NULL DEFAULT 0, expires_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
-- Set aside before a call, and swapped for the real cost after it. One that is never settled counts in full.
CREATE TABLE ai_holds (tenant_id TEXT NOT NULL REFERENCES tenants(id), id TEXT NOT NULL, amount INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY (tenant_id, id));
CREATE TABLE ai_use (tenant_id TEXT NOT NULL REFERENCES tenants(id), day TEXT NOT NULL, role TEXT NOT NULL, task TEXT NOT NULL, model TEXT NOT NULL, calls INTEGER NOT NULL DEFAULT 0, refused INTEGER NOT NULL DEFAULT 0, assumed INTEGER NOT NULL DEFAULT 0, input INTEGER NOT NULL DEFAULT 0, output INTEGER NOT NULL DEFAULT 0, cost INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (tenant_id, day, role, task, model));
-- Every wedding together. It outlives a deleted wedding, so deleting one never frees money that was spent.
CREATE TABLE ai_total (id INTEGER PRIMARY KEY CHECK (id = 1), spent INTEGER NOT NULL DEFAULT 0, held INTEGER NOT NULL DEFAULT 0, stopped INTEGER NOT NULL DEFAULT 0);
INSERT INTO ai_total (id) VALUES (1);
