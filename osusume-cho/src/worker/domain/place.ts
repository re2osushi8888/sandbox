import type { SharingError } from "./errors";
import { type Brand, PhotoId, PlaceId } from "./ids";
import { isAllowedGoogleUrl } from "./maps";
import { err, ok, type Result } from "./result";
import { Timestamp } from "./time";
import { nullable, nullableText, numberIn, type ParsedBy, type Parser, text } from "./values";

// ---- 場所の状態 ----
// 「行きたい」は常に自分だけ。「行った」は自分だけか、友達みんな。
// 公開された「行きたい」と、日時の無い「行った」は、型として書けない

interface Kept extends PlaceDetails {
  readonly id: PlaceId;
  /** 表示順 */
  readonly photoIds: readonly PhotoId[];
  readonly createdAt: Timestamp;
  /** AI が登録して、持ち主がまだ直しても確認もしていない印。name はキーの名前、batch は1回の呼び出し */
  readonly ai?: { readonly name: string; readonly batch: string };
}
export interface Want extends Kept {
  readonly status: "want";
  readonly visibility: "private";
}
export interface WentPrivate extends Kept {
  readonly status: "went";
  readonly visibility: "private";
  readonly wentAt: Timestamp;
}
export interface WentShared extends Kept {
  readonly status: "went";
  readonly visibility: "friends";
  readonly wentAt: Timestamp;
}
export type Went = WentPrivate | WentShared;
export type Place = Want | Went;

// ---- 移り変わり ----

/** 「行った！」。公開は、そのあとで改めて選ぶ */
export const markWent = (place: Want, now: Timestamp): WentPrivate => ({ ...place, status: "went", wentAt: now });
export const share = (place: WentPrivate): WentShared => ({ ...place, visibility: "friends" });
export const unshare = (place: WentShared): WentPrivate => ({ ...place, visibility: "private" });
/** 友達にも見えなくなる */
export const backToWant = ({ wentAt: _, ...place }: Went): Want => ({ ...place, status: "want", visibility: "private" });

/** 新しい場所。「行った」でも、必ず自分だけから始まる */
export function startPlace({ status, details }: NewPlace, id: PlaceId, now: Timestamp): Want | WentPrivate {
  const want: Want = { ...details, id, photoIds: [], createdAt: now, status: "want", visibility: "private" };
  return status === "went" ? markWent(want, now) : want;
}

/** 画面から届く、状態と公開範囲の希望。片方だけのこともある */
export interface SharingRequest {
  readonly status?: Place["status"];
  readonly visibility?: Place["visibility"];
}

/** 希望を、上の移り変わりのどれかに読みかえる。書けない組み合わせはここで断る */
export function changeSharing(place: Place, { status = place.status, visibility }: SharingRequest, now: Timestamp): Result<Place, SharingError> {
  if (status === "want") {
    if (visibility === "friends") return err({ kind: "want_cannot_be_shared" });
    return ok(place.status === "want" ? place : backToWant(place));
  }
  if (place.status === "want") {
    return visibility === "friends" ? err({ kind: "share_after_went" }) : ok(markWent(place, now));
  }
  if (visibility === "friends" && place.visibility === "private") return ok(share(place));
  if (visibility === "private" && place.visibility === "friends") return ok(unshare(place));
  return ok(place);
}

// ---- 中身 ----

export interface PlaceDetails {
  readonly name: PlaceName;
  /** 自分の一言。友達にも見える */
  readonly note: Note;
  /** 気になった理由、友達がくれた言葉。友達には返さず、note にも写さない（型が違うので写せない） */
  readonly reason: Reason;
  readonly position: Position | null;
  readonly area: Area | null;
  readonly address: Address | null;
  readonly googleUrl: GoogleLink | null;
  /** 教えてくれた人。友達には返さない */
  readonly sourceName: SourceName | null;
  readonly visitedMonth: Month | null;
  readonly tags: Tags;
}

export interface NewPlace {
  readonly status: Place["status"];
  readonly details: PlaceDetails;
}

/** 書いた項目だけ変える。タグは、書いた種類だけ丸ごと入れ替える */
export type DetailsChange = Partial<Omit<PlaceDetails, "tags">> & { readonly tags?: Partial<Tags> };
export interface PlaceChange {
  readonly details: DetailsChange;
  /** 状態も公開範囲も書かれていなければ null */
  readonly sharing: SharingRequest | null;
}
/** AI が変えてよい項目。一言・理由・公開範囲・状態・写真は入らない */
export type TidyChange = Pick<DetailsChange, "name" | "position" | "area" | "address" | "googleUrl" | "tags">;

// ---- 中身の値 ----

export const placeName = text("店名", 100, { min: 1 });
export type PlaceName = ParsedBy<typeof placeName>;
export const note = text("一言", 2000);
export type Note = ParsedBy<typeof note>;
export const reason = text("理由", 2000);
export type Reason = ParsedBy<typeof reason>;
/** 何も書いていない */
export const NO_NOTE = "" as Note;
export const NO_REASON = "" as Reason;
export const area = nullableText("エリア", 100);
export type Area = NonNullable<ParsedBy<typeof area>>;
export const address = nullableText("住所", 300);
export type Address = NonNullable<ParsedBy<typeof address>>;
export const sourceName = nullableText("教えてくれた人", 100);
/** 質問に答えた友達の名前（question.ts）も、そのまま「教えてくれた人」になる */
export const friendName = text("お名前", 40, { min: 1 });
export type FriendName = ParsedBy<typeof friendName>;
export type SourceName = NonNullable<ParsedBy<typeof sourceName>> | FriendName;

export const latitude = numberIn("緯度", -90, 90);
export const longitude = numberIn("経度", -180, 180);
/** 緯度だけ、経度だけの場所は無い */
export interface Position {
  readonly lat: ParsedBy<typeof latitude>;
  readonly lon: ParsedBy<typeof longitude>;
}

export type Month = Brand<string, "YYYY-MM">;
export const visitedMonth: Parser<Month | null> = nullable((value) =>
  typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? ok(value as Month) : err({ kind: "bad_month" }),
);

export type GoogleLink = Brand<string, "GoogleLink">;
const linkText = text("Google マップのリンク", 2000);
export const googleLink: Parser<GoogleLink | null> = nullable((value) => {
  const raw = linkText(value);
  if (!raw.ok) return raw;
  if (!raw.value) return ok(null);
  const url = URL.canParse(raw.value) ? new URL(raw.value) : null;
  return url && isAllowedGoogleUrl(url) ? ok(url.href as GoogleLink) : err({ kind: "not_google_link" });
});

export const TAG_KINDS = ["genre", "scene"] as const;
export type TagKind = (typeof TAG_KINDS)[number];
const tag = text("ラベル", 20, { min: 1 });
export type Tag = ParsedBy<typeof tag>;
export type Tags = { readonly [Kind in TagKind]: readonly Tag[] };

const MAX_TAGS = 10;
/** 1つの種類のタグ。同じ名前は1つにまとめる */
export const tagList =
  (label: "ジャンル" | "シーン"): Parser<readonly Tag[]> =>
  (value) => {
    if (!Array.isArray(value)) return err({ kind: "tags_not_list", label });
    const names = new Set<Tag>();
    for (const item of value) {
      const parsed = tag(item);
      if (!parsed.ok) return parsed;
      names.add(parsed.value);
    }
    return names.size > MAX_TAGS ? err({ kind: "too_many_tags", label, max: MAX_TAGS }) : ok([...names]);
  };

if (import.meta.vitest) {
  const { describe, expect, expectTypeOf, it } = import.meta.vitest;
  const at = (iso: string) => Timestamp(new Date(iso));
  const valid = <T>(parsed: Result<T, unknown>): T => {
    if (!parsed.ok) throw new Error("テストの値が決まりに合わない");
    return parsed.value;
  };
  const details: PlaceDetails = { name: valid(placeName("喫茶")), note: NO_NOTE, reason: valid(reason("友達が言っていた")), position: null, area: null, address: null, googleUrl: null, sourceName: null, visitedMonth: null, tags: { genre: [], scene: [] } };
  const want: Want = { ...details, id: PlaceId("p"), photoIds: [PhotoId("ph")], createdAt: at("2026-10-01T00:00:00Z"), status: "want", visibility: "private" };
  const wentPrivate = markWent(want, at("2026-10-01T12:00:00Z"));
  const wentShared = share(wentPrivate);

  describe("場所の状態", () => {
    it("has no type for a shared want, or for a note made from a reason", () => {
      expectTypeOf<Extract<Place, { status: "want" }>["visibility"]>().toEqualTypeOf<"private">();
      expectTypeOf(share).parameter(0).toEqualTypeOf<WentPrivate>();
      expectTypeOf<Reason>().not.toExtend<Note>();
    });

    it("starts private even when already visited", () => {
      const start = (status: Place["status"]) => startPlace({ status, details }, PlaceId("new"), at("2026-10-02T00:00:00Z"));
      expect(start("want")).toMatchObject({ id: "new", name: "喫茶", photoIds: [], status: "want", visibility: "private", createdAt: "2026-10-02T00:00:00.000Z" });
      expect(start("went")).toMatchObject({ status: "went", visibility: "private", wentAt: "2026-10-02T00:00:00.000Z" });
    });

    it("keeps the details and photos on the way back to want, and drops the visit date", () => {
      expect(backToWant(wentShared)).toMatchObject({ id: "p", name: "喫茶", reason: "友達が言っていた", photoIds: ["ph"], status: "want", visibility: "private" });
      expect(backToWant(wentShared)).not.toHaveProperty("wentAt");
    });
  });

  describe("changeSharing", () => {
    const change = (place: Place, request: SharingRequest) => changeSharing(place, request, at("2026-10-02T00:00:00Z"));
    const stateOf = (place: Place) => [place.status, place.visibility, place.status === "went" ? place.wentAt : null];

    it.each<[string, Place, SharingRequest, unknown[]]>([
      ["want → went", want, { status: "went" }, ["went", "private", "2026-10-02T00:00:00.000Z"]],
      ["want stays want", want, { visibility: "private" }, ["want", "private", null]],
      ["went keeps its first date", wentPrivate, { status: "went" }, ["went", "private", "2026-10-01T12:00:00.000Z"]],
      ["private → shared", wentPrivate, { visibility: "friends" }, ["went", "friends", "2026-10-01T12:00:00.000Z"]],
      ["shared stays shared", wentShared, { status: "went" }, ["went", "friends", "2026-10-01T12:00:00.000Z"]],
      ["shared → private", wentShared, { visibility: "private" }, ["went", "private", "2026-10-01T12:00:00.000Z"]],
      ["shared → want", wentShared, { status: "want" }, ["want", "private", null]],
    ])("%s", (_, place, request, state) => {
      expect(stateOf(valid(change(place, request)))).toEqual(state);
    });

    it.each<[string, Place, SharingRequest, string]>([
      ["sharing a want", want, { visibility: "friends" }, "want_cannot_be_shared"],
      ["sharing while going back to want", wentShared, { status: "want", visibility: "friends" }, "want_cannot_be_shared"],
      ["sharing in the same step as went", want, { status: "went", visibility: "friends" }, "share_after_went"],
    ])("refuses %s", (_, place, request, kind) => {
      expect(change(place, request)).toEqual({ ok: false, error: { kind } });
    });
  });

  describe("中身の値", () => {
    it("accepts only https Google links, and reads a blank as none", () => {
      expect(googleLink("https://maps.app.goo.gl/x")).toEqual({ ok: true, value: "https://maps.app.goo.gl/x" });
      expect(googleLink("  ")).toEqual({ ok: true, value: null });
      for (const bad of ["http://google.com/maps", "https://google.com.evil.example/", "x"]) expect(googleLink(bad)).toEqual({ ok: false, error: { kind: "not_google_link" } });
    });

    it("accepts only real months", () => {
      expect(visitedMonth("2026-12")).toEqual({ ok: true, value: "2026-12" });
      for (const bad of ["2026-13", "2026-1", "", 202612]) expect(visitedMonth(bad)).toEqual({ ok: false, error: { kind: "bad_month" } });
    });

    it("merges the same tag before counting to ten", () => {
      expect(tagList("ジャンル")([..."abcdefghij", " a "])).toEqual({ ok: true, value: ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"] });
      expect(tagList("ジャンル")([..."abcdefghijk"])).toEqual({ ok: false, error: { kind: "too_many_tags", label: "ジャンル", max: 10 } });
    });
  });
}
