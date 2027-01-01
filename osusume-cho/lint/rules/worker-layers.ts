import path from "node:path";
import type { Node, Rule } from "../ast.ts";

// src/worker の中の置き場。依存は一方向（http → usecases → domain、io は ports を実装する）。つなぐのは wiring/、index.ts は入口
const FOLDERS = ["domain", "ports", "usecases", "io", "http", "wiring"] as const;
type Place = (typeof FOLDERS)[number] | "index" | "shared" | "client";

const ALLOWED: Record<Exclude<Place, "index" | "shared" | "client">, Place[]> = {
  domain: ["domain", "shared"],
  ports: ["domain", "ports", "shared"],
  usecases: ["domain", "ports", "usecases", "shared"],
  io: ["domain", "ports", "io", "shared"],
  http: ["domain", "ports", "usecases", "http", "shared"],
  wiring: ["domain", "ports", "usecases", "io", "http", "wiring", "shared"],
};

const WHY: Record<string, string> = {
  domain: "domain/ は型と純粋な関数だけ。domain/ と src/shared/ しか読みません",
  ports: "ports/ は IO の型だけ。domain/ と src/shared/ しか読みません",
  usecases: "usecases/ は domain/・ports/・src/shared/ だけを読み、IO は引数で受け取ります（io/ と http/ は読みません）",
  io: "io/ は ports/ の実装。usecases/ と http/ は読みません（読まれる側です）",
  http: "http/ は usecases/ を呼ぶ口。io/ は読まず、つなぐのは wiring/ だけです",
  wiring: "wiring/ は io/ を usecases/ に、usecases/ を http/ に渡すだけ。入口の index.ts は読みません",
};

/** isFile は、調べるのがそのファイル自身のとき（src/worker/http.ts のような直下のファイルを、http/ の中と取り違えない） */
function placeOf(file: string, isFile = false): Place | undefined {
  const norm = file.split(path.sep).join("/");
  const worker = /\/src\/worker\/(.+?)(?:\.[cm]?[jt]sx?)?$/.exec(norm)?.[1];
  if (worker !== undefined) {
    if (worker === "index") return worker;
    const [first, ...rest] = worker.split("/");
    if (!isFile || rest.length > 0) return FOLDERS.find((folder) => folder === first);
    return undefined; // 置き場の決まっていないファイル（worker-layers の配置の検査が別に言う）
  }
  if (/\/src\/shared\//.test(norm)) return "shared";
  if (/\/src\/client\//.test(norm)) return "client";
  return undefined;
}

/** worker の置き場ごとの import の向きと、src/worker 直下に置いてよいファイル */
export const workerLayers: Rule = {
  meta: { type: "problem", docs: { description: "worker の domain / ports / usecases / io / http / wiring の import の向きを守る" } },
  create(context) {
    const norm = context.filename.split(path.sep).join("/");
    const me = placeOf(context.filename, true);
    const isWorker = /\/src\/worker\//.test(norm);
    if (!isWorker) return {};
    const directFile = /\/src\/worker\/[^/]+$/.test(norm);
    const check = (node: Node, source: unknown) => {
      if (typeof source !== "string" || !me || me === "index" || me === "shared" || me === "client") return;
      const allowed = ALLOWED[me];
      if (source.startsWith(".")) {
        const target = placeOf(path.resolve(path.dirname(context.filename), source));
        if (target && !allowed.includes(target)) {
          context.report({ node, message: `${me}/ から ${target === "index" ? "index.ts" : `${target}/`} を import しないでください（${source}）。${WHY[me]}。` });
        }
      } else if (me === "domain" || me === "ports") {
        context.report({ node, message: `${me}/ で「${source}」を import しないでください。${WHY[me]}（hono や Cloudflare の型も入れません）。` });
      } else if (me === "usecases" && /^(hono(\/|$)|cloudflare:|@cloudflare\/)/.test(source)) {
        context.report({ node, message: `usecases/ で「${source}」を import しないでください。${WHY[me]}。` });
      }
    };
    return {
      Program(node) {
        // src/worker 直下に置いてよいのは index.ts（入口）と、そのテストだけ。ほかは置き場のフォルダへ
        if (directFile && !/\/src\/worker\/index(\.test)?\.ts$/.test(norm)) {
          context.report({ node, message: "src/worker 直下に置いてよいのは index.ts（入口）と index.test.ts だけです。純粋な型・関数は domain/、IO の型は ports/、業務の流れは usecases/、D1・R2・fetch・時計・乱数は io/、Hono の口は http/、つなぐ所は wiring/ に置いてください。" });
        }
      },
      ImportDeclaration: (node) => check(node, node.source?.value),
      ExportNamedDeclaration: (node) => node.source && check(node, node.source.value),
      ExportAllDeclaration: (node) => check(node, node.source?.value),
      ImportExpression: (node) => node.source?.type === "Literal" && check(node, node.source.value),
    };
  },
};
