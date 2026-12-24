import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // The scoreboard: `npm run scores` starts one here.
  server: { proxy: { "/api": "http://127.0.0.1:18790" } },
  test: {
    globals: true,
    environment: "node",
  },
});
