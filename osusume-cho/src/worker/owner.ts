import { Hono } from "hono";
import type { FriendLink, FriendsResponse, ListsResponse, LocateResponse, OwnerPlacesResponse, Question, QuestionsResponse, SearchResponse } from "../shared/types";
import { type AppEnv, badRequest, ownerNotFound, randomToken, readJson } from "./http";
import { addPhoto, deletePhotoObjects, streamPhoto } from "./photos";
import { createList, getLists, setPlaceLists, updateList } from "./lists";
import { getOwnerPlace, insertPlaceStatements, listOwnerPlaces, updatePlace } from "./places";
import { listQuestions, QUESTION_DAYS } from "./questions";
import { addressAt, searchPlaces } from "./search";
import { checkCoordinates, ids, oneOf, parseFields, pick, placeFields, text } from "./validate";

export const owner = new Hono<AppEnv>();

// ---- 場所 ----

owner.get("/places", async (c) => c.json<OwnerPlacesResponse>({ places: await listOwnerPlaces(c.env.DB, c.get("userId")) }));

// 追加では公開範囲を受け取らない（知らない項目として断る）。必ず「自分だけ」から始まる
const NEW_PLACE_FIELDS = pick(placeFields, [
  "status", "name", "lat", "lon", "area", "address", "googleUrl", "note", "reason", "sourceName", "visitedMonth", "tags",
]);

owner.post("/places", async (c) => {
  const input = parseFields(await readJson(c), NEW_PLACE_FIELDS);
  if (!input.status) throw badRequest("「行った」か「行きたい」を選んでください");
  if (!input.name) throw badRequest("店名を入力してください");
  checkCoordinates(input);

  const id = crypto.randomUUID();
  await c.env.DB.batch(
    insertPlaceStatements(
      c.env.DB,
      {
        id,
        userId: c.get("userId"),
        status: input.status,
        name: input.name,
        note: input.note ?? "",
        lat: input.lat ?? null,
        lon: input.lon ?? null,
        area: input.area ?? null,
        address: input.address ?? null,
        googleUrl: input.googleUrl ?? null,
        reason: input.reason ?? "",
        sourceName: input.sourceName ?? null,
        visitedMonth: input.visitedMonth ?? null,
        questionId: null,
        wentAt: input.status === "went" ? new Date().toISOString() : null,
      },
      input.tags ?? {},
    ),
  );
  return c.json(await getOwnerPlace(c.env.DB, c.get("userId"), id), 201);
});

owner.patch("/places/:id", async (c) => {
  const id = c.req.param("id");
  const patch = parseFields(await readJson(c), placeFields);
  if (Object.keys(patch).length === 0) throw badRequest("変更する項目がありません");
  checkCoordinates(patch);
  if (!(await updatePlace(c.env.DB, c.get("userId"), id, patch, new Date().toISOString()))) throw ownerNotFound("この場所");
  return c.json(await getOwnerPlace(c.env.DB, c.get("userId"), id));
});

owner.delete("/places/:id", async (c) => {
  const id = c.req.param("id");
  const { results } = await c.env.DB.prepare("SELECT ph.r2_key FROM photos ph JOIN places p ON p.id = ph.place_id WHERE p.id = ? AND p.user_id = ?").bind(id, c.get("userId")).all<{ r2_key: string }>();
  // 先に DB の行を消す（写真の行は ON DELETE CASCADE）。R2 の削除が失敗しても、残るのは使われない写真だけ
  const { meta } = await c.env.DB.prepare("DELETE FROM places WHERE id = ? AND user_id = ?").bind(id, c.get("userId")).run();
  if (meta.changes === 0) throw ownerNotFound("この場所");
  await deletePhotoObjects(c.env.PHOTOS, results.map((row) => row.r2_key));
  return c.json({ ok: true });
});

// ---- リスト ----

const listFields = { name: text("リストの名前", 40, { min: 1 }), placeIds: ids };

owner.get("/lists", async (c) => c.json<ListsResponse>({ lists: await getLists(c.env.DB, c.get("userId")) }));

owner.post("/lists", async (c) => {
  const { name, placeIds } = parseFields(await readJson(c), listFields);
  if (!name) throw badRequest("リストの名前を入力してください");
  return c.json(await createList(c.env.DB, c.get("userId"), name, placeIds ?? []), 201);
});

owner.patch("/lists/:id", async (c) => {
  const patch = parseFields(await readJson(c), listFields);
  if (Object.keys(patch).length === 0) throw badRequest("変更する項目がありません");
  return c.json(await updateList(c.env.DB, c.get("userId"), c.req.param("id"), patch));
});

// 消えるのはリストだけ。中の場所は残る
owner.delete("/lists/:id", async (c) => {
  const { meta } = await c.env.DB.prepare("DELETE FROM lists WHERE id = ? AND user_id = ?").bind(c.req.param("id"), c.get("userId")).run();
  if (meta.changes === 0) throw ownerNotFound("このリスト");
  return c.json({ ok: true });
});

owner.put("/places/:id/lists", async (c) => {
  const { listIds } = parseFields(await readJson(c), { listIds: ids });
  if (!listIds) throw badRequest("リストを指定してください");
  const place = await getOwnerPlace(c.env.DB, c.get("userId"), c.req.param("id"));
  if (!place) throw ownerNotFound("この場所");
  if (place.status === "want") throw badRequest("リストに入れられるのは「行った」の場所だけです");
  await setPlaceLists(c.env.DB, place.id, listIds);
  return c.json<ListsResponse>({ lists: await getLists(c.env.DB, c.get("userId")) });
});

// ---- 写真 ----

owner.post("/places/:id/photos", async (c) => {
  const id = await addPhoto(c.env, c.get("userId"), c.req.param("id"), c.req.raw);
  return c.json({ id }, 201);
});

owner.get("/photos/:id", async (c) => {
  const row = await c.env.DB.prepare("SELECT ph.r2_key, ph.content_type FROM photos ph JOIN places p ON p.id = ph.place_id WHERE ph.id = ? AND p.user_id = ?")
    .bind(c.req.param("id"), c.get("userId"))
    .first<{ r2_key: string; content_type: string }>();
  const response = row && (await streamPhoto(c.env.PHOTOS, row, "private, max-age=3600"));
  if (!response) throw ownerNotFound("この写真");
  return response;
});

owner.delete("/photos/:id", async (c) => {
  const row = await c.env.DB.prepare("DELETE FROM photos WHERE id = ? AND place_id IN (SELECT id FROM places WHERE user_id = ?) RETURNING r2_key")
    .bind(c.req.param("id"), c.get("userId"))
    .first<{ r2_key: string }>();
  if (!row) throw ownerNotFound("この写真");
  await deletePhotoObjects(c.env.PHOTOS, [row.r2_key]);
  return c.json({ ok: true });
});

// ---- 検索 ----

owner.get("/search", async (c) => {
  const candidates = await searchPlaces(c.req.query("q") ?? "", c.env, c.get("fetcher"));
  return c.json<SearchResponse>({ candidates });
});

owner.get("/locate", async (c) => {
  const [lat, lon] = [c.req.query("lat"), c.req.query("lon")].map((v) => (v ? Number(v) : Number.NaN)) as [number, number];
  return c.json<LocateResponse>({ address: await addressAt(placeFields.lat(lat)!, placeFields.lon(lon)!, c.env, c.get("fetcher")) });
});

// ---- 見せるリンク ----

interface FriendRow {
  id: string;
  name: string;
  token: string;
  created_at: string;
  revoked_at: string | null;
}

const toFriendLink = (row: FriendRow): FriendLink => ({
  id: row.id,
  name: row.name,
  token: row.token,
  createdAt: row.created_at,
  revokedAt: row.revoked_at,
});

owner.get("/friends", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM friends WHERE user_id = ? ORDER BY created_at DESC, id DESC")
    .bind(c.get("userId"))
    .all<FriendRow>();
  return c.json<FriendsResponse>({ friends: results.map(toFriendLink) });
});

owner.post("/friends", async (c) => {
  const { name } = parseFields(await readJson(c), { name: text("友達の名前", 40, { min: 1 }) });
  if (!name) throw badRequest("友達の名前を入力してください");
  const row = await c.env.DB.prepare("INSERT INTO friends (id, user_id, name, token, created_at) VALUES (?, ?, ?, ?, ?) RETURNING *")
    .bind(crypto.randomUUID(), c.get("userId"), name, randomToken(), new Date().toISOString())
    .first<FriendRow>();
  return c.json(toFriendLink(row!), 201);
});

owner.patch("/friends/:id", async (c) => {
  const { action } = parseFields(await readJson(c), { action: oneOf("操作", ["revoke", "reissue"]) });
  if (!action) throw badRequest("操作を指定してください");
  // 止める（すでに止めていれば日時はそのまま）／新しいトークンに替える（古いものはすぐ使えなくなる。止めていた場合は再び有効になる）
  const statement =
    action === "revoke"
      ? c.env.DB.prepare("UPDATE friends SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND user_id = ? RETURNING *").bind(new Date().toISOString(), c.req.param("id"), c.get("userId"))
      : c.env.DB.prepare("UPDATE friends SET token = ?, revoked_at = NULL WHERE id = ? AND user_id = ? RETURNING *").bind(randomToken(), c.req.param("id"), c.get("userId"));
  const row = await statement.first<FriendRow>();
  if (!row) throw ownerNotFound("この友達");
  return c.json(toFriendLink(row));
});

// ---- 教えてリンク ----

owner.get("/questions", async (c) => c.json<QuestionsResponse>({ questions: await listQuestions(c.env.DB, c.get("userId")) }));

owner.post("/questions", async (c) => {
  const { body } = parseFields(await readJson(c), { body: text("質問", 200, { min: 1 }) });
  if (!body) throw badRequest("質問を入力してください");
  const now = new Date();
  const id = crypto.randomUUID();
  await c.env.DB.prepare("INSERT INTO questions (id, user_id, body, token, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, c.get("userId"), body, randomToken(), now.toISOString(), new Date(now.getTime() + QUESTION_DAYS * 86_400_000).toISOString())
    .run();
  return c.json<Question>((await listQuestions(c.env.DB, c.get("userId"), id))[0]!, 201);
});

owner.patch("/questions/:id", async (c) => {
  const { action } = parseFields(await readJson(c), { action: oneOf("操作", ["close"]) });
  if (!action) throw badRequest("操作を指定してください");
  const id = c.req.param("id");
  // すでに締め切っていれば日時はそのまま
  const { meta } = await c.env.DB.prepare("UPDATE questions SET closed_at = COALESCE(closed_at, ?) WHERE id = ? AND user_id = ?")
    .bind(new Date().toISOString(), id, c.get("userId"))
    .run();
  if (meta.changes === 0) throw ownerNotFound("この質問");
  return c.json<Question>((await listQuestions(c.env.DB, c.get("userId"), id))[0]!);
});
