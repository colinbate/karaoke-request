ALTER TABLE requests ADD COLUMN queue_position INTEGER;

CREATE TABLE event_singers (
  event_code TEXT NOT NULL REFERENCES events(code) ON DELETE CASCADE,
  name_key TEXT NOT NULL,
  name TEXT NOT NULL,
  regular INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (event_code, name_key)
);

CREATE TABLE manual_performances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_code TEXT NOT NULL REFERENCES events(code) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sang_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX manual_performances_event ON manual_performances(event_code);
