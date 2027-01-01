import { Hono } from "hono";
import type { LocateResponse, SearchResponse } from "../../shared/types";
import { latitude, longitude } from "../domain/place";
import type { addressAt, SearchPlaces } from "../usecases/search";
import type { AppEnv } from "./env";
import { failed } from "./failure";

/** /api/owner の search と locate */
export function searchRoutes({ search, locate }: { search: SearchPlaces; locate: ReturnType<typeof addressAt> }) {
  const app = new Hono<AppEnv>();

  app.get("/search", async (c) => {
    const found = await search(c.req.query("q") ?? "");
    return found.ok ? c.json<SearchResponse>({ candidates: found.value }) : failed(c, found.error);
  });

  app.get("/locate", async (c) => {
    const [y, x] = [c.req.query("lat"), c.req.query("lon")].map((v) => (v ? Number(v) : Number.NaN));
    const lat = latitude(y);
    if (!lat.ok) return failed(c, lat.error);
    const lon = longitude(x);
    if (!lon.ok) return failed(c, lon.error);
    return c.json<LocateResponse>({ address: await locate({ lat: lat.value, lon: lon.value }) });
  });

  return app;
}
