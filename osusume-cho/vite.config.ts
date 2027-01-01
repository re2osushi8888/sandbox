import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { stateDir } from "./data-dir.ts";
import { ownerGate } from "./owner-gate.ts";

// Local Explorer は /cdn-cgi/local/explorer/api に D1 の全データ（非公開の場所を含む）を
// 認証なしで出す。LAN に開く dev サーバーでは使わせない
process.env.X_LOCAL_EXPLORER = "false";
process.env.X_LOCAL_OBSERVABILITY = "false";

export default defineConfig(({ command }) => ({
  // 実装ファイルの中のテスト（if (import.meta.vitest)）を、ビルドから落とす
  define: { "import.meta.vitest": "undefined" },
  plugins: [
    ownerGate(), // ほかの処理より先に置く
    react(),
    // inspector（既定は 9229）は LAN に開けない。リモートバインディングも使わない。
    // D1 / R2 の本体は worktree の外（mise.toml の OSUSUME_DATA_DIR）で、wrangler の --persist-to と同じ場所。
    // ビルドでは使わないので、mise を通さない vite build でも動くようにしてある
    cloudflare({ inspectorPort: false, remoteBindings: false, ...(command === "serve" ? { persistState: { path: stateDir() } } : {}) }),
  ],
  server: {
    port: 5173,
    strictPort: true,
    // LAN から .local の名前で開く用。true にすると DNS rebinding を許してしまう
    allowedHosts: [".local"],
    fs: {
      strict: true,
      allow: [import.meta.dirname],
      // deny を指定すると Vite の既定が消えるので、既定分も書く
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", ".dev.vars*", "**/.dev.vars*", ".owner-key", "backups/**", "**/backups/**", ".wrangler", "**/.wrangler/**"],
    },
  },
}));
