import type { PlaceCandidate } from "../../shared/types";
import type { MapUnavailable } from "../domain/errors";
import type { GoogleUrl } from "../domain/maps";
import type { Position } from "../domain/place";
import type { Result } from "../domain/result";
import type { Timestamp } from "../domain/time";

export interface GeocoderPort {
  readonly search: (query: string) => Promise<Result<PlaceCandidate[], MapUnavailable>>;
  /** 座標の場所。無ければ空 */
  readonly reverse: (at: Position) => Promise<Result<PlaceCandidate[], MapUnavailable>>;
}

export interface SearchCachePort {
  /** since より後に保存したものだけ */
  readonly find: (key: string, since: Timestamp) => Promise<PlaceCandidate[] | null>;
  readonly save: (key: string, candidates: readonly PlaceCandidate[], now: Timestamp) => Promise<void>;
}

export interface MapsLinksPort {
  /** リダイレクトを1つだけ辿る。行き先が無ければ null。次へ進む前に、呼んだ側が行き先を GoogleUrl か確かめる */
  readonly nextHop: (url: GoogleUrl) => Promise<Result<URL | null, MapUnavailable>>;
}
