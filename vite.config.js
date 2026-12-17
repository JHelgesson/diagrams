import { cpSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { sveltekit } from "@sveltejs/kit/vite";

// Serve the SDK fonts from the same origin in dev and packaged Tauri builds.
cpSync("node_modules/@excalidraw/excalidraw/dist/prod/fonts", "static/excalidraw/fonts", { recursive: true });

const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig({
  plugins: [tailwindcss(), sveltekit()],
  worker: { format: "es" },
  resolve: {
    // Graphology inside the LikeC4 layout engine uses Node's EventEmitter.
    alias: { "node:events": "events/events.js" },
    conditions: process.env.VITEST ? ["browser"] : undefined,
  },
  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,

  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"]
    }
  },
});
