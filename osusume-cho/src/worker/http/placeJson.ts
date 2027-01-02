import { regionOf } from "../../shared/region";
import type { OwnerPlace } from "../../shared/types";
import type { InputError } from "../domain/errors";
import { mapsUrlOf } from "../domain/maps";
import { address, area, googleLink, latitude, longitude, type NewPlace, NO_NOTE, NO_REASON, note, type Place, type PlaceChange, placeName, type Position, reason, sourceName, tagList, visitedMonth } from "../domain/place";
import { err, ok, type Result } from "../domain/result";
import { nullable, oneOf, type ParsedBy, type Parser } from "../domain/values";
import { fieldsOf } from "./body";

// 場所と JSON の行き来

// 追加では公開範囲を受け取らない（知らない項目として断る）。必ず「自分だけ」から始まる
const newPlaceFields = {
  status: oneOf("状態", ["want", "went"]),
  name: placeName,
  lat: nullable(latitude),
  lon: nullable(longitude),
  area,
  address,
  googleUrl: googleLink,
  note,
  reason,
  sourceName,
  visitedMonth,
  tags: fieldsOf({ genre: tagList("ジャンル"), scene: tagList("シーン") }, "ラベル"),
};
export const placeFields = { ...newPlaceFields, visibility: oneOf("公開範囲", ["private", "friends"]) };

type Coordinates = { readonly lat?: Position["lat"] | null; readonly lon?: Position["lon"] | null };
/** 緯度と経度は、両方そろっているか、両方 null か、両方書かない（undefined）かのどれか */
function positionOf({ lat, lon }: Coordinates): Result<Position | null | undefined, InputError> {
  if (lat === undefined && lon === undefined) return ok(undefined);
  if (lat === null && lon === null) return ok(null);
  return lat == null || lon == null ? err({ kind: "half_position" }) : ok({ lat, lon });
}

const parseNewFields = fieldsOf(newPlaceFields);
export const parseNewPlace: Parser<NewPlace> = (body) => {
  const fields = parseNewFields(body);
  if (!fields.ok) return fields;
  const { status, name, note, reason, area = null, address = null, googleUrl = null, sourceName = null, visitedMonth = null, tags } = fields.value;
  if (!status) return err({ kind: "status_required" });
  if (!name) return err({ kind: "empty", label: "店名" });
  const position = positionOf(fields.value);
  if (!position.ok) return position;
  return ok({
    status,
    details: {
      name,
      note: note ?? NO_NOTE,
      reason: reason ?? NO_REASON,
      position: position.value ?? null,
      area,
      address,
      googleUrl,
      sourceName,
      visitedMonth,
      tags: { genre: tags?.genre ?? [], scene: tags?.scene ?? [] },
    },
  });
};

/** 書かれた項目を、中身の変更と、状態・公開範囲の希望に分ける */
export function toPlaceChange(fields: Partial<{ [Key in keyof typeof placeFields]: ParsedBy<(typeof placeFields)[Key]> }>): Result<PlaceChange, InputError> {
  if (Object.keys(fields).length === 0) return err({ kind: "no_changes" });
  const position = positionOf(fields);
  if (!position.ok) return position;
  const { status, visibility, lat: _lat, lon: _lon, ...details } = fields;
  return ok({
    details: position.value === undefined ? details : { ...details, position: position.value },
    sharing: status || visibility ? { status, visibility } : null,
  });
}

const parseChangeFields = fieldsOf(placeFields);
export const parsePlaceChange: Parser<PlaceChange> = (body) => {
  const fields = parseChangeFields(body);
  return fields.ok ? toPlaceChange(fields.value) : fields;
};

export function toOwnerPlace(place: Place): OwnerPlace {
  const { pref, city } = regionOf(place.address);
  const sharing = place.status === "went" ? ({ status: "went", visibility: place.visibility } as const) : ({ status: "want", visibility: "private" } as const);
  return {
    ...sharing,
    id: place.id,
    name: place.name,
    note: place.note,
    lat: place.position?.lat ?? null,
    lon: place.position?.lon ?? null,
    area: place.area,
    pref,
    city,
    address: place.address,
    reason: place.reason,
    sourceName: place.sourceName,
    visitedMonth: place.visitedMonth,
    tags: { genre: [...place.tags.genre], scene: [...place.tags.scene] },
    photoIds: [...place.photoIds],
    mapsUrl: mapsUrlOf(place),
    createdAt: place.createdAt,
    ...(place.ai ? { ai: place.ai } : {}),
  };
}
