import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// GitHub Pages serves the site from https://<user>.github.io/toronto-site-finder/
export default defineConfig({
  base: "/toronto-site-finder/",
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  build: {
    target: "es2020",
    sourcemap: true,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      // match package files only, so Rollup's shared CommonJS helper is not put in the maplibre chunk
      // (that would make the entry import MapLibre and defeat the lazy-loaded map)
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/maplibre-gl/")) return "maplibre";
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return "react";
        },
      },
    },
  },
});
