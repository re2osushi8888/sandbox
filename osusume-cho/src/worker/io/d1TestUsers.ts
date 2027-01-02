// 開発サーバーだけの、テスト用の3人と見本のデータ。ビルドには入らない（wiring/login.ts）。
// 足すだけで、UPDATE も DELETE もしない。id はすべて test- で始まり、ほかの人や持ち主のいない帳面には触らない
import sensoji from "../../../seed/photos/sensoji-1-s.jpg?inline";
import shibuya from "../../../seed/photos/shibuya-1-s.jpg?inline";
import gyoen from "../../../seed/photos/shinjuku-gyoen-1-s.jpg?inline";
import tower from "../../../seed/photos/tokyo-tower-1-s.jpg?inline";
import tsukiji from "../../../seed/photos/tsukiji-1-s.jpg?inline";
import ueno from "../../../seed/photos/ueno-1-s.jpg?inline";
import { newToken, now } from "./system";
import { tokenHash } from "./tokenHash";

const NUMBERS = [1, 2, 3] as const;
const userId = (n: number) => `test-user-${n}`;
const placeId = (n: number, i: number) => `test-${n}-${i + 1}`;
const linkId = (n: number) => `test-link-${n}`;

type Sample = [name: string, area: string, address: string, lat: number, lon: number, note: string, photo: string | null];

// 各自、行った場所が3つ（友達に見せる）と、行きたい場所が1つ
const BOOKS: Record<(typeof NUMBERS)[number], { went: Sample[]; want: Sample }> = {
  1: {
    went: [
      ["築地場外市場", "築地", "東京都中央区築地4丁目", 35.6655, 139.7707, "だし巻き卵は朝のうちに。", tsukiji],
      ["浅草寺", "浅草", "東京都台東区浅草2丁目3-1", 35.7148, 139.7967, "仲見世で食べ歩き。", sensoji],
      ["神楽坂の甘味処", "神楽坂", "東京都新宿区神楽坂5丁目", 35.7027, 139.7385, "あんみつがおいしい。", null],
    ],
    want: ["六義園", "駒込", "東京都文京区本駒込6丁目16-3", 35.7329, 139.7466, "紅葉を見たい。", null],
  },
  2: {
    went: [
      ["渋谷の見晴らしカフェ", "渋谷", "東京都渋谷区道玄坂2丁目1", 35.6595, 139.7005, "交差点が見下ろせる席がいい。", shibuya],
      ["新宿御苑", "新宿", "東京都新宿区内藤町11", 35.6852, 139.71, "芝生でお弁当。", gyoen],
      ["下北沢のカレー店", "下北沢", "東京都世田谷区北沢2丁目", 35.6615, 139.6669, "辛さは2がちょうどいい。", null],
    ],
    want: ["明治神宮", "原宿", "東京都渋谷区代々木神園町1-1", 35.6764, 139.6993, "朝いちに行きたい。", null],
  },
  3: {
    went: [
      ["上野恩賜公園", "上野", "東京都台東区上野公園", 35.7156, 139.7745, "美術館のあとに散歩。", ueno],
      ["東京タワー", "芝公園", "東京都港区芝公園4丁目2-8", 35.6586, 139.7454, "夕方がおすすめ。", tower],
      ["横浜中華街", "横浜", "神奈川県横浜市中区山下町", 35.4437, 139.6457, "裏通りの店が落ち着く。", null],
    ],
    want: ["お台場海浜公園", "お台場", "東京都港区台場1丁目4", 35.6298, 139.7753, "夕日を見たい。", null],
  },
};

/** 場所ごとの［ジャンル, シーン］。並びは BOOKS の went、want と同じ */
const LABELS: Record<(typeof NUMBERS)[number], [genre: string, scene: string][]> = {
  1: [["食べ歩き", "朝"], ["寺社", "観光"], ["カフェ", "ひとりで"], ["公園", "デート"]],
  2: [["カフェ", "デート"], ["公園", "ピクニック"], ["カレー", "ひとりで"], ["寺社", "朝"]],
  3: [["公園", "ひとりで"], ["建築", "夕日"], ["中華", "みんなで"], ["公園", "夕日"]],
};

const bytesOf = (dataUrl: string) => Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(",") + 1)), (c) => c.charCodeAt(0));

export const d1TestUsers = (db: D1Database, photos: R2Bucket) => {
  /** その人の帳面（人・場所・写真・リスト・友達リンク）を足す文 */
  const bookOf = async (n: (typeof NUMBERS)[number], at: string) => {
    const user = userId(n);
    const { went, want } = BOOKS[n];
    const statements = [db.prepare("INSERT OR IGNORE INTO users (id, name, created_at) VALUES (?, ?, ?)").bind(user, `ユーザー${n}`, at)];
    const listId = `test-list-${n}`;
    statements.push(db.prepare("INSERT OR IGNORE INTO lists (id, user_id, name, created_at) VALUES (?, ?, 'また行きたい', ?)").bind(listId, user, at));
    for (const [i, [name, area, address, lat, lon, note, photo]] of [...went, want].entries()) {
      const id = placeId(n, i);
      const isWent = i < went.length;
      statements.push(
        db
          .prepare("INSERT OR IGNORE INTO places (id, user_id, status, visibility, name, note, lat, lon, area, address, visited_month, went_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .bind(id, user, isWent ? "went" : "want", isWent ? "friends" : "private", name, note, lat, lon, area, address, isWent ? at.slice(0, 7) : null, isWent ? at : null, at),
      );
      for (const [k, label] of LABELS[n][i]!.entries()) statements.push(db.prepare("INSERT OR IGNORE INTO place_tags (place_id, kind, name) VALUES (?, ?, ?)").bind(id, k === 0 ? "genre" : "scene", label));
      if (isWent) statements.push(db.prepare("INSERT OR IGNORE INTO list_places (list_id, place_id, position) VALUES (?, ?, ?)").bind(listId, id, i + 1));
      if (photo) {
        const key = `test/${id}.jpg`;
        await photos.put(key, bytesOf(photo), { httpMetadata: { contentType: "image/jpeg" } });
        statements.push(db.prepare("INSERT OR IGNORE INTO photos (id, place_id, r2_key, content_type, position) VALUES (?, ?, ?, 'image/jpeg', 0)").bind(`test-photo-${n}-${i + 1}`, id, key));
      }
    }
    statements.push(db.prepare("INSERT OR IGNORE INTO friends (id, user_id, name, token, created_at) VALUES (?, ?, 'テストの友達', ?, ?)").bind(linkId(n), user, newToken(), at));
    return statements;
  };

  return {
    /** まだいないテスト用の人を作り、互いのおすすめを受け取った状態にする。いる人の帳面は、消したものも含めて触らない */
    ensure: async (): Promise<void> => {
      const { results } = await db.prepare("SELECT id FROM users WHERE id IN (?, ?, ?)").bind(...NUMBERS.map(userId)).all<{ id: string }>();
      const missing = NUMBERS.filter((n) => !results.some((row) => row.id === userId(n)));
      if (missing.length === 0) return;

      const at = now();
      await db.batch((await Promise.all(missing.map((n) => bookOf(n, at)))).flat());

      // 受け取った記録はトークンのハッシュを持つので、リンクを入れたあとで読み直す
      const { results: links } = await db.prepare("SELECT id, user_id, token FROM friends WHERE id IN (?, ?, ?)").bind(...NUMBERS.map(linkId)).all<{ id: string; user_id: string; token: string }>();
      const received = [];
      for (const viewer of NUMBERS) {
        for (const sender of NUMBERS) {
          const link = links.find((row) => row.user_id === userId(sender));
          if (viewer === sender || !link || !(missing.includes(viewer) || missing.includes(sender))) continue;
          // 最後の1か所はまだ見ていないことにして、「新着」を試せるようにする
          const seen = JSON.stringify(BOOKS[sender].went.slice(0, -1).map((_, i) => placeId(sender, i)));
          received.push(
            db
              .prepare("INSERT OR IGNORE INTO received_links (user_id, friend_id, sender_id, token_hash, received_at, opened_at, seen_place_ids) VALUES (?, ?, ?, ?, ?, ?, ?)")
              .bind(userId(viewer), link.id, userId(sender), await tokenHash(link.token), at, at, seen),
          );
        }
      }
      if (received.length) await db.batch(received);
    },
  };
};
