import type { PhotoUrl } from "../lib/api";
import { type AnyPlace, placeEmoji } from "../lib/filter";

/**
 * 小さな正方形のサムネイル（写真は小さな版）。写真が無ければ、タグの絵文字。
 * 最初に見えている行は、lazy にせず読む（high なら、さらに優先して読む）
 */
export function PlaceThumb({ place, photoUrl, className = "", load = "lazy" }: { place: AnyPlace; photoUrl: PhotoUrl; className?: string; load?: "lazy" | "eager" | "high" }) {
  const photo = place.photoIds[0];
  if (photo) {
    return <img className={`thumb ${className}`} src={photoUrl(photo, "small")} alt="" loading={load === "lazy" ? "lazy" : "eager"} fetchPriority={load === "high" ? "high" : undefined} decoding="async" />;
  }
  return (
    <span className={`thumb thumb-ph ${className}`} aria-hidden="true">
      {placeEmoji(place)}
    </span>
  );
}
