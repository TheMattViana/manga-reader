import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Manga content (images + OCR manifests) is served from ./content at /content.
// This directory is gitignored: it holds the user's own/local copies. The
// repo ships only the small original sample under content/samples.
export default defineConfig({
  plugins: [react()],
  publicDir: "content",
  server: {
    port: 5173,
    host: true,
  },
});
