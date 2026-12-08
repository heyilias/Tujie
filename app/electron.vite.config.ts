import { fileURLToPath } from "node:url";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const alias = {
  "@shared": here("./src/shared"),
  "@generated": here("./src/generated"),
  "@renderer": here("./src/renderer"),
};

export default defineConfig({
  main: { plugins: [externalizeDepsPlugin()], resolve: { alias } },
  // One preload file for all windows (see src/preload/index.ts): sandboxed preloads cannot load chunks.
  preload: { plugins: [externalizeDepsPlugin()], resolve: { alias } },
  renderer: {
    plugins: [react()],
    resolve: { alias },
    // Electron resolves "localhost" to 127.0.0.1 while Node's Vite may bind ::1 only: pin IPv4.
    server: { host: "127.0.0.1" },
    build: {
      rollupOptions: {
        input: {
          index: here("./src/renderer/index.html"),
          overlay: here("./src/renderer/overlay.html"),
          highlighter: here("./src/renderer/highlighter.html"),
        },
      },
    },
  },
});
