import type { PlaceId } from "../domain/ids";
import type { Address, Area, GoogleLink, Month, Note, PlaceName, Position } from "../domain/place";
import { hasPlaces, type ListedPlace, type SharedPlace } from "../domain/sharedBook";
import type { SharedBookPort } from "../ports/sharedBook";
import { type ListRow, listsSql, toPlaceList } from "./d1Lists";
import { PHOTO_IDS_JSON, photoIdsFrom, positionFrom, TAGS_JSON, tagsFrom } from "./d1Places";
import { PHOTO_COLUMNS, type PhotoRow, toStoredPhoto } from "./photoRow";

// 友達に見せてよい場所の条件。友達向けのクエリは全部これを通す（ここ以外に書かない）
export const VISIBLE_TO_FRIENDS = "p.status = 'went' AND p.visibility = 'friends'";

// リストのリンクだけは「行きたい」も見せる（一緒に行く相談に使う）。友達の帳面には使わない
const VISIBLE_IN_LIST_LINK = `(p.status = 'want' OR (${VISIBLE_TO_FRIENDS}))`;

interface SharedRow {
  status: "went" | "want";
  id: PlaceId;
  name: PlaceName;
  note: Note;
  lat: Position["lat"] | null;
  lon: Position["lon"] | null;
  area: Area | null;
  address: Address | null;
  visited_month: Month | null;
  google_url: GoogleLink | null;
  tags: string;
  photo_ids: string;
}

// 友達に返さない列（reason, source_name など）は SELECT しない
const placesSql = (visible: string, and = "") => `
  SELECT p.status, p.id, p.name, p.note, p.lat, p.lon, p.area, p.address, p.visited_month, p.google_url,
    ${TAGS_JSON} AS tags, ${PHOTO_IDS_JSON} AS photo_ids
  FROM places p
  WHERE p.user_id = ? AND ${visible} ${and}
  ORDER BY p.went_at DESC, p.id DESC`;
const PLACES_SQL = placesSql(VISIBLE_TO_FRIENDS);

const LISTS_SQL = listsSql(VISIBLE_TO_FRIENDS);

const photoSql = (visible: string) => `
  SELECT ${PHOTO_COLUMNS} FROM photos ph JOIN places p ON p.id = ph.place_id
  WHERE ph.id = ? AND p.user_id = ? AND ${visible}`;
const PHOTO_SQL = photoSql(VISIBLE_TO_FRIENDS);

// リストのリンク用。そのリストの中だけに絞る
const IN_LIST = "EXISTS (SELECT 1 FROM list_places lp WHERE lp.list_id = ? AND lp.place_id = p.id)";
const LIST_PLACES_SQL = placesSql(VISIBLE_IN_LIST_LINK, `AND ${IN_LIST}`);
const LIST_SQL = listsSql(VISIBLE_IN_LIST_LINK, "AND l.id = ?");
const LIST_PHOTO_SQL = `${photoSql(VISIBLE_IN_LIST_LINK)} AND ${IN_LIST}`;

const detailsOf = (row: SharedRow) => ({
  id: row.id,
  name: row.name,
  note: row.note,
  position: positionFrom(row),
  area: row.area,
  address: row.address,
  visitedMonth: row.visited_month,
  googleUrl: row.google_url,
  tags: tagsFrom(row.tags),
  photoIds: photoIdsFrom(row.photo_ids),
});

// VISIBLE_TO_FRIENDS を通った行だけが来る
const toSharedPlace = (row: SharedRow): SharedPlace => ({ status: "went", visibility: "friends", ...detailsOf(row) });

// VISIBLE_IN_LIST_LINK を通った行だけが来る。「行きたい」に行った月が残っていても出さない
const toListedPlace = (row: SharedRow): ListedPlace =>
  row.status === "want" ? { status: "want", visibility: "private", ...detailsOf(row), visitedMonth: null } : toSharedPlace(row);

export const d1SharedBook = (db: D1Database): SharedBookPort => ({
  read: async (owner) => {
    const [users, places, lists] = await db.batch([
      db.prepare("SELECT name FROM users WHERE id = ?").bind(owner),
      db.prepare(PLACES_SQL).bind(owner),
      db.prepare(LISTS_SQL).bind(owner),
    ]);
    return {
      ownerName: (users!.results[0] as { name: string }).name,
      places: (places!.results as SharedRow[]).map(toSharedPlace),
      lists: (lists!.results as ListRow[]).map(toPlaceList).filter(hasPlaces),
    };
  },

  findPhoto: async (owner, id) => {
    const row = await db.prepare(PHOTO_SQL).bind(id, owner).first<PhotoRow>();
    return row && toStoredPhoto(row);
  },

  readList: async (owner, listId) => {
    const [users, places, lists] = await db.batch([
      db.prepare("SELECT name FROM users WHERE id = ?").bind(owner),
      db.prepare(LIST_PLACES_SQL).bind(owner, listId),
      db.prepare(LIST_SQL).bind(owner, listId),
    ]);
    const list = (lists!.results as ListRow[]).map(toPlaceList).filter(hasPlaces)[0];
    if (!list) return null;
    const byId = new Map((places!.results as SharedRow[]).map((row) => [row.id, toListedPlace(row)]));
    return { ownerName: (users!.results[0] as { name: string }).name, list, places: list.placeIds.flatMap((id) => byId.get(id) ?? []) };
  },

  findListPhoto: async (owner, listId, id) => {
    const row = await db.prepare(LIST_PHOTO_SQL).bind(id, owner, listId).first<PhotoRow>();
    return row && toStoredPhoto(row);
  },
});
