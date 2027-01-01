import type { Rule } from "../ast.ts";

const DIRECTIVE = /^\s*(?:eslint|oxlint)-disable(?:-next-line|-line)?(?<rest>[\s\S]*)$/;

/** 検査を止める注釈には、止める規則の名前と理由（`-- 理由`）を書く。AI が緑にするためだけに消さないようにする */
export const disableNeedsReason: Rule = {
  meta: { type: "problem", docs: { description: "eslint-disable / oxlint-disable に規則名と理由を書く" } },
  create(context) {
    return {
      Program() {
        const source = context.sourceCode;
        for (const comment of source.getAllComments()) {
          const rest = DIRECTIVE.exec(comment.value)?.groups?.rest;
          if (rest === undefined) continue;
          const [rules = "", ...reason] = rest.split(/\s--\s/);
          if (!rules.trim()) {
            context.report({ node: comment, message: "規則の名前のない disable は使えません。止める規則を名指しして、`// eslint-disable-next-line 規則名 -- 理由` の形で書いてください。" });
          } else if (!reason.join("").trim()) {
            context.report({ node: comment, message: "disable には理由が要ります。`// eslint-disable-next-line 規則名 -- なぜこの行は規則に従わなくてよいか` の形で書いてください。直せるなら注釈ではなくコードを直します（docs/react.md）。" });
          }
        }
      },
    };
  },
};
