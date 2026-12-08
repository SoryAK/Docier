import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(root, "..");

export default defineConfig({
  plugins: [react()],
  root,
  resolve: {
    alias: {
      "@core": resolve(repoRoot, "core"),
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  server: {
    // Only this machine by default: there is no login, and /api below hands out
    // the whole career. WEB_HOST=0.0.0.0 opens it to the network, for a phone.
    host: process.env.WEB_HOST || "127.0.0.1",
    port: 5173,
    fs: { allow: [repoRoot] },
    proxy: {
      "/api": process.env.API_ORIGIN ?? "http://127.0.0.1:3000",
    },
  },
});
