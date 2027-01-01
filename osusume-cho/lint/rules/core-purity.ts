import { globalName, propertyName, type Node, type Rule } from "../ast.ts";

/** domain/ と usecases/ は、時計・乱数・通信・ログを直接触らない（ports で受け取る）。テストで値を固定でき、同じ入力に同じ結果が返る */
export const corePurity: Rule = {
  meta: { type: "problem", docs: { description: "domain/ と usecases/ で Date.now・Math.random・crypto・fetch・console を使わない" } },
  create(context) {
    const say = (node: Node, what: string, instead: string) =>
      context.report({ node, message: `domain/ と usecases/ では ${what} を使えません。${instead}を ports/ に定義して、引数で受け取ってください（実装は io/ に置きます）。同じ入力に同じ結果が返り、テストで値を固定できるようにするためです。` });
    return {
      CallExpression(node) {
        const callee = node.callee;
        if (globalName(callee) === "fetch") return say(node, "fetch", "通信");
        if (callee.type !== "MemberExpression") return;
        const method = propertyName(callee);
        const target = globalName(callee.object);
        if (target === "Date" && method === "now") say(node, "Date.now()", "時計（clock.now()）");
        else if (target === "Math" && method === "random") say(node, "Math.random()", "乱数（ids / tokens）");
        else if (target === "crypto" && (method === "randomUUID" || method === "getRandomValues")) say(node, `crypto.${method}()`, "乱数（ids / tokens）");
        else if (target === "console") say(node, "console", "ログ（logger）");
      },
      NewExpression(node) {
        if (globalName(node.callee) === "Date" && node.arguments.length === 0) say(node, "new Date()（引数なし）", "時計（clock.now()）");
      },
    };
  },
};
