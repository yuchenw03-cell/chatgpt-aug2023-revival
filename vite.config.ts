import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  server: {
    middlewareMode: true,
    allowedHosts: ["localhost", "127.0.0.1"],
    watch: {
      ignored: [
        "**/archives/**",
        "**/references/**",
        "**/output/**",
        "**/data/**",
        "**/.baseline/**",
      ],
    },
  },
  build: { outDir: "dist", sourcemap: false },
});
