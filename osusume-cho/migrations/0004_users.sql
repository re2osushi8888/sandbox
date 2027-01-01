-- 1人に1つの帳面。id が 'owner' の行は、Mac のローカルで使う帳面（ログインを付ける前からのデータもここ）
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  -- 友達の画面に出る名前。空なら出さない
  name TEXT NOT NULL DEFAULT '',
  -- Google アカウントの変わらない番号。つないでいなければ NULL
  google_sub TEXT UNIQUE,
  email TEXT,
  picture TEXT,
  created_at TEXT NOT NULL
);

-- Cookie の値そのものは持たず、SHA-256 だけを持つ（DB を見られても、なりすませない）
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

CREATE INDEX sessions_user_id ON sessions (user_id);

-- すでにデータがあるときだけ、その持ち主を作る
INSERT INTO users (id, created_at)
SELECT 'owner', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE EXISTS (SELECT 1 FROM places) OR EXISTS (SELECT 1 FROM lists) OR EXISTS (SELECT 1 FROM friends) OR EXISTS (SELECT 1 FROM questions);

-- 表を作り直すと、参照している写真やタグが ON DELETE CASCADE で消えるので、列を足す。
-- 足す列には NOT NULL を付けられないため、持ち主の無い行は下のトリガーで断る
ALTER TABLE places ADD COLUMN user_id TEXT REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE lists ADD COLUMN user_id TEXT REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE friends ADD COLUMN user_id TEXT REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE questions ADD COLUMN user_id TEXT REFERENCES users (id) ON DELETE CASCADE;

UPDATE places SET user_id = 'owner';
UPDATE lists SET user_id = 'owner';
UPDATE friends SET user_id = 'owner';
UPDATE questions SET user_id = 'owner';

CREATE INDEX places_user_id ON places (user_id);
CREATE INDEX lists_user_id ON lists (user_id);
CREATE INDEX friends_user_id ON friends (user_id);
CREATE INDEX questions_user_id ON questions (user_id);

CREATE TRIGGER places_need_user BEFORE INSERT ON places WHEN NEW.user_id IS NULL
BEGIN
  SELECT RAISE(ABORT, 'places.user_id is required');
END;
CREATE TRIGGER lists_need_user BEFORE INSERT ON lists WHEN NEW.user_id IS NULL
BEGIN
  SELECT RAISE(ABORT, 'lists.user_id is required');
END;
CREATE TRIGGER friends_need_user BEFORE INSERT ON friends WHEN NEW.user_id IS NULL
BEGIN
  SELECT RAISE(ABORT, 'friends.user_id is required');
END;
CREATE TRIGGER questions_need_user BEFORE INSERT ON questions WHEN NEW.user_id IS NULL
BEGIN
  SELECT RAISE(ABORT, 'questions.user_id is required');
END;

-- リストと場所は、同じ人のものだけを結べる
CREATE TRIGGER list_places_same_user BEFORE INSERT ON list_places
WHEN (SELECT user_id FROM lists WHERE id = NEW.list_id) IS NOT (SELECT user_id FROM places WHERE id = NEW.place_id)
BEGIN
  SELECT RAISE(ABORT, 'list and place belong to different users');
END;
