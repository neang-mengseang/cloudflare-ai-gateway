import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "web",
  plugins: [react(), tailwindcss()],
  // The CSP only allows same-origin files, so never inline assets as data: URLs.
  build: { outDir: "../dist", emptyOutDir: true, assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
  // `npm run dev:web` hot-reloads the UI against `wrangler dev` on port 8787.
  server: { proxy: { "/admin/api": "http://127.0.0.1:8787", "/v1": "http://127.0.0.1:8787" } },
});
