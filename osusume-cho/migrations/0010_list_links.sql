-- ログインしていない人に、リスト1つだけを見せるリンク（/l/:token）。1つのリストに1本で、止めると行ごと消える（次は新しいトークン）。
-- 持ち主は lists.user_id でたどる。リストを消す・退会すると、リンクも一緒に消える
CREATE TABLE list_links (
  list_id TEXT PRIMARY KEY REFERENCES lists (id) ON DELETE CASCADE,
  -- 友達リンクと同じく、128 ビット（22 文字）未満は入れられない
  token TEXT NOT NULL UNIQUE CHECK (length(token) >= 22),
  created_at TEXT NOT NULL
);
