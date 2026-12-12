import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Порты нужны только для `npm run dev`; в сборке Tauri фронтенд — статические файлы.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  build: {
    target: "chrome105",
    outDir: "dist",
    emptyOutDir: true,
  },
});
