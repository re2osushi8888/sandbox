-- AI が /mcp を使うための、人ごとのキー。キーそのものは持たず、SHA-256 だけを持つ
CREATE TABLE api_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE CHECK (length(hash) = 64),
  -- 登録ずみの場所を直してよいか。最初は切ってある
  can_edit INTEGER NOT NULL DEFAULT 0 CHECK (can_edit IN (0, 1)),
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  -- 回数の制限（1分ごとの枠）。行を1つ書き換えるだけで数える
  window_start TEXT NOT NULL DEFAULT '',
  window_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX api_keys_user_id ON api_keys (user_id);
