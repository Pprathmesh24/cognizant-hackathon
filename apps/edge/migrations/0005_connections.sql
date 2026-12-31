-- Services a couple has connected. Access tokens are encrypted and never leave the server.
CREATE TABLE connections (
  tenant_id TEXT NOT NULL REFERENCES tenants(id), id TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('mcp','calendar','drive','sheets')), name TEXT NOT NULL, url TEXT, account_id TEXT,
  -- found: read, not approved. waiting: drafted. active: in use. review: the service changed. pending: sign-in not finished. broken: access ended elsewhere.
  status TEXT NOT NULL CHECK (status IN ('found','waiting','active','review','pending','broken')),
  contract TEXT, contract_hash TEXT, offered TEXT, offered_hash TEXT, refused TEXT, blueprint TEXT, approval_hash TEXT, secret TEXT, scopes TEXT, data TEXT,
  created_at TEXT NOT NULL, approved_at TEXT, checked_at TEXT, problem TEXT, PRIMARY KEY (tenant_id, id)
);
