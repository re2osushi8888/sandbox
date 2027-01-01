import { propertyName, type Node, type Rule } from "../ast.ts";

// user_id を持つ表。この表を触る SQL には user_id が要る（写真・タグ・リストの中身は、場所から持ち主をたどる）
const SCOPED = /\b(?:FROM|JOIN|UPDATE|INTO)\s+(?:places|lists|friends|questions)\b/i;

/** 文字列・テンプレート・同じファイルの定数から、SQL の文字を組み立てる。分からない部分は空にする */
function textOf(node: Node | undefined, consts: Map<string, Node>, depth = 0): string | undefined {
  if (!node || depth > 5) return undefined;
  switch (node.type) {
    case "Literal":
      return typeof node.value === "string" ? node.value : undefined;
    case "TemplateLiteral": {
      let out = "";
      for (const [i, q] of (node.quasis as Node[]).entries()) {
        out += q.value.cooked ?? q.value.raw;
        const expr = node.expressions[i];
        if (!expr) continue;
        const part = textOf(expr, consts, depth + 1);
        // 別のファイルから来た SQL の断片（名前だけの式）は中が見えない。見えないものは判定しない
        if (part === undefined && expr.type === "Identifier") return undefined;
        out += part ?? "";
      }
      return out;
    }
    case "BinaryExpression":
      return node.operator === "+" ? (textOf(node.left, consts, depth + 1) ?? "") + (textOf(node.right, consts, depth + 1) ?? "") : undefined;
    case "Identifier":
      return textOf(consts.get(node.name), consts, depth + 1);
    case "TSAsExpression":
    case "TSSatisfiesExpression":
      return textOf(node.expression, consts, depth + 1);
    default:
      return undefined;
  }
}

/**
 * 自分の帳面の表（places / lists / friends / questions）を触る SQL は、必ず user_id で絞る（他の人のものは「無い」のと同じにする決まり）。
 * 友達リンクなどトークンで引く入口と、トリガーで守られた子の行だけは、`.prepare(` の前の行に
 * `// oxlint-disable-next-line osusume/sql-needs-user-id -- 理由` と書いて許す（理由は disable-needs-reason が必須にする）
 */
export const sqlNeedsUserId: Rule = {
  meta: { type: "problem", docs: { description: "worker の SQL が user_id なしで持ち主のある表を触らない" } },
  create(context) {
    const consts = new Map<string, Node>();
    const prepares: Node[] = [];
    return {
      VariableDeclarator(node) {
        if (node.id.type === "Identifier" && node.init) consts.set(node.id.name, node.init);
      },
      CallExpression(node) {
        if (node.callee.type === "MemberExpression" && propertyName(node.callee) === "prepare" && node.arguments[0]) prepares.push(node);
      },
      "Program:exit"() {
        for (const call of prepares) {
          const sql = textOf(call.arguments[0], consts);
          if (sql === undefined || /user_id/i.test(sql)) continue;
          const table = SCOPED.exec(sql)?.[0];
          if (!table) continue;
          context.report({
            node: call.callee.property,
            message: `この SQL（${table}）に user_id がありません。自分の帳面の表は user_id で絞り、ほかの人のものは「無い」のと同じ扱いにします（docs/design.md「守ること」9）。WHERE … AND user_id = ? を足してください。トークンで引く公開の入口や、トリガーで守られた子の行だけは、「.prepare(」の前の行に「// oxlint-disable-next-line osusume/sql-needs-user-id -- 理由」と書いて許せます。`,
          });
        }
      },
    };
  },
};
