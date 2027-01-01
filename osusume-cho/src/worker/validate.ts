import type { Tags } from "../shared/types";
import { badRequest } from "./http";
import { isAllowedGoogleUrl } from "./maps";

// 境界で入力を確かめる小さな部品。message はそのまま画面に出せる日本語にする

export type Parser<T> = (value: unknown) => T;

const size = (text: string) => [...text].length;

export function text(label: string, max: number, { min = 0 }: { min?: number } = {}): Parser<string> {
  return (value) => {
    if (typeof value !== "string") throw badRequest(`${label}は文字で入力してください`);
    const trimmed = value.trim();
    if (size(trimmed) < min) throw badRequest(`${label}を入力してください`);
    if (size(trimmed) > max) throw badRequest(`${label}は${max}文字までです`);
    return trimmed;
  };
}

export const bool: Parser<boolean> = (value) => {
  if (typeof value !== "boolean") throw badRequest("true か false で指定してください");
  return value;
};

export const nullable =
  <T>(parser: Parser<T>): Parser<T | null> =>
  (value) =>
    value === null ? null : parser(value);

/** 空欄は null として扱う（フォームの空欄をそのまま送れるように） */
export function nullableText(label: string, max: number): Parser<string | null> {
  const parse = text(label, max);
  return (value) => (value === null ? null : parse(value) || null);
}

export function oneOf<T extends string>(label: string, values: readonly T[]): Parser<T> {
  return (value) => {
    if (typeof value !== "string" || !values.includes(value as T)) {
      throw badRequest(`${label}は ${values.join(" / ")} のどれかにしてください`);
    }
    return value as T;
  };
}

export function number(label: string, min: number, max: number): Parser<number> {
  return (value) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
      throw badRequest(`${label}は ${min} から ${max} の数字にしてください`);
    }
    return value;
  };
}

export const googleUrl: Parser<string | null> = (value) => {
  if (value === null) return null;
  const raw = text("Google マップのリンク", 2000)(value);
  if (!raw) return null;
  const url = URL.canParse(raw) ? new URL(raw) : null;
  if (!url || !isAllowedGoogleUrl(url)) throw badRequest("Google マップの https のリンクだけ登録できます");
  return url.href;
};

export const visitedMonth: Parser<string | null> = (value) => {
  if (value === null) return null;
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    throw badRequest("行った時期は 2026-05 のように年と月で入力してください");
  }
  return value;
};

const TAG_KINDS = ["genre", "scene"] as const;
const TAG_LABEL = { genre: "ジャンル", scene: "シーン" } as const;
const parseTag = text("タグ", 20, { min: 1 });

/** 書いた種類だけ入れ替える。同じ名前は1つにまとめる */
export const tags: Parser<Partial<Tags>> = (value) =>
  parseFields(value, { genre: tagList("genre"), scene: tagList("scene") }, "タグ");

function tagList(kind: (typeof TAG_KINDS)[number]): Parser<string[]> {
  return (value) => {
    if (!Array.isArray(value)) throw badRequest(`${TAG_LABEL[kind]}のタグは配列で送ってください`);
    const names = [...new Set(value.map(parseTag))];
    if (names.length > 10) throw badRequest(`${TAG_LABEL[kind]}のタグは10個までです`);
    return names;
  };
}

/** id の並び。順番を保ち、同じ id は1つにまとめる */
export const ids: Parser<string[]> = (value) => {
  if (!Array.isArray(value) || value.length > 500 || value.some((id) => typeof id !== "string")) {
    throw badRequest("id の配列（500件まで）で送ってください");
  }
  return [...new Set(value as string[])];
};

type Parsed<P extends Record<string, Parser<unknown>>> = { [K in keyof P]?: ReturnType<P[K]> };

/** 知らない項目は断る。書かれた項目だけ検証して返す */
export function parseFields<P extends Record<string, Parser<unknown>>>(input: unknown, parsers: P, label = "リクエスト"): Parsed<P> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw badRequest(`${label}の形式が正しくありません`);
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    const parse = Object.hasOwn(parsers, key) ? parsers[key] : undefined;
    if (!parse) throw badRequest(`「${key}」は指定できません`);
    if (value !== undefined) out[key] = parse(value);
  }
  return out as Parsed<P>;
}

export function pick<T extends object, K extends keyof T>(source: T, keys: readonly K[]): Pick<T, K> {
  return Object.fromEntries(keys.map((key) => [key, source[key]])) as Pick<T, K>;
}

/** 緯度と経度は両方そろっているか、両方 null（または両方書かない）のどちらか */
export function checkCoordinates({ lat, lon }: { lat?: number | null; lon?: number | null }): void {
  if ((lat === undefined) !== (lon === undefined) || (lat === null) !== (lon === null)) {
    throw badRequest("緯度と経度は両方入力するか、両方空にしてください");
  }
}

export const placeFields = {
  status: oneOf("状態", ["want", "went"]),
  visibility: oneOf("公開範囲", ["private", "friends"]),
  name: text("店名", 100, { min: 1 }),
  lat: nullable(number("緯度", -90, 90)),
  lon: nullable(number("経度", -180, 180)),
  area: nullableText("エリア", 100),
  address: nullableText("住所", 300),
  googleUrl,
  note: text("一言", 2000),
  reason: text("理由", 2000),
  sourceName: nullableText("教えてくれた人", 100),
  visitedMonth,
  tags,
};
