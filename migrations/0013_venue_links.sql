-- The first event owns the venue name and keeps its original printed URL.
ALTER TABLE events ADD COLUMN venue_code TEXT REFERENCES events(code);
ALTER TABLE events ADD COLUMN venue_name TEXT CONSTRAINT venue_owner CHECK (venue_name IS NULL OR venue_code IS code);
CREATE UNIQUE INDEX active_event_per_venue ON events(venue_code) WHERE status = 'active';
