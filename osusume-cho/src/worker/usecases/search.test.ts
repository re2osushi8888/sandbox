import { describe, expect, it } from "vitest";
import type { PlaceCandidate } from "../../shared/types";
import { latitude, longitude, type Position } from "../domain/place";
import { err, ok } from "../domain/result";
import { Timestamp } from "../domain/time";
import type { GeocoderPort, MapsLinksPort, SearchCachePort } from "../ports/search";
import { addressAt, searchPlaces } from "./search";

const NOW = () => Timestamp(new Date("2026-10-31T00:00:00.000Z"));
const DOWN = err({ kind: "map_unavailable" });

const emptyCache = () => {
  const saved = new Map<string, readonly PlaceCandidate[]>();
  const cache: SearchCachePort = {
    find: async (key) => saved.get(key)?.slice() ?? null,
    save: async (key, candidates) => void saved.set(key, candidates),
  };
  return { cache, saved };
};
const silent: GeocoderPort = { search: async () => ok([]), reverse: async () => ok([]) };

describe("searchPlaces", () => {
  it.each(["https://evil.example/x", "http://www.google.com/x", "https://169.254.169.254/latest"])("does not follow a hop to %s", async (target) => {
    const followed: string[] = [];
    const links: MapsLinksPort = {
      nextHop: async (url) => {
        followed.push(url.href);
        return ok(followed.length === 1 ? new URL(target) : null);
      },
    };
    const search = searchPlaces({ geocoder: silent, cache: emptyCache().cache, links, now: NOW });
    expect(await search("https://maps.app.goo.gl/a")).toEqual(ok([]));
    expect(followed).toEqual(["https://maps.app.goo.gl/a"]);
  });

  it("returns an upstream failure as a value and keeps nothing", async () => {
    const { cache, saved } = emptyCache();
    const search = searchPlaces({ geocoder: { ...silent, search: async () => DOWN }, cache, links: { nextHop: async () => DOWN }, now: NOW });
    expect(await search("喫茶")).toEqual(DOWN);
    expect(await search("https://goo.gl/a")).toEqual(DOWN);
    expect(saved.size).toBe(0);
  });
});

describe("addressAt", () => {
  it("is null when the lookup fails, so that registering is not blocked", async () => {
    const lat = latitude(35);
    const lon = longitude(139);
    if (!lat.ok || !lon.ok) throw new Error("テストの値が決まりに合わない");
    const at: Position = { lat: lat.value, lon: lon.value };
    const geocoder: GeocoderPort = { ...silent, reverse: async () => DOWN };
    expect(await addressAt({ geocoder, cache: emptyCache().cache, now: NOW })(at)).toBeNull();
  });
});
