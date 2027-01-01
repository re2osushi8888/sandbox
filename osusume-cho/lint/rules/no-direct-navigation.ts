import { globalName, propertyName, type Node, type Rule } from "../ast.ts";

const HISTORY = new Set(["pushState", "replaceState", "back", "forward", "go"]);
const LOCATION = new Set(["assign", "replace"]);

/** 画面の移動は lib/nav.ts を通す（積んだ履歴の数え方と「戻る」の見張りが、ここでしか合わないため） */
export const noDirectNavigation: Rule = {
  meta: { type: "problem", docs: { description: "history / location の書き換えを lib/nav.ts の外で直接しない" } },
  create(context) {
    const say = (node: Node, what: string) =>
      context.report({
        node,
        message: `${what} を直接使わないでください。画面の移動は src/client/lib/nav.ts の navigate / openParams / closeParams / setParams を通します。nav.ts が積んだ履歴の数と「戻る」の見張りがずれるためです（足りない動きは nav.ts に足します）。`,
      });
    return {
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== "MemberExpression") {
          return;
        }
        const method = propertyName(callee);
        const target = globalName(callee.object);
        if (!method) return;
        if (target === "history" && HISTORY.has(method)) say(node, `history.${method}()`);
        else if (target === "location" && LOCATION.has(method)) say(node, `location.${method}()`);
        else if (method === "open" && callee.object.type === "Identifier" && callee.object.name === "window") say(node, "window.open()");
      },
      AssignmentExpression(node) {
        const left = node.left;
        if (globalName(left) === "location") say(node, "location への代入");
        else if (left.type === "MemberExpression" && globalName(left.object) === "location") say(node, `location.${propertyName(left) ?? "…"} への代入`);
      },
    };
  },
};
