-- ログインした人が開いた、友達のリンク。「友達」タブに並べる。
-- トークンそのものは持たず、受け取ったときの SHA-256 だけを持つ。作り直したリンク（新しいトークン）は、受け取っていない人には渡らない。
-- 見える内容は、読むたびに friends の今の状態から作る（止めたリンクは、この行が残っていても何も返さない）
CREATE TABLE received_links (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  friend_id TEXT NOT NULL REFERENCES friends (id) ON DELETE CASCADE,
  -- リンクを作った人。同じ人のリンクは、一覧では1つにまとめる
  sender_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  received_at TEXT NOT NULL,
  opened_at TEXT NOT NULL,
  -- 最後に開いたときに見えていた場所の id（JSON の配列）。新着の数はこれとの差
  seen_place_ids TEXT NOT NULL,
  PRIMARY KEY (user_id, friend_id)
);

CREATE INDEX received_links_friend_id ON received_links (friend_id);
CREATE INDEX received_links_sender_id ON received_links (sender_id);
