import { globalName, propertyName, type Rule } from "../ast.ts";

const CONSTRUCTORS = new Set(["XMLHttpRequest", "EventSource", "WebSocket"]);

/** 画面から外へ出る通信は lib/api.ts に集める（401 の扱い・エラーの形・キャンセルを1か所で揃えるため） */
export const noDirectNetwork: Rule = {
  meta: { type: "problem", docs: { description: "fetch などを lib/api.ts の外で直接使わない" } },
  create(context) {
    const say = (node: Parameters<typeof context.report>[0]["node"], what: string) =>
      context.report({ node, message: `${what} を直接使わないでください。通信は src/client/lib/api.ts の関数（または新しく足す関数）を通します。401 の扱い・エラーの形・キャンセルを揃えるためです。` });
    return {
      CallExpression(node) {
        const callee = node.callee;
        if (globalName(callee) === "fetch") say(node, "fetch");
        else if (callee.type === "MemberExpression" && propertyName(callee) === "sendBeacon" && globalName(callee.object) === "navigator") say(node, "navigator.sendBeacon");
      },
      NewExpression(node) {
        const name = globalName(node.callee);
        if (name && CONSTRUCTORS.has(name)) say(node, name);
      },
    };
  },
};
