import type { Rule } from "../ast.ts";

/** domain/ の純粋な関数のテストは、同じファイルの末尾に書く。別ファイルの *.test.ts は vitest の対象にも入れていないので、置いても走らない */
export const noTestFileInDomain: Rule = {
  meta: { type: "problem", docs: { description: "src/worker/domain/ に *.test.ts を置かない" } },
  create(context) {
    if (!/[/\\]src[/\\]worker[/\\]domain[/\\].*\.test\.tsx?$/.test(context.filename)) return {};
    return {
      Program(node) {
        context.report({ node, message: "domain/ のテストは別ファイルにせず、実装と同じファイルの末尾に `if (import.meta.vitest) { const { describe, it, expect } = import.meta.vitest; … }` で書いてください（CLAUDE.md「テストの置き場所」）。" });
      },
    };
  },
};
