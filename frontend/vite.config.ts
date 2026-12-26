import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * Parse comma-separated hostnames from VITE_ALLOWED_HOSTS.
 * Rejects blank entries and wildcards ("*", "true") so DNS-rebinding protection
 * cannot be disabled accidentally; when unset, Vite keeps its localhost-only default.
 */
function parseAllowedHosts(raw: string | undefined): string[] | undefined {
  if (!raw) return undefined;
  const hosts = raw
    .split(",")
    .map((h) => h.trim())
    .filter((h) => h.length > 0 && h !== "*" && h.toLowerCase() !== "true");
  return hosts.length > 0 ? hosts : undefined;
}

const allowedHosts = parseAllowedHosts(process.env.VITE_ALLOWED_HOSTS);
const apiTarget = process.env.VITE_API_TARGET?.trim() || "http://127.0.0.1:8000";

const proxy = {
  "/api": {
    target: apiTarget,
    changeOrigin: true,
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    exclude: ["maplibre-gl"],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          plotly: ["plotly.js-dist-min"],
          maplibre: ["maplibre-gl"],
        },
      },
    },
  },
  server: {
    port: 5173,
    allowedHosts,
    proxy,
  },
  preview: {
    port: 4173,
    allowedHosts,
    proxy,
  },
});
