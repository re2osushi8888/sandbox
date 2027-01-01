import type { OwnerPlace, Tags } from "../shared/types";
import { regionOf } from "../shared/region";
import { badRequest } from "./http";
import { mapsUrlOf } from "./maps";

export const TAG_KINDS = ["genre", "scene"] as const;

// 友達向け（friends.ts）と自分向けで共有する、タグと写真の取り出し方
export const TAGS_JSON = `(SELECT json_group_array(json_object('kind', kind, 'name', name))
       FROM (SELECT kind, name FROM place_tags WHERE place_id = p.id ORDER BY name))`;
export const PHOTO_IDS_JSON = `(SELECT json_group_array(id)
       FROM (SELECT id FROM photos WHERE place_id = p.id ORDER BY position))`;

export function parseTags(json: string): Tags {
  const tags: Tags = { genre: [], scene: [] };
  for (const tag of JSON.parse(json) as { kind: keyof Tags; name: string }[]) tags[tag.kind].push(tag.name);
  return tags;
}

interface OwnerRow {
  id: string;
  status: "want" | "went";
  visibility: "private" | "friends";
  name: string;
  note: string;
  lat: number | null;
  lon: number | null;
  area: string | null;
  address: string | null;
  google_url: string | null;
  reason: string;
  source_name: string | null;
  visited_month: string | null;
  created_at: string;
  tags: string;
  photo_ids: string;
}

const OWNER_SQL = `
  SELECT p.id, p.status, p.visibility, p.name, p.note, p.lat, p.lon, p.area, p.address, p.google_url,
         p.reason, p.source_name, p.visited_month, p.created_at,
         ${TAGS_JSON} AS tags, ${PHOTO_IDS_JSON} AS photo_ids
  FROM places p`;

function toOwnerPlace(row: OwnerRow): OwnerPlace {
  const { pref, city } = regionOf(row.address);
  const sharing =
    row.status === "went"
      ? ({ status: "went", visibility: row.visibility } as const)
      : ({ status: "want", visibility: "private" } as const);
  return {
    ...sharing,
    id: row.id,
    name: row.name,
    note: row.note,
    lat: row.lat,
    lon: row.lon,
    area: row.area,
    pref,
    city,
    address: row.address,
    reason: row.reason,
    sourceName: row.source_name,
    visitedMonth: row.visited_month,
    tags: parseTags(row.tags),
    photoIds: JSON.parse(row.photo_ids) as string[],
    mapsUrl: mapsUrlOf(row),
    createdAt: row.created_at,
  };
}

export async function listOwnerPlaces(db: D1Database, userId: string): Promise<OwnerPlace[]> {
  const { results } = await db
    .prepare(`${OWNER_SQL} WHERE p.user_id = ? ORDER BY COALESCE(p.went_at, p.created_at) DESC, p.id DESC`)
    .bind(userId)
    .all<OwnerRow>();
  return results.map(toOwnerPlace);
}

export async function getOwnerPlace(db: D1Database, userId: string, id: string): Promise<OwnerPlace | null> {
  const row = await db.prepare(`${OWNER_SQL} WHERE p.id = ? AND p.user_id = ?`).bind(id, userId).first<OwnerRow>();
  return row && toOwnerPlace(row);
}

export interface NewPlaceRow {
  id: string;
  userId: string;
  status: "want" | "went";
  name: string;
  note: string;
  lat: number | null;
  lon: number | null;
  area: string | null;
  address: string | null;
  googleUrl: string | null;
  reason: string;
  sourceName: string | null;
  visitedMonth: string | null;
  questionId: string | null;
  wentAt: string | null;
}

// 新しい場所は必ず「自分だけ」から始まる（公開範囲を受け取らない）。
// SELECT の形にしてあるのは、回答の件数上限を WHERE で付けて1文で入れるため
export const INSERT_PLACE = `INSERT INTO places (id, user_id, status, visibility, name, note, lat, lon, area, address, google_url,
  reason, source_name, visited_month, question_id, went_at)
  SELECT ?, ?, ?, 'private', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?`;

export function placeValues(p: NewPlaceRow): unknown[] {
  return [p.id, p.userId, p.status, p.name, p.note, p.lat, p.lon, p.area, p.address, p.googleUrl, p.reason, p.sourceName, p.visitedMonth, p.questionId, p.wentAt];
}

export function insertPlaceStatements(db: D1Database, place: NewPlaceRow, tags: Partial<Tags>): D1PreparedStatement[] {
  return [db.prepare(INSERT_PLACE).bind(...placeValues(place)), ...tagStatements(db, place.id, tags)];
}

/** 書いた種類のタグだけ入れ替える */
function tagStatements(db: D1Database, placeId: string, tags: Partial<Tags>): D1PreparedStatement[] {
  return TAG_KINDS.flatMap((kind) => {
    const names = tags[kind];
    if (!names) return [];
    return [
      db.prepare("DELETE FROM place_tags WHERE place_id = ? AND kind = ?").bind(placeId, kind),
      ...names.map((name) =>
        db.prepare("INSERT INTO place_tags (place_id, kind, name) VALUES (?, ?, ?)").bind(placeId, kind, name),
      ),
    ];
  });
}

export interface PlaceUpdate {
  status?: "want" | "went";
  visibility?: "private" | "friends";
  name?: string;
  lat?: number | null;
  lon?: number | null;
  area?: string | null;
  address?: string | null;
  googleUrl?: string | null;
  note?: string;
  reason?: string;
  sourceName?: string | null;
  visitedMonth?: string | null;
  tags?: Partial<Tags>;
}

const COLUMN_OF = {
  name: "name",
  lat: "lat",
  lon: "lon",
  area: "area",
  address: "address",
  googleUrl: "google_url",
  note: "note",
  reason: "reason",
  sourceName: "source_name",
  visitedMonth: "visited_month",
} as const;

type Sharing = { status: "want" | "went"; visibility: "private" | "friends" };

/**
 * 状態と公開範囲の移り変わり。「行きたい」は常に自分だけ、「行った！」にした直後も自分だけ。
 * 公開は、すでに「行った」の場所にだけできる
 */
export function resolveSharing(
  current: Sharing,
  patch: Pick<PlaceUpdate, "status" | "visibility">,
  now: string,
): Sharing & { wentAt: string | null | undefined } {
  const status = patch.status ?? current.status;
  if (status === "want") {
    if (patch.visibility === "friends") throw badRequest("「行きたい」の場所は友達に見せられません");
    return { status, visibility: "private", wentAt: current.status === "went" ? null : undefined };
  }
  if (current.status === "want") {
    if (patch.visibility === "friends") {
      throw badRequest("「行った」にしたあとで、友達への公開を選んでください");
    }
    return { status, visibility: "private", wentAt: now };
  }
  return { status, visibility: patch.visibility ?? current.visibility, wentAt: undefined };
}

/** 場所を更新する。無い（ほかの人の場所も含む）なら false。場所とタグは1つの batch で書き、途中までの保存を残さない */
export async function updatePlace(db: D1Database, userId: string, id: string, patch: PlaceUpdate, now: string): Promise<boolean> {
  const current = await db.prepare("SELECT status, visibility FROM places WHERE id = ? AND user_id = ?").bind(id, userId).first<Sharing>();
  if (!current) return false;

  const sets: string[] = [];
  const binds: unknown[] = [];
  for (const [key, column] of Object.entries(COLUMN_OF)) {
    const value = patch[key as keyof typeof COLUMN_OF];
    if (value === undefined) continue;
    sets.push(`${column} = ?`);
    binds.push(value);
  }
  if (patch.status !== undefined || patch.visibility !== undefined) {
    const next = resolveSharing(current, patch, now);
    sets.push("status = ?", "visibility = ?");
    binds.push(next.status, next.visibility);
    if (next.wentAt !== undefined) {
      sets.push("went_at = ?");
      binds.push(next.wentAt);
    }
  }

  const statements = [
    ...(sets.length ? [db.prepare(`UPDATE places SET ${sets.join(", ")} WHERE id = ?`).bind(...binds, id)] : []),
    ...tagStatements(db, id, patch.tags ?? {}),
    // リストに入れられるのは「行った」だけ
    ...(patch.status === "want" ? [db.prepare("DELETE FROM list_places WHERE place_id = ?").bind(id)] : []),
  ];
  await db.batch(statements);
  return true;
}
