import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// GitHub Pages serves the site from https://<user>.github.io/toronto-site-finder/
export default defineConfig({
  base: "/toronto-site-finder/",
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  build: {
    target: "es2020",
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: { manualChunks: { maplibre: ["maplibre-gl"], react: ["react", "react-dom"] } },
    },
  },
});
