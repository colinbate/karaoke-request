ALTER TABLE events ADD COLUMN hide_explicit INTEGER NOT NULL DEFAULT 0 CHECK (hide_explicit IN (0, 1));
ALTER TABLE requests ADD COLUMN declined INTEGER NOT NULL DEFAULT 0 CHECK (declined IN (0, 1));
