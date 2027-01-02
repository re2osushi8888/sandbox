import type { PhotoId, PlaceId, QuestionId, UserId } from "../domain/ids";
import { type Address, type Area, type GoogleLink, type Month, type Note, type Place, type PlaceDetails, type PlaceName, type Position, type Reason, type SourceName, type Tag, TAG_KINDS, type TagKind, type Tags } from "../domain/place";
import { ANSWER_LIMIT } from "../domain/question";
import type { Timestamp } from "../domain/time";
import type { PlacesPort } from "../ports/places";
import { PHOTO_COLUMNS, type PhotoRow, toStoredPhoto } from "./photoRow";

// 友達向け（sharedBook）と自分向けで共有する、タグと写真の取り出し方。p は places
export const TAGS_JSON = `(SELECT json_group_array(json_object('kind', kind, 'name', name))
       FROM (SELECT kind, name FROM place_tags WHERE place_id = p.id ORDER BY name))`;
export const PHOTO_IDS_JSON = `(SELECT json_group_array(id)
       FROM (SELECT id FROM photos WHERE place_id = p.id ORDER BY position))`;

// 行の値は、入れるときに domain の型を通し、表の CHECK も守っているので、読むときは形だけを変える
export const tagsFrom = (json: string): Tags => {
  const tags = JSON.parse(json) as { kind: TagKind; name: Tag }[];
  const named = (kind: TagKind) => tags.filter((tag) => tag.kind === kind).map((tag) => tag.name);
  return { genre: named("genre"), scene: named("scene") };
};
export const photoIdsFrom = (json: string) => JSON.parse(json) as PhotoId[];
export const positionFrom = ({ lat, lon }: { lat: Position["lat"] | null; lon: Position["lon"] | null }): Position | null =>
  lat === null || lon === null ? null : { lat, lon };

interface PlaceRow {
  id: PlaceId;
  status: "want" | "went";
  visibility: "private" | "friends";
  name: PlaceName;
  note: Note;
  lat: Position["lat"] | null;
  lon: Position["lon"] | null;
  area: Area | null;
  address: Address | null;
  google_url: GoogleLink | null;
  reason: Reason;
  source_name: SourceName | null;
  visited_month: Month | null;
  went_at: Timestamp | null;
  created_at: Timestamp;
  ai_name: string | null;
  ai_batch: string | null;
  tags: string;
  photo_ids: string;
}

const SELECT = `
  SELECT p.id, p.status, p.visibility, p.name, p.note, p.lat, p.lon, p.area, p.address, p.google_url,
         p.reason, p.source_name, p.visited_month, p.went_at, p.created_at, p.ai_name, p.ai_batch,
         ${TAGS_JSON} AS tags, ${PHOTO_IDS_JSON} AS photo_ids
  FROM places p`;

function toPlace(row: PlaceRow): Place {
  const kept = {
    id: row.id,
    name: row.name,
    note: row.note,
    reason: row.reason,
    position: positionFrom(row),
    area: row.area,
    address: row.address,
    googleUrl: row.google_url,
    sourceName: row.source_name,
    visitedMonth: row.visited_month,
    tags: tagsFrom(row.tags),
    photoIds: photoIdsFrom(row.photo_ids),
    createdAt: row.created_at,
    ...(row.ai_name !== null && row.ai_batch !== null ? { ai: { name: row.ai_name, batch: row.ai_batch } } : {}),
  };
  return row.status === "want"
    ? { ...kept, status: "want", visibility: "private" }
    : { ...kept, status: "went", visibility: row.visibility, wentAt: row.went_at ?? row.created_at };
}

/** 中身の項目と列の対応。座標は2列、タグは別の表なので入らない */
const COLUMN_OF = {
  name: "name",
  area: "area",
  address: "address",
  googleUrl: "google_url",
  note: "note",
  reason: "reason",
  sourceName: "source_name",
  visitedMonth: "visited_month",
} as const satisfies { [Key in Exclude<keyof PlaceDetails, "position" | "tags">]: string };
const COLUMNS = Object.entries(COLUMN_OF) as [keyof typeof COLUMN_OF, string][];

/** 持ち主が触った場所は、AI の印を外す。where は places の条件 */
export const CLEAR_AI_MARK = "UPDATE places SET ai_name = NULL, ai_batch = NULL WHERE";

export const d1Places = (db: D1Database): PlacesPort => {
  /** SELECT の形にしてあるのは、入れてよい条件（回答の件数上限、まだ写していないこと）を WHERE で付けて1文で入れるため */
  const insert = (owner: UserId, place: Place, { question = null, where = "", values = [] }: { question?: QuestionId | null; where?: string; values?: unknown[] } = {}) =>
    db
      .prepare(
        `INSERT INTO places (id, user_id, status, visibility, lat, lon, went_at, created_at, question_id, ${COLUMNS.map(([, column]) => column).join(", ")})
         SELECT ${Array(9 + COLUMNS.length).fill("?").join(", ")} ${where}`,
      )
      .bind(
        place.id,
        owner,
        place.status,
        place.visibility,
        place.position?.lat ?? null,
        place.position?.lon ?? null,
        place.status === "went" ? place.wentAt : null,
        place.createdAt,
        question,
        ...COLUMNS.map(([key]) => place[key]),
        ...values,
      );

  /** 自分の場所。from があれば、状態と公開範囲がそのままのときに限る */
  const target = (owner: UserId, id: PlaceId, from?: Place) => ({
    where: `id = ? AND user_id = ?${from ? " AND status = ? AND visibility = ?" : ""}`,
    values: [id, owner, ...(from ? [from.status, from.visibility] : [])],
  });

  /** 書いた種類のタグだけ入れ替える */
  const replaceTags = (owner: UserId, id: PlaceId, tags: Partial<Tags>, from?: Place) =>
    TAG_KINDS.flatMap((kind) => {
      const names = tags[kind];
      if (!names) return [];
      const { where, values } = target(owner, id, from);
      return [
        db.prepare(`DELETE FROM place_tags WHERE kind = ? AND place_id IN (SELECT id FROM places WHERE ${where})`).bind(kind, ...values),
        ...names.map((name) => db.prepare(`INSERT INTO place_tags (place_id, kind, name) SELECT id, ?, ? FROM places WHERE ${where}`).bind(kind, name, ...values)),
      ];
    });

  return {
    list: async (owner) => {
      const { results } = await db.prepare(`${SELECT} WHERE p.user_id = ? ORDER BY COALESCE(p.went_at, p.created_at) DESC, p.id DESC`).bind(owner).all<PlaceRow>();
      return results.map(toPlace);
    },

    find: async (owner, id) => {
      const row = await db.prepare(`${SELECT} WHERE p.id = ? AND p.user_id = ?`).bind(id, owner).first<PlaceRow>();
      return row && toPlace(row);
    },

    add: async (owner, place) => {
      await db.batch([insert(owner, place), ...replaceTags(owner, place.id, place.tags)]);
    },

    addByAi: async (owner, place, { keyName, batch, dedupe }) => {
      const results = await db.batch<{ id: PlaceId }>([
        insert(owner, place, { where: "WHERE NOT EXISTS (SELECT 1 FROM places WHERE user_id = ? AND ai_dedupe = ?)", values: [owner, dedupe] }),
        db.prepare("UPDATE places SET ai_name = ?, ai_batch = ?, ai_dedupe = ? WHERE id = ? AND user_id = ?").bind(keyName, batch, dedupe, place.id, owner),
        ...replaceTags(owner, place.id, place.tags),
        db.prepare("SELECT id FROM places WHERE user_id = ? AND ai_dedupe = ?").bind(owner, dedupe),
      ]);
      return results.at(-1)!.results[0]!.id;
    },

    addAnswer: async ({ id, owner }, place) => {
      const { meta } = await insert(owner, place, { question: id, where: "WHERE (SELECT COUNT(*) FROM places WHERE question_id = ?) < ?", values: [id, ANSWER_LIMIT] }).run();
      return meta.changes > 0 ? "added" : "full";
    },

    addCopy: async (viewer, place, source) => {
      // 前に足してあれば places に行が入らず、続く文も、その行を探すので何もしない
      const results = await db.batch<{ place_id: PlaceId }>([
        insert(viewer, place, { where: "WHERE NOT EXISTS (SELECT 1 FROM place_copies WHERE user_id = ? AND source_id = ?)", values: [viewer, source] }),
        db.prepare("INSERT INTO place_copies (user_id, source_id, place_id) SELECT user_id, ?, id FROM places WHERE id = ? AND user_id = ?").bind(source, place.id, viewer),
        ...replaceTags(viewer, place.id, place.tags),
        db.prepare("SELECT place_id FROM place_copies WHERE user_id = ? AND source_id = ?").bind(viewer, source),
      ]);
      return results.at(-1)!.results[0]!.place_id;
    },

    copiedSources: async (viewer) => {
      const { results } = await db.prepare("SELECT source_id FROM place_copies WHERE user_id = ?").bind(viewer).all<{ source_id: PlaceId }>();
      return results.map((row) => row.source_id);
    },

    update: async (owner, id, { details, move }) => {
      const set: [column: string, value: unknown][] = COLUMNS.flatMap(([key, column]) => (details[key] === undefined ? [] : [[column, details[key]]]));
      if (details.position !== undefined) set.push(["lat", details.position?.lat ?? null], ["lon", details.position?.lon ?? null]);
      if (move) {
        set.push(["status", move.to.status], ["visibility", move.to.visibility], ["went_at", move.to.status === "went" ? move.to.wentAt : null]);
      }
      const { where, values } = target(owner, id, move?.from);
      // 状態を書き換える UPDATE は最後。先の文も同じ条件を見るので、条件が外れていれば、どれも何もしない
      const statements = [
        ...replaceTags(owner, id, details.tags ?? {}, move?.from),
        ...(set.length ? [db.prepare(`UPDATE places SET ${set.map(([column]) => `${column} = ?`).join(", ")} WHERE ${where}`).bind(...set.map(([, value]) => value), ...values)] : []),
      ];
      if (!statements.length) return "saved";
      const results = await db.batch(statements);
      return move && results.at(-1)!.meta.changes === 0 ? "stale" : "saved";
    },

    remove: async (owner, id) => {
      const { results } = await db
        .prepare(`SELECT ${PHOTO_COLUMNS} FROM photos ph JOIN places p ON p.id = ph.place_id WHERE p.id = ? AND p.user_id = ?`)
        .bind(id, owner)
        .all<PhotoRow>();
      // 写真とタグの行は ON DELETE CASCADE で一緒に消える
      const { meta } = await db.prepare("DELETE FROM places WHERE id = ? AND user_id = ?").bind(id, owner).run();
      return meta.changes > 0 ? results.map(toStoredPhoto) : null;
    },

    confirm: async (owner, id) => {
      const { meta } = await db.prepare(`${CLEAR_AI_MARK} id = ? AND user_id = ?`).bind(id, owner).run();
      return meta.changes > 0 ? "confirmed" : "missing";
    },

    confirmBatch: async (owner, batch) => {
      await db.prepare(`${CLEAR_AI_MARK} ai_batch = ? AND user_id = ?`).bind(batch, owner).run();
    },

    removeBatch: async (owner, batch) => {
      // 写真を足した場所は印が外れているので、ふつうは空。念のため、消す前に読む
      const [photos, removed] = await db.batch([
        db.prepare(`SELECT ${PHOTO_COLUMNS} FROM photos ph JOIN places p ON p.id = ph.place_id WHERE p.ai_batch = ? AND p.user_id = ?`).bind(batch, owner),
        db.prepare("DELETE FROM places WHERE ai_batch = ? AND user_id = ? RETURNING id").bind(batch, owner),
      ]);
      return { removed: removed!.results.length, photos: (photos!.results as PhotoRow[]).map(toStoredPhoto) };
    },

    countTags: async (owner) => {
      const { results } = await db
        .prepare("SELECT t.kind, t.name, COUNT(*) AS count FROM place_tags t JOIN places p ON p.id = t.place_id WHERE p.user_id = ? GROUP BY t.kind, t.name ORDER BY count DESC, t.name")
        .bind(owner)
        .all<{ kind: TagKind; name: string; count: number }>();
      return results;
    },
  };
};
