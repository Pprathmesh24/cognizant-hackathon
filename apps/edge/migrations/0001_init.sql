-- Every tenant-owned table starts with tenant_id. Access goes through TenantDb (src/db.ts).
CREATE TABLE tenants (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, expires_at TEXT NOT NULL);

CREATE TABLE sites (
  label TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id), kind TEXT NOT NULL CHECK (kind IN ('wedding','service')),
  parent_label TEXT, depth INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL CHECK (status IN ('staged','active','retired')),
  version INTEGER NOT NULL DEFAULT 1, blueprint TEXT, blueprint_hash TEXT, created_at TEXT NOT NULL
);
CREATE INDEX sites_tenant ON sites(tenant_id);

CREATE TABLE weddings (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id), label TEXT NOT NULL, profile TEXT NOT NULL,
  rsvp_version INTEGER NOT NULL DEFAULT 1, rsvp_changed_at TEXT NOT NULL, internal_blueprint TEXT, internal_hash TEXT
);

CREATE TABLE guests (
  tenant_id TEXT NOT NULL REFERENCES tenants(id), id TEXT NOT NULL, name TEXT NOT NULL, household TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','yes','no')), menu TEXT, travel TEXT, ready_at INTEGER,
  needs_room INTEGER NOT NULL DEFAULT 0, step_free INTEGER NOT NULL DEFAULT 0, wave INTEGER NOT NULL DEFAULT 0, simulated_reply TEXT,
  room TEXT, trip TEXT, PRIMARY KEY (tenant_id, id)
);

-- Sessions and one-use links are stored as hashes only.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id), label TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('couple','guest','delegate','vendor')), subject TEXT, expires_at TEXT NOT NULL
);
CREATE TABLE entry_links (
  token_hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id), label TEXT NOT NULL,
  role TEXT NOT NULL, subject TEXT, expires_at TEXT NOT NULL, used_at TEXT
);

CREATE TABLE suggestions (
  tenant_id TEXT NOT NULL REFERENCES tenants(id), key TEXT NOT NULL, state TEXT NOT NULL, owner TEXT, snooze_until TEXT, placement TEXT, updated_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, key)
);

CREATE TABLE proposals (
  tenant_id TEXT NOT NULL REFERENCES tenants(id), id TEXT NOT NULL, signal TEXT NOT NULL, members TEXT NOT NULL, placement TEXT NOT NULL,
  blueprint TEXT NOT NULL, hash TEXT NOT NULL, author TEXT NOT NULL, corrections TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('waiting','approved','declined','superseded','failed')),
  created_at TEXT NOT NULL, decided_at TEXT, site_label TEXT, PRIMARY KEY (tenant_id, id)
);

CREATE TABLE vendors (
  tenant_id TEXT NOT NULL REFERENCES tenants(id), key TEXT NOT NULL, name TEXT NOT NULL, purpose TEXT NOT NULL, site_url TEXT NOT NULL, peer_url TEXT NOT NULL,
  contact TEXT, public_key TEXT, status TEXT NOT NULL DEFAULT 'connected', PRIMARY KEY (tenant_id, key)
);

CREATE TABLE grants (
  tenant_id TEXT NOT NULL REFERENCES tenants(id), id TEXT NOT NULL, vendor_key TEXT NOT NULL, provider_origin TEXT NOT NULL, public_key TEXT NOT NULL,
  scopes TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT, last_used_at TEXT, PRIMARY KEY (tenant_id, id)
);
-- One row per proof, so a captured proof cannot be used twice.
CREATE TABLE used_proofs (tenant_id TEXT NOT NULL, jti TEXT NOT NULL, expires_at TEXT NOT NULL, PRIMARY KEY (tenant_id, jti));

CREATE TABLE partner_answers (
  tenant_id TEXT NOT NULL REFERENCES tenants(id), kind TEXT NOT NULL, id TEXT NOT NULL, status TEXT NOT NULL, code TEXT, version INTEGER NOT NULL,
  request TEXT NOT NULL, quote TEXT NOT NULL, total INTEGER NOT NULL, valid_until TEXT NOT NULL, recorded_at TEXT NOT NULL, PRIMARY KEY (tenant_id, kind)
);

CREATE TABLE budget_lines (
  tenant_id TEXT NOT NULL REFERENCES tenants(id), id TEXT NOT NULL, label TEXT NOT NULL, planned INTEGER NOT NULL, spent INTEGER NOT NULL, PRIMARY KEY (tenant_id, id)
);

CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id TEXT NOT NULL, at TEXT NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL);
CREATE INDEX events_tenant ON events(tenant_id, seq);

-- Partner businesses. Stock is counted per event_ref, so demo visitors do not take each other's rooms.
CREATE TABLE partner_quotes (
  partner TEXT NOT NULL, id TEXT NOT NULL, event_ref TEXT NOT NULL, day TEXT NOT NULL, nights INTEGER NOT NULL DEFAULT 1, request TEXT NOT NULL, quote TEXT NOT NULL,
  total INTEGER NOT NULL, valid_until TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (partner, id)
);
CREATE TABLE partner_bookings (
  partner TEXT NOT NULL, code TEXT NOT NULL, quote_id TEXT NOT NULL, event_ref TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('booked','cancelled')),
  request_key TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (partner, code), UNIQUE (partner, request_key)
);
-- One quote can have only one live booking.
CREATE UNIQUE INDEX one_live_booking ON partner_bookings(partner, quote_id) WHERE status = 'booked';
CREATE TABLE stock_holds (
  partner TEXT NOT NULL, code TEXT NOT NULL, event_ref TEXT NOT NULL, day TEXT NOT NULL, item TEXT NOT NULL, quantity INTEGER NOT NULL, capacity INTEGER NOT NULL
);
CREATE INDEX stock_lookup ON stock_holds(partner, event_ref, day, item);
-- The database itself refuses overselling, whatever the application does.
CREATE TRIGGER no_overselling BEFORE INSERT ON stock_holds
WHEN (SELECT COALESCE(SUM(quantity), 0) FROM stock_holds WHERE partner = NEW.partner AND event_ref = NEW.event_ref AND day = NEW.day AND item = NEW.item) + NEW.quantity > NEW.capacity
BEGIN SELECT RAISE(ABORT, 'SOLD_OUT'); END;

CREATE TABLE usage (day TEXT NOT NULL, bucket TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (day, bucket));
