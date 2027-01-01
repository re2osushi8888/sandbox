-- 「東京のお店」のような、自分で作るリスト。中の場所は position の順に 1, 2, 3… と並ぶ
CREATE TABLE lists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (name <> ''),
  created_at TEXT NOT NULL
);

CREATE TABLE list_places (
  list_id TEXT NOT NULL REFERENCES lists (id) ON DELETE CASCADE,
  place_id TEXT NOT NULL REFERENCES places (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  PRIMARY KEY (list_id, place_id)
);

CREATE INDEX list_places_place_id ON list_places (place_id);
