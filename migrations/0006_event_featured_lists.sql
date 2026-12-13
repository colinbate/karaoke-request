CREATE TABLE event_featured_lists (
  event_code TEXT NOT NULL REFERENCES events(code) ON DELETE CASCADE,
  list_id INTEGER NOT NULL REFERENCES random_lists(id) ON DELETE CASCADE,
  PRIMARY KEY (event_code, list_id)
);

CREATE INDEX idx_event_featured_lists_list ON event_featured_lists(list_id);

CREATE TRIGGER unfeature_private_list AFTER UPDATE OF admin_only ON random_lists
WHEN NEW.admin_only = 1
BEGIN
  DELETE FROM event_featured_lists WHERE list_id = NEW.id;
END;
