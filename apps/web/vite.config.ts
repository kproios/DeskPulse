import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The hub serves the built app and the API on the same origin in production.
// In development, Vite proxies /api and /ws to a locally running hub.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://127.0.0.1:8790", changeOrigin: true },
      "/ws": { target: "ws://127.0.0.1:8790", ws: true },
    },
  },
  build: {
    outDir: "dist",
    assetsInlineLimit: 0,
    sourcemap: false,
  },
});