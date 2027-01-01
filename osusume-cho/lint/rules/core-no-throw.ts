import { propertyName, type Node, type Rule } from "../ast.ts";

/** `if (import.meta.vitest) { … }` の中（テストの値を作れなかったときは、throw で落としてよい） */
function inTestBlock(node: Node): boolean {
  for (let child = node; child.parent; child = child.parent) {
    const { type, test, consequent } = child.parent;
    if (type === "IfStatement" && consequent === child && test.object?.type === "MetaProperty" && propertyName(test) === "vitest") return true;
  }
  return false;
}

/** domain/ と usecases/ では、起こりうる失敗を throw で返さない。Result の値で返せば、呼ぶ側が型で処理を忘れられなくなる */
export const coreNoThrow: Rule = {
  meta: { type: "problem", docs: { description: "domain/ と usecases/ で throw しない" } },
  create(context) {
    return {
      ThrowStatement(node) {
        if (inTestBlock(node)) return;
        context.report({
          node,
          message:
            "domain/ と usecases/ では throw しません。入力の誤り・見つからない・権限がないなど、起こりうる失敗は { ok: false, error } の Result の値で返し、http/ で状況コードに変えます。起きてはならない矛盾（バグ）だけは、`// oxlint-disable-next-line osusume/core-no-throw -- 理由` と書いて許せます。",
        });
      },
    };
  },
};
