import { propertyName, type Node, type Rule } from "../ast.ts";

const TESTS = new Set(["describe", "it", "test", "suite"]);
const BANNED = new Set(["skip", "only"]);

/** `it.concurrent.skip` や `test.each([…]).only` の根元の名前 */
function rootName(node: Node | undefined): string | undefined {
  if (!node) return undefined;
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression") return rootName(node.object);
  if (node.type === "CallExpression") return rootName(node.callee);
  if (node.type === "TaggedTemplateExpression") return rootName(node.tag);
  return undefined;
}

// oxlint の vitest/no-disabled-tests と no-focused-tests は *.test.ts しか見ず、実装ファイルの中のテストを見逃すので、自作する
/** テストを飛ばしたり、1つだけに絞ったりしたまま残さない */
export const noSkipOnly: Rule = {
  meta: { type: "problem", docs: { description: "テストの .skip / .only を残さない" } },
  create(context) {
    const say = (node: Node, what: string) =>
      context.report({ node, message: `テストに ${what} を残さないでください。飛ばしたり絞ったりすると、ほかのテストが走らないまま成功に見えます。落ちるテストは、原因を直してください。` });
    return {
      MemberExpression(node) {
        const name = propertyName(node);
        if (name && BANNED.has(name) && TESTS.has(rootName(node.object) ?? "")) say(node, `.${name}`);
      },
      // it("…", { skip: true }, fn) の書き方
      CallExpression(node) {
        if (!TESTS.has(rootName(node.callee) ?? "")) return;
        for (const arg of node.arguments as Node[]) {
          if (arg.type !== "ObjectExpression") continue;
          for (const p of arg.properties as Node[]) {
            const key = p.key?.name ?? p.key?.value;
            if (BANNED.has(key) && p.value?.value === true) say(p, `{ ${key}: true }`);
          }
        }
      },
    };
  },
};
