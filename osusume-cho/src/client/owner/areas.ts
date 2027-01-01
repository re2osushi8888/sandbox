import type { OwnerPlace } from "../../shared/types";
import { fold } from "../lib/filter";

const MAX_AREAS = 6;

/** エリアの候補。何も打っていないか、選び終わっているときは、その場所に合う名前。打っている間は、使ったことのある名前からも探す */
export function matchAreas(fitting: string[], places: OwnerPlace[], text: string): string[] {
  const typed = text.trim();
  if (!typed || fitting.includes(typed)) return fitting.slice(0, MAX_AREAS);
  const used = places.flatMap((p) => p.area ?? []);
  const found = [...new Set([...fitting, ...used])].filter((name) => fold(name).includes(fold(typed)));
  return (found.length === 1 && found[0] === typed ? fitting : found).slice(0, MAX_AREAS);
}
