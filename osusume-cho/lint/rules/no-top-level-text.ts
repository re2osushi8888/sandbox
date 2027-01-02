import { inTestBlock, type Node, type Rule } from "../ast.ts";

const isFunction = (node: Node) => /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(node.type);

/** i18n の t は言語を替えると中身が入れ替わる。ファイルを読み込むときに1回だけ読むと、初めの日本語のまま残る */
export const noTopLevelText: Rule = {
  meta: { type: "problem", docs: { description: "i18n の t を、関数の外で読まない" } },
  create(context) {
    let imported = false;
    return {
      ImportDeclaration(node) {
        if (/(^|\/)i18n$/.test(node.source.value) && node.specifiers.some((s: Node) => s.local.name === "t")) imported = true;
      },
      Identifier(node) {
        if (!imported || node.name !== "t" || node.parent?.type === "ImportSpecifier" || inTestBlock(node)) return;
        const { parent } = node;
        // `x.t` や `{ t: 1 }` のような名前だけのものは対象外
        if ((parent?.type === "MemberExpression" && parent.property === node && !parent.computed) || (parent?.type === "Property" && parent.key === node && !parent.shorthand)) return;
        for (let up = parent; up; up = up.parent) if (isFunction(up)) return;
        context.report({ node, message: "i18n の t を、関数の外（ファイルの最上位の定数など）で読まないでください。言語を替えても、読み込んだときの日本語のまま残ります。描画やイベントの関数の中で読みます。" });
      },
    };
  },
};
