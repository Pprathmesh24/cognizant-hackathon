-- A web address can be given to another event later. The client's own code says which event a change was for.
ALTER TABLE menu_changes ADD COLUMN client_code TEXT;
