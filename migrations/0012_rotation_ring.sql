ALTER TABLE events ADD COLUMN rotation_limit INTEGER DEFAULT 90;
ALTER TABLE events ADD COLUMN newcomer_cutoff TEXT;

CREATE TABLE rotation_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_code TEXT NOT NULL REFERENCES events(code) ON DELETE CASCADE,
  request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('move', 'defer', 'front', 'next')),
  target_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%FT%H:%M:%fZ', 'now'))
);
CREATE INDEX rotation_actions_event ON rotation_actions(event_code);
