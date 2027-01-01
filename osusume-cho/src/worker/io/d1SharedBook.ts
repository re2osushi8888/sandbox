import type { PlaceId } from "../domain/ids";
import type { Address, Area, GoogleLink, Month, Note, PlaceName, Position } from "../domain/place";
import { hasPlaces, type SharedPlace } from "../domain/sharedBook";
import type { SharedBookPort } from "../ports/sharedBook";
import { type ListRow, listsSql, toPlaceList } from "./d1Lists";
import { PHOTO_IDS_JSON, photoIdsFrom, positionFrom, TAGS_JSON, tagsFrom } from "./d1Places";
import { PHOTO_COLUMNS, type PhotoRow, toStoredPhoto } from "./photoRow";

// 友達に見せてよい場所の条件。友達向けのクエリは全部これを通す（ここ以外に書かない）
const VISIBLE_TO_FRIENDS = "p.status = 'went' AND p.visibility = 'friends'";

interface SharedRow {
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
const PLACES_SQL = `
  SELECT p.id, p.name, p.note, p.lat, p.lon, p.area, p.address, p.visited_month, p.google_url,
    ${TAGS_JSON} AS tags, ${PHOTO_IDS_JSON} AS photo_ids
  FROM places p
  WHERE p.user_id = ? AND ${VISIBLE_TO_FRIENDS}
  ORDER BY p.went_at DESC, p.id DESC`;

const LISTS_SQL = listsSql(VISIBLE_TO_FRIENDS);

const PHOTO_SQL = `
  SELECT ${PHOTO_COLUMNS} FROM photos ph JOIN places p ON p.id = ph.place_id
  WHERE ph.id = ? AND p.user_id = ? AND ${VISIBLE_TO_FRIENDS}`;

const toSharedPlace = (row: SharedRow): SharedPlace => ({
  // VISIBLE_TO_FRIENDS を通った行だけが来る
  status: "went",
  visibility: "friends",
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
});
