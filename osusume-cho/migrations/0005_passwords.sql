-- ID とパスワードのログイン。ログインの方法は users と分けて持つ（Google は users.google_sub）。1人が両方を持てる
CREATE TABLE passwords (
  user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  login_id TEXT NOT NULL UNIQUE,
  -- 「pbkdf2-sha256$回数$塩$ハッシュ」。回数はあとから増やせる
  hash TEXT NOT NULL
);

-- 当てずっぽうを止めるための、ID ごとの試した回数
CREATE TABLE login_attempts (
  login_id TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  since TEXT NOT NULL
);
