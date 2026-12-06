import tailwindcss from "@tailwindcss/vite";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [tailwindcss()],
  resolve: { alias: { "@": "/src" } },
  build: { rolldownOptions: { checks: { moduleLevelDirective: false } } },
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  test: { environment: "jsdom", globals: true, setupFiles: ["src/test-setup.ts"], clearMocks: true, restoreMocks: true, exclude: [...configDefaults.exclude, ".claude/**"] },
});
