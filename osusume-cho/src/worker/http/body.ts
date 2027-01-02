import type { Context } from "hono";
import type { FieldLabel, InputError } from "../domain/errors";
import { err, ok, type Result } from "../domain/result";
import type { ParsedBy, Parser } from "../domain/values";
import type { RequestError } from "./failure";

/** 読みながら数える。Content-Length は信用しない。超えたら null */
export async function readLimited(request: Request, maxBytes: number): Promise<Uint8Array | null> {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/** 送られてきた Content-Type。charset などの付け足しは除く */
export const contentTypeOf = (c: Context) => c.req.header("Content-Type")?.split(";")[0]?.trim().toLowerCase();

const JSON_LIMIT = 64 * 1024;

/**
 * JSON の本文を読み、parse で domain の型にする。application/json だけ受け付けるのは、ほかのサイトの form や
 * text/plain の送信（事前確認なしで飛ぶ）で書き込まれないようにするため
 */
export async function readBody<T, E>(c: Context, parse: Parser<T, E>): Promise<Result<T, E | RequestError>> {
  if (contentTypeOf(c) !== "application/json") return err({ kind: "not_json" });
  const bytes = await readLimited(c.req.raw, JSON_LIMIT);
  if (!bytes) return err({ kind: "body_too_large" });
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return err({ kind: "broken_json" });
  }
  return parse(body);
}

type ErrorOf<P> = P extends (value: unknown) => Result<unknown, infer E> ? E : never;
type FieldsOf<Parsers> = { readonly [Key in keyof Parsers]?: ParsedBy<Parsers[Key]> };

/** 書かれた項目だけを確かめて返す。知らない項目は断る。無くてはならない項目は、呼んだ側が確かめる */
export const fieldsOf =
  <Parsers extends Record<string, Parser<unknown, unknown>>>(parsers: Parsers, label: FieldLabel = "リクエスト"): Parser<FieldsOf<Parsers>, InputError | ErrorOf<Parsers[keyof Parsers]>> =>
  (input) => {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return err({ kind: "bad_shape", label });
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      const parse = Object.hasOwn(parsers, key) ? parsers[key] : undefined;
      if (!parse) return err({ kind: "unknown_field", name: key });
      if (value === undefined) continue;
      const parsed = parse(value) as Result<unknown, ErrorOf<Parsers[keyof Parsers]>>;
      if (!parsed.ok) return parsed;
      out[key] = parsed.value;
    }
    return ok(out as FieldsOf<Parsers>);
  };

/** 項目が1つだけの本文。書かれていなければ missing で断る */
export const onlyField = <T>(name: string, parse: Parser<T>, missing: InputError): Parser<T> => {
  const parseFields = fieldsOf({ [name]: parse });
  return (input) => {
    const fields = parseFields(input);
    if (!fields.ok) return fields;
    const value = fields.value[name];
    return value === undefined ? err(missing) : ok(value);
  };
};
