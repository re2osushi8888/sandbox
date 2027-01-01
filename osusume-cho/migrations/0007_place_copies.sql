-- 友達の帳面から「行きたい」に足した場所の、元の場所の id。同じ場所を2回足さないためだけに使い、画面や API には出さない。
-- source_id に外部キーを付けないのは、元の場所が消えても、足した側には何も起きず、何も伝わらないようにするため
CREATE TABLE place_copies (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  source_id TEXT NOT NULL,
  place_id TEXT NOT NULL UNIQUE REFERENCES places (id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, source_id)
);
