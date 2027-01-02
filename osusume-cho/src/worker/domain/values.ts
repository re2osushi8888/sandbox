import type { Brand } from "./ids";
import type { FieldLabel, InputError } from "./errors";
import { err, ok, type Result } from "./result";

// 決まりのある値は、外から入るときに1回だけ確かめて印の付いた型にする。中ではもう確かめない

export type Parser<T, E = InputError> = (value: unknown) => Result<T, E>;
export type ParsedBy<P> = P extends (value: unknown) => infer R ? (R extends { ok: true; value: infer T } ? T : never) : never;

/** 長さを確かめた文字。項目ごとに別の型なので、「理由」を「一言」に入れることはできない */
export type Text<Label extends string> = Brand<string, Label>;

export const text =
  <const Label extends FieldLabel>(label: Label, max: number, { min = 0 }: { min?: number } = {}): Parser<Text<Label>> =>
  (value) => {
    if (typeof value !== "string") return err({ kind: "not_text", label });
    const trimmed = value.trim();
    const size = [...trimmed].length;
    if (size < min) return err({ kind: "empty", label });
    if (size > max) return err({ kind: "too_long", label, max });
    return ok(trimmed as Text<Label>);
  };

export const nullable =
  <T, E>(parse: Parser<T, E>): Parser<T | null, E> =>
  (value) =>
    value === null ? ok(null) : parse(value);

/** 空欄は null として扱う（フォームの空欄をそのまま送れるように） */
export const nullableText = <const Label extends FieldLabel>(label: Label, max: number): Parser<Text<Label> | null> => {
  const parse = text(label, max);
  return (value) => {
    if (value === null) return ok(null);
    const parsed = parse(value);
    return parsed.ok && parsed.value === "" ? ok(null) : parsed;
  };
};

export const oneOf =
  <const T extends string>(label: FieldLabel, choices: readonly T[]): Parser<T> =>
  (value) => {
    const found = choices.find((choice) => choice === value);
    return found === undefined ? err({ kind: "not_a_choice", label, choices }) : ok(found);
  };

export const numberIn =
  <const Label extends FieldLabel>(label: Label, min: number, max: number): Parser<Brand<number, Label>> =>
  (value) =>
    typeof value === "number" && Number.isFinite(value) && value >= min && value <= max
      ? ok(value as Brand<number, Label>)
      : err({ kind: "out_of_range", label, min, max });

export const bool: Parser<boolean> = (value) => (typeof value === "boolean" ? ok(value) : err({ kind: "not_boolean" }));

const MAX_IDS = 500;
/** id の並び。順番を保ち、同じ id は1つにまとめる */
export const idsOf =
  <Id extends string>(id: (raw: string) => Id): Parser<readonly Id[]> =>
  (value) =>
    Array.isArray(value) && value.length <= MAX_IDS && value.every((item) => typeof item === "string")
      ? ok([...new Set(value)].map(id))
      : err({ kind: "bad_ids", max: MAX_IDS });

if (import.meta.vitest) {
  const { expect, it } = import.meta.vitest;

  it("trims text and counts characters, not UTF-16 units", () => {
    expect(text("店名", 2)(" 🍜🍣 ")).toEqual({ ok: true, value: "🍜🍣" });
    expect(text("店名", 2)("🍜🍣🍺")).toEqual({ ok: false, error: { kind: "too_long", label: "店名", max: 2 } });
    expect(text("店名", 2, { min: 1 })("  ")).toEqual({ ok: false, error: { kind: "empty", label: "店名" } });
    expect(nullableText("エリア", 2)("  ")).toEqual({ ok: true, value: null });
  });

  it("refuses numbers outside the range and things that are not numbers", () => {
    expect(numberIn("緯度", -90, 90)(90)).toEqual({ ok: true, value: 90 });
    for (const bad of [90.1, Number.NaN, "35"]) expect(numberIn("緯度", -90, 90)(bad)).toEqual({ ok: false, error: { kind: "out_of_range", label: "緯度", min: -90, max: 90 } });
  });

  it("keeps the order of ids and drops repeats", () => {
    expect(idsOf((raw) => raw)(["b", "a", "b"])).toEqual({ ok: true, value: ["b", "a"] });
    expect(idsOf((raw) => raw)([1])).toEqual({ ok: false, error: { kind: "bad_ids", max: 500 } });
  });
}
