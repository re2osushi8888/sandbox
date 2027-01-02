import { inTestBlock, type Node, type Rule } from "../ast.ts";

// かな・漢字と、「」。・！？などの和文の記号
const JAPANESE = /[\u3001-\u30ff\u3400-\u9fff\uf900-\ufaff\uff01-\uffef]/;

/** 画面の文言は src/client/i18n/ の辞書に書く。直接書くと、英語の画面に日本語が残る */
export const noJapaneseText: Rule = {
  meta: { type: "problem", docs: { description: "src/client に日本語の文言を直接書かない" } },
  create(context) {
    const check = (node: Node, text: unknown) => {
      if (typeof text !== "string" || !JAPANESE.test(text) || inTestBlock(node)) return;
      context.report({
        node,
        message:
          "日本語の文言を直接書かないでください。src/client/i18n/ja.ts に足し（en.ts に英語を書くまで型が通りません）、import { t } from \"…/i18n\" して t.… で読みます。画面に出ない値なら、`// oxlint-disable-next-line osusume/no-japanese-text -- 理由` と書いて許せます。",
      });
    };
    return {
      // 正規表現は文言ではない（value が文字ではないので当たらない）
      Literal: (node) => check(node, node.value),
      TemplateElement: (node) => check(node, node.value.cooked),
      JSXText: (node) => check(node, node.value),
    };
  },
};
