import { propertyName, type Rule } from "../ast.ts";

const SQL = /\b(?:SELECT\b[\s\S]*\bFROM|INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+TABLE)\b/i;

/** SQL と D1 の `.prepare()` は src/worker/io/ の中だけ。業務の流れ（usecases）と HTTP の口（http）に SQL が混ざると、user_id の絞り忘れを見張る場所が散らばる */
export const sqlOnlyInIo: Rule = {
  meta: { type: "problem", docs: { description: "SQL と .prepare() を src/worker/io/ の外に書かない" } },
  create(context) {
    if (/[/\\]src[/\\]worker[/\\]io[/\\]/.test(context.filename)) return {};
    const say = (node: Parameters<typeof context.report>[0]["node"], what: string) =>
      context.report({ node, message: `${what} は src/worker/io/ の中だけに書きます。ここでは ports/ の型の関数（例: places.find(userId, id)）を呼び、SQL は io/ の実装に置いてください。D1 を触る場所を io/ に集めて、user_id の絞り忘れを1か所で見張るためです。` });
    return {
      CallExpression(node) {
        if (node.callee.type === "MemberExpression" && propertyName(node.callee) === "prepare") say(node.callee.property, "D1 の .prepare()");
      },
      Literal(node) {
        if (typeof node.value === "string" && SQL.test(node.value)) say(node, "SQL の文字列");
      },
      TemplateLiteral(node) {
        const text = (node.quasis as { value: { cooked?: string | null; raw: string } }[]).map((q) => q.value.cooked ?? q.value.raw).join(" ");
        if (SQL.test(text)) say(node, "SQL の文字列");
      },
    };
  },
};
