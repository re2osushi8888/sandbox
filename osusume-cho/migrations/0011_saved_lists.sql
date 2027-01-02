-- 受け取ったリストの保存と、受け取った人の「自分のメモ」。
-- 中身の写しは持たない（読むたびに、送った人のいまのリストから作る）。list_id に外部キーを付けないのは、
-- 送った人がリストを消しても、書いた人のメモを残すため。送った人のもので残るのは、場所の id と、メモを書いたときの場所の名前だけ
CREATE TABLE saved_lists (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  list_id TEXT NOT NULL,
  -- 保存したときのリンクのトークンの SHA-256。いまのリンクと違えば（止めた・作り直した）、中身は見せない
  token_hash TEXT NOT NULL CHECK (length(token_hash) = 64),
  -- リスト全体の自分のメモ
  memo TEXT NOT NULL DEFAULT '',
  saved_at TEXT NOT NULL,
  PRIMARY KEY (user_id, list_id)
);

CREATE TABLE saved_place_memos (
  user_id TEXT NOT NULL,
  list_id TEXT NOT NULL,
  place_id TEXT NOT NULL,
  place_name TEXT NOT NULL,
  memo TEXT NOT NULL CHECK (memo <> ''),
  PRIMARY KEY (user_id, list_id, place_id),
  FOREIGN KEY (user_id, list_id) REFERENCES saved_lists (user_id, list_id) ON DELETE CASCADE
);
