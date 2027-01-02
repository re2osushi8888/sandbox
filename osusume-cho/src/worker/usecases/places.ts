import { found, type NotFound, type PlaceChanged, type SharingError } from "../domain/errors";
import { PlaceId, type UserId } from "../domain/ids";
import { keysOf } from "../domain/photo";
import { changeSharing, type NewPlace, type Place, type PlaceChange, startPlace } from "../domain/place";
import { err, ok, type Result } from "../domain/result";
import type { PhotoStoragePort } from "../ports/photos";
import type { PlacesPort } from "../ports/places";
import type { NewId, Now } from "../ports/system";

// 一覧は読むだけなので、usecase を作らずに places.list をそのまま http に渡す

export const addPlace =
  ({ places, newId, now }: { places: Pick<PlacesPort, "add" | "find">; newId: NewId; now: Now }) =>
  async (owner: UserId, input: NewPlace): Promise<Result<Place, NotFound<"place">>> => {
    const place = startPlace(input, PlaceId(newId()), now());
    await places.add(owner, place);
    return found("place", await places.find(owner, place.id));
  };

const CHANGE_TRIES = 3;

export const changePlace =
  ({ places, now }: { places: Pick<PlacesPort, "find" | "update">; now: Now }) =>
  async (owner: UserId, id: PlaceId, { details, sharing }: PlaceChange): Promise<Result<Place, NotFound<"place"> | SharingError | PlaceChanged>> => {
    // 移り先は読んだ状態から決めるので、書くまでに状態が変わっていたら、読み直して決め直す
    // （公開をやめた直後に、古い「公開」を書き戻さない）
    for (let tries = 0; tries < CHANGE_TRIES; tries++) {
      const place = await places.find(owner, id);
      if (!place) return err({ kind: "not_found", what: "place" });

      const moved = sharing ? changeSharing(place, sharing, now()) : ok(null);
      if (!moved.ok) return moved;

      const move = moved.value && { from: place, to: moved.value };
      // 読み直すのは、タグの並びなどを保存した形で返すため
      if ((await places.update(owner, id, { details, move })) === "saved") return found("place", await places.find(owner, id));
    }
    return err({ kind: "place_changed" });
  };

export const removePlace =
  ({ places, photoStorage }: { places: Pick<PlacesPort, "remove">; photoStorage: Pick<PhotoStoragePort, "remove"> }) =>
  async (owner: UserId, id: PlaceId): Promise<Result<null, NotFound<"place">>> => {
    const photos = await places.remove(owner, id);
    if (!photos) return err({ kind: "not_found", what: "place" });
    // 行を消したあとで中身を消す。途中で失敗しても、中身の無い写真を指す行は残らない
    await photoStorage.remove(photos.flatMap(keysOf));
    return ok(null);
  };

export const undoBatch =
  ({ places, photoStorage }: { places: Pick<PlacesPort, "removeBatch">; photoStorage: Pick<PhotoStoragePort, "remove"> }) =>
  async (owner: UserId, batch: string): Promise<number> => {
    const { removed, photos } = await places.removeBatch(owner, batch);
    await photoStorage.remove(photos.flatMap(keysOf));
    return removed;
  };
