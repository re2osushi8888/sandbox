import { found, type ListError, type NotFound } from "../domain/errors";
import { ListId, type PlaceId, type UserId } from "../domain/ids";
import type { ListChange, NewList, PlaceList } from "../domain/list";
import { err, ok, type Result } from "../domain/result";
import type { ListsPort } from "../ports/lists";
import type { PlacesPort } from "../ports/places";
import type { NewId, Now } from "../ports/system";

export const addList =
  ({ lists, newId, now }: { lists: Pick<ListsPort, "add" | "find">; newId: NewId; now: Now }) =>
  async (owner: UserId, input: Pick<NewList, "name" | "placeIds">): Promise<Result<PlaceList, NotFound<"list">>> => {
    const list: NewList = { ...input, id: ListId(newId()), createdAt: now() };
    await lists.add(owner, list);
    // 読み直すのは、入れられなかった場所を除いた、保存した形で返すため
    return found("list", await lists.find(owner, list.id));
  };

export const changeList =
  ({ lists }: { lists: Pick<ListsPort, "find" | "update"> }) =>
  async (owner: UserId, id: ListId, change: ListChange): Promise<Result<PlaceList, NotFound<"list">>> => {
    const list = found("list", await lists.find(owner, id));
    if (!list.ok) return list;
    await lists.update(owner, id, change);
    return found("list", await lists.find(owner, id));
  };

/** 1つの場所を入れるリストを選び直し、リスト全部を返す */
export const chooseLists =
  ({ places, lists }: { places: Pick<PlacesPort, "find">; lists: Pick<ListsPort, "choose" | "list"> }) =>
  async (owner: UserId, id: PlaceId, listIds: readonly ListId[]): Promise<Result<PlaceList[], NotFound<"place"> | ListError>> => {
    const place = await places.find(owner, id);
    if (!place) return err({ kind: "not_found", what: "place" });
    if (place.status === "want") return err({ kind: "want_cannot_be_listed" });
    await lists.choose(owner, place, listIds);
    return ok(await lists.list(owner));
  };
