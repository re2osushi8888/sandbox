import { propertyName, type Rule } from "../ast.ts";

// vitest.config.ts の includeSource と同じ場所。ここ以外の実装ファイルに書いたテストは、走らないまま気づかれない
const RUNS = /[/\\]src[/\\](worker[/\\]domain|shared|client[/\\]lib)[/\\].*\.ts$/;

/** 実装ファイルの中のテストは、純粋な関数の置き場だけ。ほかのテストは隣の <実装ファイル名>.test.ts に書く */
export const noInsourceTest: Rule = {
  meta: { type: "problem", docs: { description: "import.meta.vitest を、中のテストが走る3か所の外に書かない" } },
  create(context) {
    if (RUNS.test(context.filename)) return {};
    return {
      MemberExpression(node) {
        if (node.object.type !== "MetaProperty" || propertyName(node) !== "vitest") return;
        context.report({ node, message: "実装ファイルの中のテストは、src/worker/domain/・src/shared/・src/client/lib/ の .ts でしか走りません。ここに書いたテストは vitest の対象外です。隣の <実装ファイル名>.test.ts（または .test.tsx）に書いてください。" });
      },
    };
  },
};
