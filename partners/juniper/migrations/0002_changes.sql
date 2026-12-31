-- A client's own code, given to us by the client. It lets our staff see quotes their site asked for.
ALTER TABLE clients ADD COLUMN code TEXT NOT NULL DEFAULT '';
ALTER TABLE quotes ADD COLUMN desk TEXT;
-- Mains we stopped or started serving. The number is the version of our public list of changes.
CREATE TABLE menu_changes (version INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, item TEXT NOT NULL, available INTEGER NOT NULL, for_ref TEXT);
