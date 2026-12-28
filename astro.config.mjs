import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import node from "@astrojs/node";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  integrations: [react()],
  output: "server",
  adapter: node({ mode: "standalone" }),
  server: {
    host: process.env.HOST === "::1" ? "::1" : "127.0.0.1",
    port: 4321,
  },
  trailingSlash: "ignore",
  devToolbar: { enabled: false },
  vite: {
    server: { strictPort: true },
    preview: { strictPort: true },
    plugins: [tailwindcss()],
  },
});
