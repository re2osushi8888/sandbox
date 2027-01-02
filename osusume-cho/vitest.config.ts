import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// 口を偽物にして試すので、Workers も D1 も起こさず Node の上で動かす
const USECASES = "src/worker/usecases/**/*.test.ts";

const SMOKE = "scripts/**/*.smoke.test.ts";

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
                bindings: { APP_ENV: "local", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", TEST_LOGIN: "", MIGRATIONS: migrations },
              },
            }),
          ],
          test: { name: "workers", include: ["src/worker/**/*.test.ts", "src/shared/**/*.test.ts"], exclude: [USECASES], setupFiles: ["./src/worker/testing/setup.ts"] },
        },
        {
          // Node 上の小さなテスト（開発サーバーの鍵番、画面の純粋な関数、domain と usecase）
          test: {
            name: "node",
            environment: "node",
            include: ["owner-gate.test.ts", "data-dir.test.ts", "scripts/**/*.test.ts", "seed/**/*.test.ts", "src/client/**/*.test.ts", "lint/**/*.test.ts", USECASES],
            exclude: [SMOKE],
            includeSource: ['src/worker/domain/**/*.ts', 'src/shared/**/*.ts', 'src/client/lib/**/*.ts'],
          },
        },
        {
          // 本物の wrangler と sqlite3 を子プロセスで起こす。遅いので、mise run check だけが走らせる
          test: { name: "smoke", environment: "node", include: [SMOKE], globalSetup: ["./scripts/testing/templates.ts"] },
        },
      ],
    },
  };
});
