import { describe, expect, it } from "vitest";
import { areaCandidates, regionOf } from "../src/shared/region";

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
