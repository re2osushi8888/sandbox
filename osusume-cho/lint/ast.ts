// lint ルール共通の、ごく小さな AST の型と道具（ESTree の一部だけ）。

export interface Node {
  type: string;
  parent?: Node;
  // eslint-disable-next-line typescript/no-explicit-any -- ESTree の節は種類ごとに形が違い、ここで全部は書かない。自作ルールの中だけで使う
  [key: string]: any;
}

export interface Context {
  filename: string;
  sourceCode: { getAllComments(): Node[] };
  report(descriptor: { node: Node; message: string }): void;
}

export interface Rule {
  meta?: { type?: string; docs?: { description: string } };
  create(context: Context): Record<string, ((node: Node) => void) | undefined>;
}

const GLOBAL_OBJECTS = new Set(["window", "globalThis", "self"]);

/** `window.x` / `globalThis.x` の x、または素の `x` なら x の名前。それ以外は undefined（`foo.history` など別物） */
export function globalName(node: Node | undefined): string | undefined {
  if (!node) return undefined;
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression" && !node.computed && node.object.type === "Identifier" && GLOBAL_OBJECTS.has(node.object.name) && node.property.type === "Identifier") {
    return node.property.name;
  }
  return undefined;
}

/** `a.b` の b の名前（`a["b"]` も）。計算された名前は undefined */
export function propertyName(node: Node): string | undefined {
  if (node.type !== "MemberExpression") return undefined;
  if (!node.computed && node.property.type === "Identifier") return node.property.name;
  if (node.computed && node.property.type === "Literal" && typeof node.property.value === "string") return node.property.value;
  return undefined;
}

/** `if (import.meta.vitest) { … }` の中 */
export function inTestBlock(node: Node): boolean {
  for (let child = node; child.parent; child = child.parent) {
    const { type, test, consequent } = child.parent;
    if (type === "IfStatement" && consequent === child && test.object?.type === "MetaProperty" && propertyName(test) === "vitest") return true;
  }
  return false;
}
