-- One menu tasting per wedding: what the caterer offered and booked, both as signed answers.
CREATE TABLE tasting (tenant_id TEXT PRIMARY KEY REFERENCES tenants(id), offered TEXT, offered_until TEXT, booked TEXT, vendor TEXT, updated_at TEXT NOT NULL);
