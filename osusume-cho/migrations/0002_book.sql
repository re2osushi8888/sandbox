-- 友達リンクは1人1本。再発行は同じ行の token を入れ替える
CREATE TABLE friends (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- 128 ビットの base64url は 22 文字。短いトークンを表の形で作れなくする
  token TEXT NOT NULL UNIQUE CHECK (length(token) >= 22),
  created_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE TABLE questions (
  id TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE CHECK (length(token) >= 22),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  closed_at TEXT,
  -- 検索の呼び出し回数。上限は SQL 側の UPDATE で数える
  search_count INTEGER NOT NULL DEFAULT 0
);

ALTER TABLE places ADD COLUMN address TEXT;
ALTER TABLE places ADD COLUMN google_url TEXT CHECK (google_url IS NULL OR google_url LIKE 'https://%');
ALTER TABLE places ADD COLUMN reason TEXT NOT NULL DEFAULT '';
ALTER TABLE places ADD COLUMN source_name TEXT;
-- 質問を消しても、回答でできた場所（自分のデータ）は残す
ALTER TABLE places ADD COLUMN question_id TEXT REFERENCES questions (id) ON DELETE SET NULL;
ALTER TABLE places ADD COLUMN went_at TEXT;

UPDATE places SET went_at = created_at WHERE status = 'went';

CREATE INDEX places_question_id ON places (question_id);
CREATE INDEX places_went_at ON places (went_at);

-- Nominatim の結果を30日使い回す（利用ポリシー）。query は正規化済みの検索語
CREATE TABLE search_cache (
  query TEXT PRIMARY KEY,
  results TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);
