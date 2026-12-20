ALTER TABLE events ADD COLUMN show_suitability INTEGER NOT NULL DEFAULT 0 CHECK (show_suitability IN (0, 1));
