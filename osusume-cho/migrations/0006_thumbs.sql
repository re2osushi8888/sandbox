-- 一覧やタイルに使う小さな版（長辺 640px の JPEG）の R2 のキー。無い写真は NULL（そのときは元の写真を返す）
ALTER TABLE photos ADD COLUMN small_r2_key TEXT;
