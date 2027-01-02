-- AI が登録した場所の印。持ち主が直すか確認すると NULL に戻る。ai_batch は1回の呼び出し（まとめて取り消すため）
ALTER TABLE places ADD COLUMN ai_name TEXT;
ALTER TABLE places ADD COLUMN ai_batch TEXT;
-- 同じ呼び出しが同時に来ても、2つにならないための鍵（domain/samePlace.ts の dedupeKey）
ALTER TABLE places ADD COLUMN ai_dedupe TEXT;
CREATE UNIQUE INDEX places_ai_dedupe ON places (user_id, ai_dedupe) WHERE ai_dedupe IS NOT NULL;

-- AI がリストに入れた印。持ち主がリストを直すと消える
ALTER TABLE list_places ADD COLUMN ai_name TEXT;

-- 友達に見えているリストへの、AI の追加。持ち主が認めるまで list_places に入れない（友達向けのクエリは、この表を読まない）
CREATE TABLE list_proposals (
  list_id TEXT NOT NULL REFERENCES lists (id) ON DELETE CASCADE,
  place_id TEXT NOT NULL REFERENCES places (id) ON DELETE CASCADE,
  ai_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (list_id, place_id)
);

CREATE TRIGGER list_proposals_same_user BEFORE INSERT ON list_proposals
WHEN (SELECT user_id FROM lists WHERE id = NEW.list_id) IS NOT (SELECT user_id FROM places WHERE id = NEW.place_id)
BEGIN
  SELECT RAISE(ABORT, 'list and place belong to different users');
END;
