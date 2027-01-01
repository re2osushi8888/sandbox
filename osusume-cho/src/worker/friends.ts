import { Hono } from "hono";
import { regionOf } from "../shared/region";
import type { BookResponse, FriendPlace } from "../shared/types";
import { type AppEnv, notFound } from "./http";
import { listsSql, toPlaceList } from "./lists";
import { mapsUrlOf } from "./maps";
import { requireUser } from "./session";
import { PHOTO_IDS_JSON, parseTags, TAGS_JSON } from "./places";
import { streamPhoto } from "./photos";

// 友達に見せてよい場所の条件。友達向けのクエリは全部これを通す（ここ以外に書かない）
const VISIBLE_TO_FRIENDS = "p.status = 'went' AND p.visibility = 'friends'";

interface PlaceRow {
  id: string;
  name: string;
  note: string;
  lat: number | null;
  lon: number | null;
  area: string | null;
  address: string | null;
  visited_month: string | null;
  google_url: string | null;
  tags: string;
  photo_ids: string;
}

// address は都道府県と市区町村を読むためだけに取り、そのままは返さない。
// 友達に返さない列（reason, source_name, status, visibility など）は SELECT しない
const BOOK_SQL = `
  SELECT p.id, p.name, p.note, p.lat, p.lon, p.area, p.address, p.visited_month, p.google_url,
    ${TAGS_JSON} AS tags,
    ${PHOTO_IDS_JSON} AS photo_ids
  FROM places p
  WHERE p.user_id = ? AND ${VISIBLE_TO_FRIENDS}
  ORDER BY p.went_at DESC, p.id DESC`;

const LISTS_SQL = listsSql(VISIBLE_TO_FRIENDS);

const PHOTO_SQL = `
  SELECT ph.r2_key, ph.content_type
  FROM photos ph
  JOIN places p ON p.id = ph.place_id
  WHERE ph.id = ? AND p.user_id = ? AND ${VISIBLE_TO_FRIENDS}`;

function toFriendPlace(row: PlaceRow): FriendPlace {
  const { pref, city } = regionOf(row.address);
  return {
    id: row.id,
    name: row.name,
    note: row.note,
    lat: row.lat,
    lon: row.lon,
    area: row.area,
    pref,
    city,
    visitedMonth: row.visited_month,
    tags: parseTags(row.tags),
    photoIds: JSON.parse(row.photo_ids) as string[],
    mapsUrl: mapsUrlOf(row),
  };
}

async function book(env: Cloudflare.Env, userId: string): Promise<Response> {
  const [owner, places, lists] = await env.DB.batch([
    env.DB.prepare("SELECT name FROM users WHERE id = ?").bind(userId),
    env.DB.prepare(BOOK_SQL).bind(userId),
    env.DB.prepare(LISTS_SQL).bind(userId),
  ]);
  const body: BookResponse = {
    ownerName: (owner!.results[0] as { name: string }).name,
    places: (places!.results as PlaceRow[]).map(toFriendPlace),
    lists: lists!.results.map(toPlaceList).filter((list) => list.placeIds.length > 0),
  };
  // 止めたリンクがブラウザに残らないようにする
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}

async function photo(env: Cloudflare.Env, userId: string, id: string, cacheControl: string): Promise<Response> {
  const row = await env.DB.prepare(PHOTO_SQL).bind(id, userId).first<{ r2_key: string; content_type: string }>();
  return (row && (await streamPhoto(env.PHOTOS, row, cacheControl))) || notFound();
}

export const friends = new Hono<AppEnv>();

// 自分用の「友達からの見え方」。友達リンクと同じ中身を返す
friends.use("/book", requireUser);
friends.use("/photos/*", requireUser);
friends.get("/book", (c) => book(c.env, c.get("userId")));
friends.get("/photos/:id", (c) => photo(c.env, c.get("userId"), c.req.param("id"), "private"));

// 友達リンク。userId は、リンクを作った人。止めた・無いトークンは、どちらも同じ 404
friends.use("/b/:token/*", async (c, next) => {
  const live = await c.env.DB.prepare("SELECT user_id FROM friends WHERE token = ? AND revoked_at IS NULL")
    .bind(c.req.param("token"))
    .first<{ user_id: string }>();
  if (!live) return notFound();
  c.set("userId", live.user_id);
  await next();
});
friends.get("/b/:token/book", (c) => book(c.env, c.get("userId")));
friends.get("/b/:token/photos/:id", (c) => photo(c.env, c.get("userId"), c.req.param("id"), "private, max-age=3600"));
