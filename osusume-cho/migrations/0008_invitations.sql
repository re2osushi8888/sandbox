-- 公開したあと、招待された人だけが登録できるようにする。1本で1人、期限つき。
-- リンクは作ったときに1回だけ見せるので、トークンそのものは持たず、SHA-256 だけを持つ（DB を見られても、登録に使えない）
CREATE TABLE invitations (
  id TEXT PRIMARY KEY,
  -- 作った人。NULL は、'owner' の帳面を開く最初の1本。アプリは必ず作った人を入れるので、DB に触れる人だけが作れる（mise run owner-invite）
  user_id TEXT REFERENCES users (id) ON DELETE CASCADE,
  -- だれに送るかのメモ。空でもよい
  name TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX invitations_user_id ON invitations (user_id);

-- 使った記録。人を作るのと同じ batch で入れる。使えない招待では NOT NULL に、同時に使われたときは PRIMARY KEY に当たり、batch ごと取り消される。
-- だれが使ったかは持たない（その人が退会しても、使った招待は使えるようにならない）
CREATE TABLE invitation_uses (
  invitation_id TEXT NOT NULL PRIMARY KEY REFERENCES invitations (id) ON DELETE CASCADE,
  used_at TEXT NOT NULL
);
