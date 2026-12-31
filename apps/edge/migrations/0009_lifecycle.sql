-- A couple can close their website for a while and open it again. Nothing is removed and the address stays theirs.
ALTER TABLE tenants ADD COLUMN paused_at TEXT;
-- Finding ended demonstrations must stay cheap, because it is asked every quarter of an hour.
CREATE INDEX tenants_ending ON tenants(persistent, expires_at);
