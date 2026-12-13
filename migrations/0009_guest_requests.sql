ALTER TABLE events ADD COLUMN requests_open INTEGER NOT NULL DEFAULT 1 CHECK (requests_open IN (0, 1));
