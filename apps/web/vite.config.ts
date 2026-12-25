import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    // Same address for the page and the API, as in production, so the session cookie just works.
    proxy: { "/api": `http://localhost:${process.env.API_PORT ?? 4000}` },
  },
});
