CREATE TABLE places (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('want', 'went')),
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'friends')),
  name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  lat REAL,
  lon REAL,
  area TEXT,
  visited_month TEXT CHECK (visited_month IS NULL OR visited_month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  -- 行きたい場所は常に非公開。公開の want をテーブルの形で作れなくする
  CHECK (status = 'went' OR visibility = 'private')
);

CREATE TABLE place_tags (
  place_id TEXT NOT NULL REFERENCES places (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('genre', 'scene')),
  name TEXT NOT NULL,
  PRIMARY KEY (place_id, kind, name)
);

CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  place_id TEXT NOT NULL REFERENCES places (id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  position INTEGER NOT NULL
);

CREATE INDEX photos_place_id ON photos (place_id, position);
