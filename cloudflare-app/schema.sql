CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, owner TEXT NOT NULL, object_key TEXT NOT NULL, name TEXT NOT NULL, content_type TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS face_groups (id TEXT PRIMARY KEY, owner TEXT NOT NULL, descriptor TEXT NOT NULL, thumbnail_key TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS group_photos (group_id TEXT NOT NULL REFERENCES face_groups(id), photo_id TEXT NOT NULL REFERENCES photos(id), PRIMARY KEY(group_id, photo_id));
CREATE INDEX IF NOT EXISTS photos_owner ON photos(owner);
CREATE INDEX IF NOT EXISTS groups_owner ON face_groups(owner);

CREATE TABLE IF NOT EXISTS photo_hashes (photo_id TEXT PRIMARY KEY REFERENCES photos(id), digest TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS photo_hashes_digest ON photo_hashes(digest);
