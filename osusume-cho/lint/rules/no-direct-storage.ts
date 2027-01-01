import { globalName, propertyName, type Node, type Rule } from "../ast.ts";

const STORAGES = new Set(["localStorage", "sessionStorage", "indexedDB", "cookieStore"]);

/** 端末に残すものは lib/device.ts の store を通す（鍵の付け方と、書けない環境での握りつぶしを1か所にするため） */
export const noDirectStorage: Rule = {
  meta: { type: "problem", docs: { description: "localStorage などを lib/device.ts の外で直接使わない" } },
  create(context) {
    const say = (node: Node, what: string) =>
      context.report({ node, message: `${what} を直接使わないでください。端末に残すものは src/client/lib/device.ts の store（get / set / remove / keys）を通します。書けない環境（プライベートブラウズ）での失敗を1か所で受けるためです。` });
    return {
      Identifier(node) {
        if (!STORAGES.has(node.name)) return;
        const parent = node.parent;
        if (!parent) return;
        // `x.localStorage`、`{ localStorage: 1 }`、`function localStorage` のような名前だけのものは対象外
        if (parent.type === "MemberExpression" && parent.property === node && !parent.computed) return;
        if (parent.type === "Property" && parent.key === node && !parent.computed && !parent.shorthand) return;
        if (/^(Import|Export)/.test(parent.type) || parent.type === "TSPropertySignature" || parent.type === "TSTypeReference") return;
        say(node, node.name);
      },
      MemberExpression(node) {
        // window.localStorage / globalThis.localStorage
        const name = globalName(node);
        if (name && STORAGES.has(name) && node.object.type === "Identifier") say(node, `${node.object.name}.${name}`);
        // document.cookie
        if (node.object.type === "Identifier" && node.object.name === "document" && propertyName(node) === "cookie") say(node, "document.cookie");
      },
    };
  },
};
