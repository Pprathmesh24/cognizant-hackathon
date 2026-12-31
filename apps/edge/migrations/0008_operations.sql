-- A service that keeps failing is left alone for a while, for this wedding only.
ALTER TABLE connections ADD COLUMN fails INTEGER NOT NULL DEFAULT 0;
ALTER TABLE connections ADD COLUMN held_until TEXT;
-- Counts for operations. No wedding, person, address or text: a service is a short hash of its host. Losing this table affects nobody.
CREATE TABLE ops_counters (hour TEXT NOT NULL, name TEXT NOT NULL, slot TEXT NOT NULL, release TEXT NOT NULL, schema TEXT NOT NULL, outcome TEXT NOT NULL, count INTEGER NOT NULL, ms INTEGER NOT NULL, PRIMARY KEY (hour, name, slot, release, schema, outcome)) WITHOUT ROWID;
