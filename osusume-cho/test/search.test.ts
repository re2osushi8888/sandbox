import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import type { Fetcher } from "../src/worker/http";
import { readMapsUrl, searchPlaces, splitNameAndAddress } from "../src/worker/search";
import { spaced } from "../src/worker/throttle";
import { jsonOf, makeCall, resetStorage } from "./helpers";

resetStorage();

// Nominatim の実際の応答に近い形（日本語、addressdetails=1）
const TOKYO_TOWER = {
  place_id: 1,
  lat: "35.6584491",
  lon: "139.745536",
  name: "東京タワー",
  display_name: "東京タワー, タクシー乗り場, 芝公園四丁目, 芝公園, 港区, 東京, 105-0011, 日本",
  category: "man_made",
  type: "tower",
  address: {
    man_made: "東京タワー",
    road: "タクシー乗り場",
    neighbourhood: "芝公園四丁目",
    quarter: "芝公園",
    city: "港区",
    "ISO3166-2-lvl4": "JP-13",
    postcode: "105-0011",
    country: "日本",
    country_code: "jp",
  },
};

function fakeFetcher(responder: (url: URL, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: URL; init?: RequestInit }[] = [];
  const fetcher: Fetcher = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    calls.push({ url, init });
    return responder(url, init);
  };
  return { fetcher, calls };
}

const redirect = (to: string) => new Response(null, { status: 302, headers: { Location: to } });

describe("文字での検索（Nominatim）", () => {
  it("asks Nominatim with the documented parameters and a plain User-Agent", async () => {
    const { fetcher, calls } = fakeFetcher(() => Response.json([TOKYO_TOWER]));
    await searchPlaces("東京タワー", env, fetcher);

    expect(calls).toHaveLength(1);
    const { url, init } = calls[0]!;
    expect(`${url.origin}${url.pathname}`).toBe("https://nominatim.openstreetmap.org/search");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: "東京タワー",
      format: "jsonv2",
      addressdetails: "1",
      "accept-language": "ja",
      countrycodes: "jp",
      limit: "8",
    });
    expect(new Headers(init?.headers).get("User-Agent")).toBe("osusume-cho-local-dev");
  });

  it("maps a result to a candidate: town-level area and an address written largest first", async () => {
    const { fetcher } = fakeFetcher(() => Response.json([TOKYO_TOWER]));
    expect(await searchPlaces("東京タワー", env, fetcher)).toEqual([
      {
        name: "東京タワー",
        lat: 35.6584491,
        lon: 139.745536,
        area: "芝公園",
        address: "東京都港区芝公園四丁目",
        googleUrl: null,
      },
    ]);
  });

  it("falls back to the city when there is no town, and skips unusable rows", async () => {
    const { fetcher } = fakeFetcher(() =>
      Response.json([
        { lat: "35.0", lon: "139.0", display_name: "どこかの店, 渋谷区, 東京都", address: { city: "渋谷区", state: "東京都" } },
        { lat: "abc", lon: "139.0", name: "壊れた座標" },
        { lat: "95", lon: "139.0", name: "範囲外" },
        { lat: "35.0", lon: "139.0" },
        null,
      ]),
    );
    expect(await searchPlaces("どこか", env, fetcher)).toEqual([
      { name: "どこかの店", lat: 35, lon: 139, area: "渋谷区", address: "東京都渋谷区", googleUrl: null },
    ]);
  });

  it("caches by normalized query and does not call upstream again", async () => {
    const { fetcher, calls } = fakeFetcher(() => Response.json([TOKYO_TOWER]));
    const first = await searchPlaces("東京タワー", env, fetcher);
    const second = await searchPlaces("  東京タワー ", env, fetcher);
    const third = await searchPlaces("ＴＯＫＹＯ　ＴＯＷＥＲ", env, fetcher);
    await searchPlaces("tokyo tower", env, fetcher);
    expect(second).toEqual(first);
    expect(third).toHaveLength(1);
    // 東京タワー（2回目まで同じ）と tokyo tower（全角と半角は同じ扱い）の2回だけ
    expect(calls).toHaveLength(2);
  });

  it("refreshes a cache entry older than 30 days but not a 29-day-old one", async () => {
    const { fetcher, calls } = fakeFetcher(() => Response.json([TOKYO_TOWER]));
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    const stale = JSON.stringify([{ name: "古い", lat: 1, lon: 1, area: null, address: null, googleUrl: null }]);
    await env.DB.prepare("INSERT INTO search_cache (query, results, fetched_at) VALUES ('fresh', ?, ?), ('stale', ?, ?)")
      .bind(stale, daysAgo(29), stale, daysAgo(31))
      .run();

    expect((await searchPlaces("fresh", env, fetcher))[0]!.name).toBe("古い");
    expect((await searchPlaces("stale", env, fetcher))[0]!.name).toBe("東京タワー");
    expect(calls).toHaveLength(1);
  });

  it("answers 502 with a message that points to placing a pin, and caches nothing", async () => {
    for (const responder of [
      () => new Response("slow down", { status: 429 }),
      () => new Response("oops", { status: 500 }),
      () => new Response("<html>", { status: 200 }),
      () => Response.json({ error: "x" }),
      () => {
        throw new Error("network down");
      },
    ]) {
      const call = makeCall(fakeFetcher(responder).fetcher);
      const res = await call("/api/owner/search?q=東京タワー");
      expect(res.status).toBe(502);
      expect((await jsonOf(res)).error).toContain("ピン");
    }
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM search_cache").first<{ n: number }>())!.n).toBe(0);
  });

  it("rejects an empty or overlong query with 400 before calling anything", async () => {
    const { fetcher, calls } = fakeFetcher(() => Response.json([]));
    const call = makeCall(fetcher);
    for (const q of ["", "  ", "あ".repeat(101)]) {
      expect((await call(`/api/owner/search?q=${encodeURIComponent(q)}`)).status).toBe(400);
    }
    expect((await call("/api/owner/search")).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
});

describe("ピンの位置の住所", () => {
  it("looks up the address once and reuses it", async () => {
    const { fetcher, calls } = fakeFetcher(() => Response.json(TOKYO_TOWER));
    const call = makeCall(fetcher);
    for (let i = 0; i < 2; i++) expect(await jsonOf(await call("/api/owner/locate?lat=35.65861&lon=139.74541"))).toEqual({ address: "東京都港区芝公園四丁目" });
    expect(calls).toHaveLength(1);
  });

  it("keeps the prefecture when Nominatim repeats it as a province (outside Tokyo)", async () => {
    const address = { road: "蘇州小路", neighbourhood: "山下町", suburb: "中区", city: "横浜市", province: "神奈川県", "ISO3166-2-lvl4": "JP-14" };
    const { fetcher } = fakeFetcher(() => Response.json({ lat: "35.44", lon: "139.64", name: "蘇州小路", address }));
    expect(await jsonOf(await makeCall(fetcher)("/api/owner/locate?lat=35.4438&lon=139.6491"))).toEqual({ address: "神奈川県横浜市中区山下町" });
  });

  it("answers null when it cannot be found, and 400 for a wrong position", async () => {
    for (const responder of [() => Response.json({ error: "Unable to geocode" }), () => new Response("", { status: 500 })]) {
      const res = await makeCall(fakeFetcher(responder).fetcher)("/api/owner/locate?lat=30&lon=150");
      expect([res.status, await jsonOf(res)]).toEqual([200, { address: null }]);
    }
    for (const query of ["", "?lat=35", "?lat=x&lon=139", "?lat=91&lon=139"]) expect((await makeCall()(`/api/owner/locate${query}`)).status).toBe(400);
  });
});

describe("Google マップのリンク", () => {
  const read = (link: string, fetcher: Fetcher) => searchPlaces(link, env, fetcher);

  it("reads name and coordinates from the URL, asking only for the address, preferring the pin over the map center", async () => {
    const { fetcher, calls } = fakeFetcher(() => Response.json(TOKYO_TOWER));
    const link =
      "https://www.google.com/maps/place/%E6%9D%B1%E4%BA%AC%E3%82%BF%E3%83%AF%E3%83%BC/@35.6700,139.7500,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x1!8m2!3d35.6586!4d139.7454";
    expect(await read(link, fetcher)).toEqual([
      { name: "東京タワー", lat: 35.6586, lon: 139.7454, area: null, address: "東京都港区芝公園四丁目", googleUrl: link },
    ]);
    expect(calls.map((c) => c.url.pathname + c.url.search)).toEqual(["/reverse?lat=35.6586&lon=139.7454&zoom=16&format=jsonv2&addressdetails=1&accept-language=ja"]);
  });

  it.each([
    ["@ only", "https://www.google.com/maps/place/Caf%C3%A9+Foo/@35.1,139.2,15z", "Café Foo", 35.1, 139.2],
    ["q=lat,lon", "https://maps.google.com/?q=35.5,139.5", "Google マップの場所", 35.5, 139.5],
    ["query=name and @", "https://www.google.com/maps/search/?api=1&query=%E3%82%AB%E3%83%95%E3%82%A7&x=@35.2,139.3", "カフェ", 35.2, 139.3],
    ["negative longitude", "https://www.google.co.jp/maps/@35.0,-120.5,10z?q=Foo", "Foo", 35, -120.5],
  ])("reads %s", async (_label, link, name, lat, lon) => {
    const { fetcher } = fakeFetcher(() => new Response("never"));
    expect(await read(link, fetcher)).toMatchObject([{ name, lat, lon, googleUrl: link }]);
  });

  it("follows a short link through Google redirects only, up to the coordinates", async () => {
    const final = "https://www.google.com/maps/place/Shop/@35.3,139.4,17z";
    const { fetcher, calls } = fakeFetcher((url) =>
      url.host === "maps.app.goo.gl" ? redirect("https://goo.gl/hop?x=1") : url.host === "goo.gl" ? redirect(final) : new Response("never"),
    );
    const result = await read("https://maps.app.goo.gl/abc123", fetcher);
    expect(result).toEqual([{ name: "Shop", lat: 35.3, lon: 139.4, area: null, address: null, googleUrl: final }]);
    expect(calls.map((c) => c.url.host)).toEqual(["maps.app.goo.gl", "goo.gl", "nominatim.openstreetmap.org"]);
    expect(calls.slice(0, 2).every((c) => c.init?.redirect === "manual")).toBe(true);
  });

  it("refuses a redirect to a non-Google host without fetching it", async () => {
    for (const target of [
      "https://evil.example/steal",
      "http://maps.google.com/insecure",
      "https://google.com.evil.example/x",
      "https://169.254.169.254/latest/meta-data",
      "https://www.google.com:8443/x",
      "https://user:pw@www.google.com/x",
      "file:///etc/passwd",
    ]) {
      const { fetcher, calls } = fakeFetcher((url) => (url.host === "maps.app.goo.gl" ? redirect(target) : new Response("never")));
      expect(await read("https://maps.app.goo.gl/abc", fetcher), target).toEqual([]);
      expect(calls.map((c) => c.url.host), target).toEqual(["maps.app.goo.gl"]);
    }
  });

  it("resolves a relative Location against the current URL and re-checks it", async () => {
    const { fetcher, calls } = fakeFetcher((url) =>
      url.pathname === "/short" ? redirect("/maps/place/Rel/@35.9,139.9,17z") : new Response("never"),
    );
    const [candidate] = await read("https://goo.gl/short", fetcher);
    expect(candidate).toMatchObject({ name: "Rel", lat: 35.9 });
    expect(calls.filter((c) => c.url.host !== "nominatim.openstreetmap.org")).toHaveLength(1);
  });

  it("treats Google's login and consent pages as a miss", async () => {
    for (const gate of ["https://accounts.google.com/ServiceLogin?continue=x", "https://consent.google.com/m?continue=y", "https://www.google.com/sorry/index"]) {
      const { fetcher, calls } = fakeFetcher((url) => (url.host === "goo.gl" ? redirect(gate) : new Response("never")));
      expect(await read("https://goo.gl/abc", fetcher), gate).toEqual([]);
      expect(calls).toHaveLength(1);
    }
  });

  it("gives up after 5 redirects", async () => {
    let n = 0;
    const { fetcher, calls } = fakeFetcher(() => redirect(`https://goo.gl/hop${++n}`));
    expect(await read("https://goo.gl/start", fetcher)).toEqual([]);
    expect(calls).toHaveLength(5);
  });

  it("does not read the page body: a 200 without coordinates is a miss", async () => {
    const { fetcher, calls } = fakeFetcher(() => new Response('<html>"35.1,139.2" !3d35.1!4d139.2</html>', { status: 200 }));
    expect(await read("https://goo.gl/abc", fetcher)).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it.each([
    ["スタバ 渋谷店、〒150-0042 東京都渋谷区宇田川町２１−６", "スタバ 渋谷店", "東京都渋谷区宇田川町21-6"],
    ["東京都庁, 日本、〒163-8001 東京都新宿区西新宿２丁目８−１", "東京都庁", "東京都新宿区西新宿2丁目8-1"],
    ["〒150-0042 東京都渋谷区宇田川町２１−６ スタバ 渋谷店", "スタバ 渋谷店", "東京都渋谷区宇田川町21-6"],
    ["喫茶ひだまり 京都府京都市中京区道祐町140", "喫茶ひだまり", "京都府京都市中京区道祐町140"],
    ["ラーメン二郎", "ラーメン二郎", null],
  ])("splits %s", (raw, name, address) => {
    expect(splitNameAndAddress(raw)).toEqual({ name, address });
  });

  it("finds the town for an iPhone share link, which has only a name and an address", async () => {
    const shared = "https://maps.google.com/?ftid=0x1:0x2&q=" + encodeURIComponent("喫茶ひだまり、〒150-0042 東京都渋谷区宇田川町２１−６");
    const osaka = { ...TOKYO_TOWER, name: "喫茶ひだまり", address: { city: "大阪市", "ISO3166-2-lvl4": "JP-27" } };
    const town = { lat: "35.66", lon: "139.69", name: "宇田川町", address: { quarter: "宇田川町", city: "渋谷区", "ISO3166-2-lvl4": "JP-13" } };
    const { fetcher, calls } = fakeFetcher((url) => {
      if (url.host === "maps.app.goo.gl") return redirect(shared);
      const q = url.searchParams.get("q");
      return url.host !== "nominatim.openstreetmap.org" ? new Response("") : Response.json(q === "喫茶ひだまり" ? [osaka] : q === "東京都渋谷区宇田川町" ? [town] : []);
    });
    const link = "https://maps.app.goo.gl/abc?g_st=ic";
    expect(await read(link, fetcher)).toEqual([
      { name: "喫茶ひだまり", lat: 35.66, lon: 139.69, area: "宇田川町", address: "東京都渋谷区宇田川町21-6", googleUrl: link, approximate: true },
    ]);
    expect(calls.length).toBeLessThanOrEqual(5);
  });

  it("falls back to a text search when the link has only a name", async () => {
    const { fetcher, calls } = fakeFetcher((url) =>
      url.host === "nominatim.openstreetmap.org" ? Response.json([TOKYO_TOWER]) : new Response("<html></html>"),
    );
    const result = await read("https://www.google.com/maps/place/%E6%9D%B1%E4%BA%AC%E3%82%BF%E3%83%AF%E3%83%BC/data=!4m2", fetcher);
    expect(result[0]).toMatchObject({ name: "東京タワー", lat: 35.6584491 });
    const nominatim = calls.find((c) => c.url.host === "nominatim.openstreetmap.org")!;
    expect(nominatim.url.searchParams.get("q")).toBe("東京タワー");
  });

  it.each([
    "https://evil.example/maps/place/x/@1,1,1z",
    "http://www.google.com/maps/place/x/@1,1,1z",
    "https://google.com.evil.example/maps",
    "https://notgoogle.com/maps",
    "https://goo.gl.evil.example/x",
    "https://evil.goo.gl/x",
    "ftp://maps.google.com/x",
  ])("rejects %s with 400 and never fetches", async (link) => {
    const { fetcher, calls } = fakeFetcher(() => new Response("never"));
    const call = makeCall(fetcher);
    const res = await call(`/api/owner/search?q=${encodeURIComponent(link)}`);
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("answers 502 when Google cannot be reached", async () => {
    const call = makeCall(
      fakeFetcher(() => {
        throw new Error("down");
      }).fetcher,
    );
    const res = await call(`/api/owner/search?q=${encodeURIComponent("https://maps.app.goo.gl/abc")}`);
    expect(res.status).toBe(502);
    expect((await jsonOf(res)).error).toContain("ピン");
  });

  it("parses URLs in isolation", () => {
    expect(readMapsUrl(new URL("https://www.google.com/maps?q=Foo+Bar"))).toMatchObject({ name: "Foo Bar", lat: null });
    expect(readMapsUrl(new URL("https://www.google.com/maps/@99,200,1z"))).toMatchObject({ lat: null, lon: null });
  });
});

describe("Nominatim へは1秒に1回まで", () => {
  it("spaces calls to the guarded host apart, in order, and leaves other hosts alone", async () => {
    const starts: [string, number][] = [];
    const inner: Fetcher = async (input) => {
      starts.push([new URL(String(input)).host, Date.now()]);
      return new Response("ok");
    };
    const polite = spaced(inner, "slow.example", 80);

    await Promise.all([
      polite("https://slow.example/1"),
      polite("https://slow.example/2"),
      polite("https://slow.example/3"),
      polite("https://fast.example/x"),
    ]);

    const slow = starts.filter(([host]) => host === "slow.example").map(([, at]) => at);
    expect(slow).toHaveLength(3);
    expect(slow[1]! - slow[0]!).toBeGreaterThanOrEqual(75);
    expect(slow[2]! - slow[1]!).toBeGreaterThanOrEqual(75);
    const fast = starts.find(([host]) => host === "fast.example")![1];
    expect(fast).toBeLessThan(slow[1]!);
  });

  it("defaults to a gap longer than one second", async () => {
    vi.useFakeTimers();
    try {
      const calls: number[] = [];
      const polite = spaced(async () => {
        calls.push(Date.now());
        return new Response("ok");
      });
      void polite("https://nominatim.openstreetmap.org/search?q=a");
      void polite("https://nominatim.openstreetmap.org/search?q=b");
      await vi.advanceTimersByTimeAsync(1200);
      expect(calls).toHaveLength(2);
      expect(calls[1]! - calls[0]!).toBeGreaterThanOrEqual(1000);
    } finally {
      vi.useRealTimers();
    }
  });
});
