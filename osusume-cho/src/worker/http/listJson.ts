import type { PlaceList as PlaceListJson } from "../../shared/types";
import type { PlaceList } from "../domain/list";

export const toListJson = ({ id, name, placeIds }: PlaceList): PlaceListJson => ({ id, name, placeIds: [...placeIds] });
