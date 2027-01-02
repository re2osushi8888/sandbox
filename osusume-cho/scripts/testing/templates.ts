// smoke テストで共有する D1 を、1回だけ作る。テストは、これをコピーして使う（そのたびにマイグレーションを流さない）
//   old  小さな版の列（0006）が入る前の帳面
//   new  いまの帳面
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    templates: { old: string; new: string };
  }
}

const root = path.resolve(import.meta.dirname, "../..");

export default function setup(project: TestProject) {
  const dir = mkdtempSync(path.join(tmpdir(), "osusume-template-"));
  const env = { ...process.env, WRANGLER_LOG_PATH: path.join(dir, "logs"), WRANGLER_SEND_METRICS: "false" };
  const migrate = (state: string, ...args: string[]) =>
    execFileSync(path.join(root, "node_modules/.bin/wrangler"), ["d1", "migrations", "apply", "DB", ...args, "--local", "--persist-to", state], { cwd: root, env, stdio: "pipe" });

  const partial = path.join(dir, "partial");
  mkdirSync(path.join(partial, "migrations"), { recursive: true });
  for (const file of readdirSync(path.join(root, "migrations"))) {
    if (file < "0006") cpSync(path.join(root, "migrations", file), path.join(partial, "migrations", file));
  }
  const config = { ...(JSON.parse(readFileSync(path.join(root, "wrangler.jsonc"), "utf8")) as object), main: undefined, assets: undefined, $schema: undefined };
  writeFileSync(path.join(partial, "wrangler.json"), JSON.stringify(config));

  const templates = { old: path.join(dir, "old"), new: path.join(dir, "new") };
  migrate(templates.old, "--config", path.join(partial, "wrangler.json"));
  cpSync(templates.old, templates.new, { recursive: true });
  migrate(templates.new);
  project.provide("templates", templates);
  return () => rmSync(dir, { recursive: true, force: true });
}
