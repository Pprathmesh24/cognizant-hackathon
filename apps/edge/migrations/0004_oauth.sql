-- Access for outside assistants, such as Claude. One wedding's tokens mean nothing at another.
CREATE TABLE oauth_grants (
  tenant_id TEXT NOT NULL REFERENCES tenants(id), id TEXT NOT NULL, client_id TEXT NOT NULL, client_name TEXT NOT NULL, scopes TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('couple','delegate')),
  subject TEXT, account_id TEXT, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT, last_used_at TEXT, PRIMARY KEY (tenant_id, id)
);
-- Codes and tokens are stored as hashes only, and each code or refresh token works once.
CREATE TABLE oauth_secrets (
  secret_hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id), grant_id TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('code','access','refresh')),
  redirect_uri TEXT, challenge TEXT, expires_at TEXT NOT NULL, used_at TEXT
);
CREATE INDEX oauth_secrets_grant ON oauth_secrets(tenant_id, grant_id);
