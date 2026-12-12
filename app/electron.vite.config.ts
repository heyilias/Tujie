import { existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const alias = {
  "@shared": here("./src/shared"),
  "@generated": here("./src/generated"),
  "@renderer": here("./src/renderer"),
};

// The dev server may also read the repo's fixtures and the eval's paper crops (the board preview
// page replays them over those pages) and
// node_modules wherever it really lives (a worktree may link it from the main checkout).
const nodeModules = here("./node_modules");
const devFiles = [here("."), here("../contracts/fixtures"), here("../eval/dataset"), ...(existsSync(nodeModules) ? [realpathSync(nodeModules)] : [])];

export default defineConfig({
  main: { plugins: [externalizeDepsPlugin()], resolve: { alias } },
  // One preload file for all windows (see src/preload/index.ts): sandboxed preloads cannot load chunks.
  preload: { plugins: [externalizeDepsPlugin()], resolve: { alias } },
  renderer: {
    plugins: [react()],
    resolve: { alias },
    // Electron resolves "localhost" to 127.0.0.1 while Node's Vite may bind ::1 only: pin IPv4.
    server: { host: "127.0.0.1", fs: { allow: devFiles } },
    build: {
      rollupOptions: {
        // board-preview.html is a dev-only review page: it is not built into the app.
        input: {
          index: here("./src/renderer/index.html"),
          overlay: here("./src/renderer/overlay.html"),
          highlighter: here("./src/renderer/highlighter.html"),
          board: here("./src/renderer/board.html"),
          settings: here("./src/renderer/settings.html"),
        },
      },
    },
  },
});
