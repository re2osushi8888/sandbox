import { shift } from "../domain/time";
import { areaCandidates } from "../../shared/region";
import { ListId, PlaceId, type UserId } from "../domain/ids";
import type { KeyHolder } from "../domain/apiKey";
import type { ListName } from "../domain/list";
import { type Address, type Area, type GoogleLink, NO_NOTE, NO_REASON, type Place, type PlaceName, type Position, type Reason, startPlace, type Tag, TAG_KINDS, type Tags } from "../domain/place";
import { dedupeKey, type Identity, isCoarse, nameKey, samePlace } from "../domain/samePlace";
import type { ListsPort } from "../ports/lists";
import type { PlacesPort } from "../ports/places";
import type { ListAddition, ProposalsPort } from "../ports/proposals";
import type { NewId, Now } from "../ports/system";
import type { SearchPlaces } from "./search";

// AI（MCP）が登録するときの流れ。作るのは、いつも自分だけの「行きたい」

export interface Suggestion {
  readonly name: PlaceName;
  readonly area: Area | null;
  readonly address: Address | null;
  readonly position: Position | null;
  /** 渡された座標が、だいたいの位置 */
  readonly approximate: boolean;
  readonly googleUrl: GoogleLink | null;
  readonly reason: Reason | null;
  readonly tags: Tags;
}

export interface Outcome {
  readonly result: "added" | "already";
  readonly id: PlaceId;
  readonly name: string;
  readonly status: Place["status"];
  /** 地図のピンが無い */
  readonly noPin: boolean;
  readonly newTags: string[];
}

const identityOf = (p: Place): Identity => ({ name: p.name, position: p.position, area: p.area, address: p.address, googleUrl: p.googleUrl });

/** 渡された座標か、Google マップのリンクから読んだ座標。確かでなければ null */
async function locate(search: SearchPlaces, { position, approximate, googleUrl, address }: Suggestion): Promise<{ position: Position | null; address: Address | null }> {
  if (position || approximate || !googleUrl) return { position: approximate || (position && isCoarse(position)) ? null : position, address };
  const found = await search(googleUrl).catch(() => null);
  const hit = found?.ok ? found.value[0] : undefined;
  if (!hit) return { position: null, address };
  const at = { lat: hit.lat, lon: hit.lon } as Position;
  return { position: hit.approximate || isCoarse(at) ? null : at, address: address ?? (hit.address as Address | null) };
}

/** 幅や大文字小文字だけが違うタグは、いまある書き方に寄せる */
function settleTags(tags: Tags, known: Map<string, string>) {
  const added: string[] = [];
  const settled = Object.fromEntries(
    TAG_KINDS.map((kind) => {
      const names = tags[kind].map((tag) => {
        const key = `${kind}:${nameKey(tag)}`;
        const existing = known.get(key);
        if (existing) return existing as Tag;
        const name = tag.normalize("NFKC") as Tag;
        known.set(key, name);
        added.push(name);
        return name;
      });
      return [kind, [...new Set(names)]];
    }),
  ) as unknown as Tags;
  return { tags: settled, added };
}

export const addWantPlaces =
  ({ places, search, newId, now }: { places: Pick<PlacesPort, "list" | "countTags" | "addByAi">; search: SearchPlaces; newId: NewId; now: Now }) =>
  async (holder: KeyHolder, suggestions: readonly Suggestion[]): Promise<Outcome[]> => {
    const owner = holder.userId;
    const mine = await places.list(owner);
    const counted = await places.countTags(owner);
    // 件数の多い順に並んでいるので、先に入れたものを残す
    const known = new Map<string, string>();
    for (const { kind, name } of counted) if (!known.has(`${kind}:${nameKey(name)}`)) known.set(`${kind}:${nameKey(name)}`, name);
    const batch = newId();
    // 帳面は新しい順に出す。渡された順に並ぶよう、後のものほど 1ms ずつ古い時刻にする
    const at = now();

    const outcomes: Outcome[] = [];
    // 同じ呼び出しの中の重なりも見つけるため、1件ずつ順に入れる
    for (const [index, suggestion] of suggestions.entries()) {
      const { position, address } = await locate(search, suggestion);
      const area = suggestion.area ?? ((address && areaCandidates({ address, lat: position?.lat ?? null, lon: position?.lon ?? null, area: null }, mine.map((p) => ({ address: p.address, area: p.area, lat: p.position?.lat ?? null, lon: p.position?.lon ?? null })))[0]) as Area | undefined) ?? null;
      const identity: Identity = { name: suggestion.name, position, area, address, googleUrl: suggestion.googleUrl };
      const existing = mine.find((p) => samePlace(identityOf(p), identity));
      const already = (p: Place): Outcome => ({ result: "already", id: p.id, name: p.name, status: p.status, noPin: !p.position, newTags: [] });
      if (existing) {
        outcomes.push(already(existing));
        continue;
      }
      const { tags, added } = settleTags(suggestion.tags, known);
      const details = { name: suggestion.name, note: NO_NOTE, reason: suggestion.reason ?? NO_REASON, position, area, address, googleUrl: suggestion.googleUrl, sourceName: null, visitedMonth: null, tags };
      const place = startPlace({ status: "want", details }, PlaceId(newId()), shift(at, -index));
      const id = await places.addByAi(owner, place as Extract<Place, { status: "want" }>, { keyName: holder.name, batch, dedupe: dedupeKey(identity) });
      // 同時に来た同じ呼び出しが先に入れていた
      if (id !== place.id) {
        outcomes.push({ result: "already", id, name: suggestion.name, status: "want", noPin: !position, newTags: [] });
        continue;
      }
      mine.push(place);
      outcomes.push({ result: "added", id, name: place.name, status: "want", noPin: !position, newTags: added });
    }
    return outcomes;
  };

/** 同じ名前のリストがあれば、作らずにそれを返す */
export const createListByAi =
  ({ lists, newId, now }: { lists: Pick<ListsPort, "list" | "add">; newId: NewId; now: Now }) =>
  async (owner: UserId, name: ListName): Promise<{ id: ListId; name: string; created: boolean }> => {
    const existing = (await lists.list(owner)).find((l) => nameKey(l.name) === nameKey(name));
    if (existing) return { id: existing.id, name: existing.name, created: false };
    const list = { id: ListId(newId()), name, placeIds: [], createdAt: now() };
    await lists.add(owner, list);
    return { id: list.id, name, created: true };
  };

export const addToListByAi =
  ({ proposals, now }: { proposals: Pick<ProposalsPort, "add">; now: Now }) =>
  (holder: KeyHolder, listId: ListId, placeIds: readonly PlaceId[]): Promise<ListAddition[] | null> =>
    proposals.add(holder.userId, listId, placeIds, holder.name, now());
