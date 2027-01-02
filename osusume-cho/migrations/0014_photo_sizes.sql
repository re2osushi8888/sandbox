-- 保存している写真の量を D1 で数えるための大きさ（バイト）。R2 は 10GB を超えると課金されるので、手前で受付を止める。
-- bytes が NULL の行は、この列より前の写真。アップロードのときに R2 を調べて少しずつ埋め、埋まるまでは上限いっぱいの大きさとして数える
ALTER TABLE photos ADD COLUMN bytes INTEGER;
ALTER TABLE photos ADD COLUMN small_bytes INTEGER NOT NULL DEFAULT 0;
