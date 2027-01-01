import { type AnyPlace, placeEmoji } from "../lib/filter";

/** 小さな正方形のサムネイル。写真が無ければ、タグの絵文字 */
export function PlaceThumb({ place, photoUrl, className = "" }: { place: AnyPlace; photoUrl: (id: string) => string; className?: string }) {
  const photo = place.photoIds[0];
  if (photo) return <img className={`thumb ${className}`} src={photoUrl(photo)} alt="" loading="lazy" decoding="async" />;
  return (
    <span className={`thumb thumb-ph ${className}`} aria-hidden="true">
      {placeEmoji(place)}
    </span>
  );
}
