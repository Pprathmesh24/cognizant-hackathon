-- Juniper & Rye's own records. Nothing here is shared with any wedding site.
CREATE TABLE clients (desk TEXT NOT NULL, id TEXT NOT NULL, origin TEXT NOT NULL, peer_url TEXT NOT NULL, name TEXT NOT NULL, added_at TEXT NOT NULL, PRIMARY KEY (desk, origin));
CREATE UNIQUE INDEX clients_id ON clients(id);
CREATE TABLE quotes (
  id TEXT PRIMARY KEY, event_ref TEXT NOT NULL, day TEXT, meals INTEGER NOT NULL, client_version INTEGER, as_of TEXT, source TEXT NOT NULL,
  request TEXT, body TEXT NOT NULL, total INTEGER NOT NULL, valid_until TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX quotes_client ON quotes(event_ref, created_at);
CREATE TABLE bookings (code TEXT PRIMARY KEY, quote_id TEXT NOT NULL, event_ref TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('booked','cancelled')), created_at TEXT NOT NULL);
-- One live booking for each event, however many times it is asked for.
CREATE UNIQUE INDEX bookings_live ON bookings(event_ref) WHERE status = 'booked' AND event_ref <> 'walk-in';
CREATE UNIQUE INDEX bookings_quote ON bookings(quote_id) WHERE status = 'booked';
CREATE TABLE tastings (code TEXT PRIMARY KEY, day TEXT NOT NULL, slot TEXT NOT NULL, people INTEGER NOT NULL, visitor TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE (visitor, day, slot));
CREATE TABLE staff (token_hash TEXT PRIMARY KEY, desk TEXT NOT NULL, expires_at TEXT NOT NULL);
-- One row for each write, so a repeated request returns the first answer.
CREATE TABLE requests (scope TEXT NOT NULL, key TEXT NOT NULL, action TEXT NOT NULL, result TEXT, at TEXT NOT NULL, PRIMARY KEY (scope, key));
CREATE TABLE usage (day TEXT PRIMARY KEY, count INTEGER NOT NULL);
