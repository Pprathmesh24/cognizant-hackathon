-- One row per write, so a repeated request returns the first answer and never runs twice.
CREATE TABLE action_log (
  scope TEXT NOT NULL, request_key TEXT NOT NULL, action TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('started','done')),
  result TEXT, at TEXT NOT NULL, PRIMARY KEY (scope, request_key)
);

-- Dietary needs are counted. The word for each guest stays on that guest's own row.
ALTER TABLE guests ADD COLUMN diet TEXT;

-- Current facts: one value per key, with a version. The only source of truth for the wedding's details.
CREATE TABLE facts (
  tenant_id TEXT NOT NULL REFERENCES tenants(id), key TEXT NOT NULL, value TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL, PRIMARY KEY (tenant_id, key)
);
INSERT INTO facts (tenant_id, key, value, version, updated_at)
  SELECT w.tenant_id, p.key, CASE p.type WHEN 'text' THEN json_quote(p.value) ELSE p.value END, 1, w.rsvp_changed_at FROM weddings w, json_each(w.profile) p;
ALTER TABLE weddings DROP COLUMN profile;

-- What changed, from what, to what, why, by whom and from where. Rows are added, never edited,
-- except that forgetting something blanks its values.
CREATE TABLE changes (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id TEXT NOT NULL, key TEXT NOT NULL, old_value TEXT, new_value TEXT, reason TEXT,
  source TEXT NOT NULL, actor TEXT NOT NULL, at TEXT NOT NULL, forgotten_at TEXT
);
CREATE INDEX changes_tenant ON changes(tenant_id, seq);
CREATE INDEX changes_key ON changes(tenant_id, key, seq);
