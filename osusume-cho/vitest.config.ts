import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
  return {
    test: {
      projects: [
        {
          // Workers ランタイム上の本物のローカル D1 / R2 で動かす（API の振る舞い）
          plugins: [
            cloudflareTest({
              wrangler: { configPath: "./wrangler.jsonc" },
              miniflare: {
                // .dev.vars の有無でテスト結果が変わらないよう、値はここで固定する
                bindings: { APP_ENV: "local", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", MIGRATIONS: migrations },
              },
            }),
          ],
          test: { name: "workers", include: ["src/worker/**/*.test.ts", "src/shared/**/*.test.ts"], setupFiles: ["./src/worker/testing/setup.ts"] },
        },
        {
          // Node 上の小さなテスト（開発サーバーの鍵番、画面の純粋な関数）
          test: { name: "node", environment: "node", include: ["owner-gate.test.ts", "data-dir.test.ts", "scripts/**/*.test.ts", "src/client/**/*.test.ts"] },
        },
      ],
    },
  };
});
