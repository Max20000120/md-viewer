import { defineConfig } from "vitest/config";

export default defineConfig({
  clearScreen: false,
  server: { port: 5183, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  // Mermaid 會按圖表種類分檔載入，單檔偏大是正常的。
  test: { environment: "jsdom", include: ["tests/**/*.test.ts"] },
  build: { target: "chrome120", chunkSizeWarningLimit: 4000 },
});
