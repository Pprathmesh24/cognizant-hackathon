-- Accounts live on Vow's own address. No password or email is held: only public keys and hashes.
CREATE TABLE accounts (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE passkeys (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), public_key TEXT NOT NULL, alg INTEGER NOT NULL, sign_count INTEGER NOT NULL DEFAULT 0,
  device TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT
);
CREATE INDEX passkeys_account ON passkeys(account_id);
CREATE TABLE recovery_codes (code_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), used_at TEXT);
CREATE TABLE account_sessions (token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), created_at TEXT NOT NULL, expires_at TEXT NOT NULL);
-- A challenge works once and for five minutes.
CREATE TABLE challenges (hash TEXT PRIMARY KEY, purpose TEXT NOT NULL, account_id TEXT, expires_at TEXT NOT NULL);
-- One-use links: add a device, invite the second partner, or keep a demo wedding.
CREATE TABLE account_links (token_hash TEXT PRIMARY KEY, purpose TEXT NOT NULL CHECK (purpose IN ('device','partner','keep')), account_id TEXT, tenant_id TEXT, expires_at TEXT NOT NULL, used_at TEXT);

ALTER TABLE tenants ADD COLUMN persistent INTEGER NOT NULL DEFAULT 0;
CREATE TABLE members (
  tenant_id TEXT NOT NULL REFERENCES tenants(id), account_id TEXT NOT NULL REFERENCES accounts(id), role TEXT NOT NULL CHECK (role IN ('owner','partner')), joined_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, account_id)
);
CREATE INDEX members_account ON members(account_id);
CREATE UNIQUE INDEX one_of_each ON members(tenant_id, role);

-- Sessions remember which account opened them, so leaving or removal ends them at once.
ALTER TABLE sessions ADD COLUMN account_id TEXT;
ALTER TABLE sessions ADD COLUMN created_at TEXT;
ALTER TABLE entry_links ADD COLUMN account_id TEXT;

-- What the couple said they like. A correction adds a new row and marks the old one superseded.
CREATE TABLE preferences (
  tenant_id TEXT NOT NULL REFERENCES tenants(id), id TEXT NOT NULL, topic TEXT NOT NULL, statement TEXT, source TEXT NOT NULL, actor TEXT NOT NULL, at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('current','superseded','forgotten')), replaced_by TEXT, PRIMARY KEY (tenant_id, id)
);
