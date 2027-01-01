// 住所から都道府県・市区町村・町を読み、そこから「エリア」（人が口で言う呼び名）の候補を作る。
// 都道府県と市区町村は保存しない（住所が元なので、食い違わない）

export const PREFECTURES = "北海道 青森県 岩手県 宮城県 秋田県 山形県 福島県 茨城県 栃木県 群馬県 埼玉県 千葉県 東京都 神奈川県 新潟県 富山県 石川県 福井県 山梨県 長野県 岐阜県 静岡県 愛知県 三重県 滋賀県 京都府 大阪府 兵庫県 奈良県 和歌山県 鳥取県 島根県 岡山県 広島県 山口県 徳島県 香川県 愛媛県 高知県 福岡県 佐賀県 長崎県 熊本県 大分県 宮崎県 鹿児島県 沖縄県".split(" ");

export interface Region {
  /** 「神奈川県」 */
  pref: string | null;
  /** 「横浜市」「渋谷区」「箱根町」（郡と、政令市の区は入れない） */
  city: string | null;
  /** 「山下町」「北沢」（番地と丁目は入れない） */
  town: string | null;
}

// 名前の中に「市・郡」を含む市や郡があるので、郡はその市を除いてから、市は「市」が続かないところで切る（四日市市）
const COUNTY = /^(?!大和郡山市|小郡市|蒲郡市)(?:余市|高市|[^市]{1,5}?)郡(?=.+?[町村])/;
const WARD = /^[^市町村\d]{1,4}?区/;
// 余市町・上市町・下市町は、郡を省いた住所（友達の場所の写し）でも、市ではなく町として読む
const CITY = /^(?!余市町|上市町|下市町).{1,6}?市(?!市(?!場))/;
const TOWN = /^[^\d]{1,6}?[町村](?![町村])/;

export function regionOf(address: string | null): Region {
  const text = (address ?? "").normalize("NFKC").replace(/^\s*(〒?\d{3}-\d{4})?\s*/, "");
  const pref = PREFECTURES.find((p) => text.startsWith(p)) ?? null;
  if (!pref) return { pref: null, city: null, town: null };
  const rest = text.slice(pref.length).trim();
  const county = COUNTY.exec(rest)?.[0] ?? "";
  const local = rest.slice(county.length);
  const city = ((pref === "東京都" && WARD.exec(local)) || (!county && CITY.exec(local)) || TOWN.exec(local))?.[0] ?? null;
  if (!city) return { pref, city: null, town: null };
  const inside = local.slice(city.length).trim();
  const ward = city.endsWith("市") ? (WARD.exec(inside)?.[0] ?? "") : "";
  const town = /^[^\d\s、,]+/.exec(inside.slice(ward.length).trim())?.[0].replace(/^(大字|字)/, "").replace(/[一二三四五六七八九十]+丁目.*$/, "");
  return { pref, city, town: town && [...town].length <= 10 ? town : null };
}

/** 「横浜市」→「横浜」。「港区」「中央区」のように、取ると通じなくなるものはそのまま */
const spoken = (city: string) => (/^(.|中央)[市区町村]$/.test(city) ? city : city.slice(0, -1));

interface Spot {
  lat: number | null;
  lon: number | null;
  address: string | null;
  area: string | null;
}

const M_PER_DEG = 111_320;
/** 2点の距離（m）。近くどうしを比べるための、平らとみなした近似 */
export const metersBetween = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
  Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180)) * M_PER_DEG;

/** これより近くに登録した場所があれば、同じエリア名を使う */
const SAME_AREA_M = 500;
const NEARBY_M = 3000;

/**
 * この場所に合いそうなエリア名を、合いそうな順に返す。先頭を最初の値にする。
 * すぐ近くの自分の場所の名前 → 住所（東京23区は町の名前、ほかは市町村の名前）→ その周りと、同じ市区町村で使っている名前
 */
export function areaCandidates(spot: Spot, known: Spot[]): string[] {
  const { pref, city, town } = regionOf(spot.address);
  const near =
    spot.lat === null || spot.lon === null
      ? []
      : known
          .flatMap((p) => (p.area && p.lat !== null && p.lon !== null ? [{ area: p.area, m: metersBetween({ lat: spot.lat!, lon: spot.lon! }, { lat: p.lat, lon: p.lon }) }] : []))
          .filter(({ m }) => m <= NEARBY_M)
          .sort((a, b) => a.m - b.m);
  const wide = city && spoken(city);
  const fromAddress = pref === "東京都" && city?.endsWith("区") ? [town, wide] : [wide, town];
  const sameCity = city ? known.filter((p) => { const r = regionOf(p.address); return r.pref === pref && r.city === city; }).map((p) => p.area) : [];
  const all = [near[0] && near[0].m <= SAME_AREA_M ? near[0].area : null, ...fromAddress, ...near.map((n) => n.area), ...sameCity, city ? null : spot.area];
  return [...new Set(all.filter((name): name is string => !!name))];
}

if (import.meta.vitest) {
  const { describe, expect, it } = import.meta.vitest;

  describe("regionOf", () => {
    it.each([
      ["東京都渋谷区宇田川町21-6", "東京都", "渋谷区", "宇田川町"],
      ["〒155-0031 東京都世田谷区北沢二丁目", "東京都", "世田谷区", "北沢"],
      ["東京都武蔵野市吉祥寺本町1丁目", "東京都", "武蔵野市", "吉祥寺本町"],
      ["東京都町田市原町田6丁目", "東京都", "町田市", "原町田"],
      ["東京都東村山市本町", "東京都", "東村山市", "本町"],
      ["神奈川県横浜市西区みなとみらい２丁目", "神奈川県", "横浜市", "みなとみらい"],
      ["神奈川県川崎市中原区小杉町3丁目", "神奈川県", "川崎市", "小杉町"],
      ["神奈川県足柄下郡箱根町湯本", "神奈川県", "箱根町", "湯本"],
      ["神奈川県箱根町", "神奈川県", "箱根町", null],
      ["三重県四日市市諏訪町", "三重県", "四日市市", "諏訪町"],
      ["千葉県市川市八幡", "千葉県", "市川市", "八幡"],
      ["福島県郡山市駅前", "福島県", "郡山市", "駅前"],
      ["奈良県大和郡山市城内町", "奈良県", "大和郡山市", "城内町"],
      ["愛知県蒲郡市港町", "愛知県", "蒲郡市", "港町"],
      ["岐阜県郡上市八幡町", "岐阜県", "郡上市", "八幡町"],
      ["群馬県佐波郡玉村町下新田", "群馬県", "玉村町", "下新田"],
      ["北海道余市郡余市町黒川町", "北海道", "余市町", "黒川町"],
      ["北海道余市町", "北海道", "余市町", null],
      ["富山県上市町", "富山県", "上市町", null],
      ["京都府京都市東山区祇園町南側", "京都府", "京都市", "祇園町南側"],
      ["沖縄県", "沖縄県", null, null],
    ])("%s", (address, pref, city, town) => {
      expect(regionOf(address)).toEqual({ pref, city, town });
    });

    it("knows nothing without a Japanese prefecture", () => {
      for (const address of [null, "", "渋谷区", "1600 Amphitheatre Pkwy"]) expect(regionOf(address)).toEqual({ pref: null, city: null, town: null });
    });
  });

  describe("areaCandidates", () => {
    const spot = (address: string | null, lat: number | null = null, lon: number | null = null, area: string | null = null) => ({ address, lat, lon, area });

    it("starts wide outside central Tokyo, and with the town inside it", () => {
      expect(areaCandidates(spot("神奈川県横浜市西区みなとみらい2丁目"), [])).toEqual(["横浜", "みなとみらい"]);
      expect(areaCandidates(spot("神奈川県足柄下郡箱根町湯本"), [])).toEqual(["箱根", "湯本"]);
      expect(areaCandidates(spot("東京都台東区浅草2丁目"), [])).toEqual(["浅草", "台東"]);
      expect(areaCandidates(spot("東京都港区芝公園4丁目"), [])).toEqual(["芝公園", "港区"]);
    });

    it("uses my own name for the area when a place is right next to it", () => {
      const mine = [spot("東京都渋谷区道玄坂2丁目", 35.6595, 139.7005, "渋谷"), spot("東京都渋谷区恵比寿1丁目", 35.6467, 139.7101, "恵比寿")];
      expect(areaCandidates(spot("東京都渋谷区宇田川町21", 35.6605, 139.6995), mine)).toEqual(["渋谷", "宇田川町", "恵比寿"]);
    });

    it("offers names used in the same city, and falls back to the given one without an address", () => {
      expect(areaCandidates(spot("神奈川県横浜市西区みなとみらい"), [spot("神奈川県横浜市中区山下町", null, null, "中華街"), spot("大阪府大阪市北区", null, null, "梅田")])).toEqual(["横浜", "みなとみらい", "中華街"]);
      expect(areaCandidates(spot(null, null, null, "どこか"), [])).toEqual(["どこか"]);
      expect(areaCandidates(spot(null), [])).toEqual([]);
    });
  });
}
