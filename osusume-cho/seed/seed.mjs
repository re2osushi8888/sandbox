// ローカルの D1 / R2 にサンプルデータを入れる。何度実行しても同じ状態になる。
//   node seed/seed.mjs             サンプルを入れ直す（場所があっても入れる）
//   node seed/seed.mjs --if-empty  場所が 1 件も無く、サンプルを消したこともないときだけ入れる（setup 用）
//   node seed/seed.mjs --remove    サンプルだけを消す
// 触るのは、下の固定の id を持つ行（と、その写真）だけ。自分で足した場所・リンク・質問には触らない。
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { stateDir } from "../data-dir.ts";

const root = path.resolve(import.meta.dirname, "..");
const wrangler = path.join(root, "node_modules/.bin/wrangler");
const photoDir = path.join(import.meta.dirname, "photos");
const bucket = "osusume-cho-photos";

// トークンは入れるたびに作る乱数（192 ビット）。すでに行があれば元のトークンを残すので、再実行しても URL は変わらない。
// リポジトリには固定のトークンを置かない
const newToken = () => randomBytes(24).toString("base64url");
// Mac のローカルの帳面の持ち主（src/worker/domain/login.ts の LOCAL_BOOK）
const OWNER = "owner";
const FRIEND = { id: "sample-friend-a", name: "【サンプル】友達A" };
const QUESTION = { id: "sample-question-1", body: "渋谷でランチ、おすすめ教えて" };

const went = (o) => ({ status: "went", ...o });
const want = (o) => ({ status: "want", visibility: "private", photos: 0, ...o });

const places = [
  went({
    slug: "tokyo-tower", name: "【サンプル】東京タワー", visibility: "friends", lat: 35.6586, lon: 139.7454, area: "芝公園",
    address: "東京都港区芝公園4丁目2-8", note: "夕方に行くと、夕焼けから夜景に変わるところまで見られた。", visitedMonth: "2026-11", wentAt: "2026-11-23T10:00:00.000Z",
    genre: ["展望台", "観光"], scene: ["デート", "夜景"], photos: 3,
  }),
  went({
    slug: "sensoji", name: "【サンプル】浅草寺", visibility: "friends", lat: 35.7148, lon: 139.7967, area: "浅草",
    address: "東京都台東区浅草2丁目3-1", note: "仲見世通りで食べ歩き。朝のうちに行くと空いている。", visitedMonth: "2026-10", wentAt: "2026-10-12T01:00:00.000Z",
    genre: ["寺社", "食べ歩き"], scene: ["友達と", "散歩"], photos: 3,
  }),
  went({
    slug: "shinjuku-gyoen", name: "【サンプル】新宿御苑", visibility: "friends", lat: 35.6852, lon: 139.71, area: "新宿",
    address: "東京都新宿区内藤町11", note: "芝生でお弁当。紅葉の時期がいちばんよかった。", visitedMonth: "2026-12", wentAt: "2026-12-05T02:00:00.000Z",
    genre: ["公園"], scene: ["ピクニック", "散歩"], photos: 3,
  }),
  went({
    slug: "tokyo-station", name: "【サンプル】東京駅 丸の内駅舎", visibility: "friends", lat: 35.6812, lon: 139.7671, area: "丸の内",
    address: "東京都千代田区丸の内1丁目9-1", note: "赤レンガの駅舎は夜にライトアップされる。", visitedMonth: "2026-09", wentAt: "2026-09-18T11:00:00.000Z",
    genre: ["建築", "観光"], scene: ["夜景", "ひとりで"], photos: 2,
  }),
  went({
    slug: "shibuya", name: "【サンプル】渋谷スクランブル交差点", visibility: "friends", lat: 35.6595, lon: 139.7005, area: "渋谷",
    address: "東京都渋谷区道玄坂2丁目1", note: "上の階のカフェから見下ろすと、人の流れがよく分かる。", visitedMonth: "2026-08", wentAt: "2026-08-30T10:00:00.000Z",
    genre: ["観光", "カフェ"], scene: ["友達と", "夜景"], photos: 2,
  }),
  went({
    slug: "tsukiji", name: "【サンプル】築地場外市場", visibility: "friends", lat: 35.6655, lon: 139.7707, area: "築地",
    address: "東京都中央区築地4丁目", note: "海鮮丼とだし巻き卵。9時前に着くと並ばずに入れた。", visitedMonth: "2026-07", wentAt: "2026-07-20T00:30:00.000Z",
    genre: ["市場", "海鮮"], scene: ["朝ごはん", "友達と"], photos: 3,
  }),
  went({
    slug: "ueno", name: "【サンプル】上野恩賜公園", visibility: "friends", lat: 35.7156, lon: 139.7745, area: "上野",
    address: "東京都台東区上野公園", note: "春は桜、秋は美術館めぐり。公園のカフェも落ち着く。", visitedMonth: "2026-04", wentAt: "2026-04-05T03:00:00.000Z",
    genre: ["公園", "美術館"], scene: ["散歩", "家族と"], photos: 3,
  }),
  went({
    slug: "skytree", name: "【サンプル】東京スカイツリー", visibility: "private", lat: 35.7101, lon: 139.8107, area: "押上",
    address: "東京都墨田区押上1丁目1-2", note: "自分だけのメモ。友達には見えない場所。", visitedMonth: "2026-06", wentAt: "2026-06-14T08:00:00.000Z",
    genre: ["展望台"], scene: ["ひとりで"], photos: 1,
  }),
  went({
    slug: "odaiba", name: "【サンプル】お台場海浜公園", visibility: "private", lat: 35.6298, lon: 139.7753, area: "お台場",
    address: "東京都港区台場1丁目4", note: "夕日がきれいだった。これも自分だけの場所。", visitedMonth: "2026-05", wentAt: "2026-05-10T09:00:00.000Z",
    genre: ["公園", "海"], scene: ["夕日", "デート"], photos: 2,
  }),
  // 県とエリアの見本。写真は無し（絵文字で出る）
  went({
    slug: "chinatown", name: "【サンプル】横浜中華街", visibility: "friends", lat: 35.4437, lon: 139.6457, area: "横浜",
    address: "神奈川県横浜市中区山下町", note: "裏通りの小さな店のほうが、落ち着いて食べられた。", visitedMonth: "2026-03", wentAt: "2026-03-15T03:00:00.000Z",
    genre: ["食べ歩き"], scene: ["友達と"], photos: 0,
  }),
  went({
    slug: "red-brick", name: "【サンプル】横浜赤レンガ倉庫", visibility: "friends", lat: 35.4526, lon: 139.6429, area: "横浜",
    address: "神奈川県横浜市中区新港1丁目1", note: "海沿いを歩いて、夕方に着くのがちょうどいい。", visitedMonth: "2026-03", wentAt: "2026-03-14T08:00:00.000Z",
    genre: ["建築", "観光"], scene: ["散歩", "夕日"], photos: 0,
  }),
  went({
    slug: "hakone-shrine", name: "【サンプル】箱根神社", visibility: "friends", lat: 35.2048, lon: 139.0254, area: "箱根",
    address: "神奈川県足柄下郡箱根町元箱根80-1", note: "湖の鳥居は、朝いちなら並ばずに写真が撮れる。", visitedMonth: "2026-02", wentAt: "2026-02-11T00:00:00.000Z",
    genre: ["寺社", "観光"], scene: ["朝", "散歩"], photos: 0,
  }),
  want({
    slug: "kokyo-gaien", name: "【サンプル】皇居外苑", lat: 35.6796, lon: 139.7586, area: "丸の内",
    address: "東京都千代田区皇居外苑1-1", note: "", reason: "友達が「二重橋の前を歩くと気持ちいい」と言っていた。", sourceName: "【サンプル】友達B",
    genre: ["公園"], scene: ["散歩"],
  }),
  want({
    slug: "meiji-jingu", name: "【サンプル】明治神宮", lat: 35.6764, lon: 139.6993, area: "原宿",
    address: "東京都渋谷区代々木神園町1-1", note: "", reason: "朝いちで行くと人が少なくて、森の空気がおいしいらしい。", sourceName: "【サンプル】友達C",
    genre: ["寺社"], scene: ["朝", "散歩"],
  }),
  want({
    slug: "rikugien", name: "【サンプル】六義園", lat: 35.7329, lon: 139.7466, area: "駒込",
    address: "東京都文京区本駒込6丁目16-3", note: "紅葉のライトアップを見てみたい。", reason: "", genre: [], scene: [],
  }),
];

// 新しい順に並ぶので、先頭がいちばん上に出る。「のんびり散歩」と「夜景」には、友達に見えない場所も混ぜてある
const sampleLists = [
  { id: "sample-list-first", name: "【サンプル】はじめての東京", createdAt: "2026-12-04T00:00:00.000Z", slugs: ["sensoji", "tokyo-tower", "shibuya", "tsukiji", "tokyo-station"] },
  { id: "sample-list-walk", name: "【サンプル】のんびり散歩", createdAt: "2026-12-03T00:00:00.000Z", slugs: ["shinjuku-gyoen", "ueno", "odaiba"] },
  { id: "sample-list-night", name: "【サンプル】夜景", createdAt: "2026-12-02T00:00:00.000Z", slugs: ["skytree", "tokyo-tower"] },
];

const photoId = (place, n) => `sample-${place.slug}-photo-${n}`;
const photoKey = (place, n) => `sample/${place.slug}-${n}.jpg`;
// 一覧用の小さな版（seed/small.ts で作った <名前>-s.jpg）
const smallKey = (place, n) => `sample/${place.slug}-${n}-s.jpg`;
const placeId = (place) => `sample-${place.slug}`;

const q = (value) => (value === null ? "NULL" : typeof value === "number" ? String(value) : `'${String(value).replaceAll("'", "''")}'`);
const list = (values) => values.map(q).join(", ");

const placeIds = places.map(placeId);

const run = (args, options = {}) => execFileSync(wrangler, args, { cwd: root, stdio: ["ignore", "pipe", "inherit"], encoding: "utf8", ...options });
const persist = ["--persist-to", stateDir()];
const d1 = (...args) => run(["d1", "execute", "DB", "--local", ...persist, ...args]);
const d1Rows = (sql) => {
  const out = d1("--json", "--command", sql);
  return JSON.parse(out.slice(out.indexOf("["))).flatMap((r) => r.results);
};

/** サンプルの場所に付いている写真の R2 のキー（自分で足した写真と、小さな版も含む） */
function existingSampleKeys() {
  return d1Rows(`SELECT r2_key, small_r2_key FROM photos WHERE place_id IN (${list(placeIds)})`).flatMap((row) => [row.r2_key, row.small_r2_key].filter(Boolean));
}

const deleteLists = `DELETE FROM lists WHERE id IN (${list(sampleLists.map((l) => l.id))});`;
const removeStatements = () => [
  deleteLists,
  `DELETE FROM friends WHERE id = ${q(FRIEND.id)};`,
  `DELETE FROM questions WHERE id = ${q(QUESTION.id)};`,
  `DELETE FROM places WHERE id IN (${list(placeIds)});`,
];
// 友達リンクと質問は、あれば残す（トークンを変えない）。質問は期限が切れていたら延ばす
const deleteStatements = () => [deleteLists, `DELETE FROM places WHERE id IN (${list(placeIds)});`];

function insertStatements() {
  const now = new Date();
  const expires = new Date(now.getTime() + 14 * 86_400_000).toISOString();
  const statements = [
    `INSERT OR IGNORE INTO users (id, created_at) VALUES (${list([OWNER, now.toISOString()])});`,
    `INSERT OR IGNORE INTO friends (id, user_id, name, token, created_at) VALUES (${list([FRIEND.id, OWNER, FRIEND.name, newToken(), now.toISOString()])});`,
    `INSERT OR IGNORE INTO questions (id, user_id, body, token, created_at, expires_at) VALUES (${list([QUESTION.id, OWNER, QUESTION.body, newToken(), now.toISOString(), expires])});`,
    `UPDATE questions SET expires_at = ${q(expires)} WHERE id = ${q(QUESTION.id)} AND expires_at < ${q(now.toISOString())};`,
  ];
  for (const place of places) {
    const id = placeId(place);
    statements.push(
      `INSERT INTO places (id, user_id, status, visibility, name, note, lat, lon, area, address, reason, source_name, visited_month, created_at, went_at) VALUES (${[
        id, OWNER, place.status, place.visibility, place.name, place.note, place.lat, place.lon, place.area, place.address,
        place.reason ?? "", place.sourceName ?? null, place.visitedMonth ?? null, place.wentAt ?? now.toISOString(), place.wentAt ?? null,
      ]
        .map(q)
        .join(", ")});`,
    );
    for (const [kind, names] of [["genre", place.genre], ["scene", place.scene]]) {
      for (const name of names) statements.push(`INSERT INTO place_tags (place_id, kind, name) VALUES (${list([id, kind, name])});`);
    }
    for (let n = 1; n <= place.photos; n++) {
      statements.push(
        `INSERT INTO photos (id, place_id, r2_key, small_r2_key, content_type, position) VALUES (${list([photoId(place, n), id, photoKey(place, n), smallKey(place, n)])}, 'image/jpeg', ${n - 1});`,
      );
    }
  }
  for (const l of sampleLists) {
    statements.push(`INSERT INTO lists (id, user_id, name, created_at) VALUES (${list([l.id, OWNER, l.name, l.createdAt])});`);
    l.slugs.forEach((slug, i) => statements.push(`INSERT INTO list_places (list_id, place_id, position) VALUES (${list([l.id, `sample-${slug}`, i])});`));
  }
  return statements;
}

function execSql(statements) {
  const work = mkdtempSync(path.join(tmpdir(), "osusume-seed-"));
  try {
    const file = path.join(work, "seed.sql");
    writeFileSync(file, statements.join("\n"));
    d1("--file", file);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const r2 = (...args) => run(["r2", "object", ...args, "--local", ...persist]);

// 「サンプルのことは決着済み」の印。remove-samples のあと、setup を何度やってもサンプルが戻らないようにする。reset は state/ ごと消えるので印も消える
const settled = path.join(stateDir(), ".samples-settled");

const remove = process.argv.includes("--remove");
if (process.argv.includes("--if-empty")) {
  const { count } = d1Rows("SELECT COUNT(*) AS count FROM places")[0];
  if (count > 0 || existsSync(settled)) {
    console.log(count > 0 ? `seed: 場所が ${count} 件あるので、サンプルは入れません（入れたいときは mise run seed）` : "seed: サンプルは消したあとなので入れません（入れたいときは mise run seed）");
    process.exit(0);
  }
}
const oldKeys = existingSampleKeys();

const newKeys = remove ? [] : places.flatMap((place) => Array.from({ length: place.photos }, (_, i) => [photoKey(place, i + 1), smallKey(place, i + 1)]).flat());
// DB の行を先に消し、そのあとで R2 を消す（途中で失敗しても、写真の行だけが残ることはない）
execSql(remove ? removeStatements() : [...deleteStatements(), ...insertStatements()]);
mkdirSync(stateDir(), { recursive: true });
writeFileSync(settled, "");
for (const key of oldKeys.filter((key) => !newKeys.includes(key))) r2("delete", `${bucket}/${key}`);

if (remove) {
  console.log(`サンプルを消しました（場所 ${places.length} 件、リスト ${sampleLists.length} 件、友達リンク 1 本、質問 1 件、写真 ${oldKeys.filter((key) => !key.endsWith("-s.jpg")).length} 枚）。自分のデータはそのままです`);
} else {
  for (const place of places) {
    for (let n = 1; n <= place.photos; n++) {
      const file = path.join(photoDir, `${place.slug}-${n}.jpg`);
      if (!existsSync(file)) throw new Error(`写真がありません: ${file}（node seed/make-photos.mjs で作れます）`);
      r2("put", `${bucket}/${photoKey(place, n)}`, "--file", file, "--content-type", "image/jpeg");
      const small = path.join(photoDir, `${place.slug}-${n}-s.jpg`);
      if (!existsSync(small)) throw new Error(`小さな写真がありません: ${small}（node seed/small.ts で作れます）`);
      r2("put", `${bucket}/${smallKey(place, n)}`, "--file", small, "--content-type", "image/jpeg");
    }
  }
  console.log(`seed: 場所 ${places.length} 件、リスト ${sampleLists.length} 件、写真 ${newKeys.length / 2} 枚（と小さな版）を入れました`);
  const [friend] = d1Rows(`SELECT token FROM friends WHERE id = ${q(FRIEND.id)}`);
  const [question] = d1Rows(`SELECT token FROM questions WHERE id = ${q(QUESTION.id)}`);
  console.log("  友達に見せるリンク（【サンプル】友達A）: http://localhost:5173/b/" + friend.token);
  console.log("  教えてリンク（渋谷でランチ）:           http://localhost:5173/q/" + question.token);
}
