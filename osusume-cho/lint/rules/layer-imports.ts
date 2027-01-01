import path from "node:path";
import type { Node, Rule } from "../ast.ts";

type Layer = "client" | "worker" | "shared";

// 置き場ごとに、読み込んではいけない置き場と、読み込んではいけないパッケージ
const FORBIDDEN: Record<Layer, { layers: Layer[]; packages: RegExp }> = {
  client: { layers: ["worker"], packages: /^(hono(\/|$)|cloudflare:|@cloudflare\/)/ },
  worker: { layers: ["client"], packages: /^(react(\/|$)|react-dom(\/|$)|maplibre-gl$|@tanstack\/react-)/ },
  shared: { layers: ["client", "worker"], packages: /^(hono(\/|$)|cloudflare:|@cloudflare\/|react(\/|$)|react-dom(\/|$)|maplibre-gl$)/ },
};

const layerOf = (file: string): Layer | undefined => /[/\\]src[/\\](client|worker|shared)[/\\]/.exec(file)?.[1] as Layer | undefined;

/** client（画面）・worker（サーバー）・shared（両方が使う型）の境目を守る。画面にサーバーのコードが入ると、鍵や SQL がブラウザへ届く */
export const layerImports: Rule = {
  meta: { type: "problem", docs: { description: "client / worker / shared の境目をまたいで import しない" } },
  create(context) {
    const layer = layerOf(context.filename);
    if (!layer) return {};
    const rule = FORBIDDEN[layer];
    const check = (node: Node, source: unknown) => {
      if (typeof source !== "string") return;
      if (source.startsWith(".")) {
        const target = layerOf(path.resolve(path.dirname(context.filename), source) + path.sep);
        if (target && rule.layers.includes(target)) {
          const allowed = layer === "shared" ? "shared には、client と worker のどちらからも読まれる型と純粋な関数だけを置きます" : "共通にしたいものは src/shared/ に移します";
          context.report({ node, message: `src/${layer}/ から src/${target}/ を import しないでください（${source}）。${allowed}。` });
        }
      } else if (rule.packages.test(source)) {
        context.report({ node, message: `src/${layer}/ で「${source}」を import しないでください。この置き場では使わないパッケージです（画面とサーバーで使うものを分けています）。` });
      }
    };
    return {
      ImportDeclaration: (node) => check(node, node.source?.value),
      ExportNamedDeclaration: (node) => node.source && check(node, node.source.value),
      ExportAllDeclaration: (node) => check(node, node.source?.value),
      ImportExpression: (node) => node.source?.type === "Literal" && check(node, node.source.value),
    };
  },
};
