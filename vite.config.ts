import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `vite dev` runs the Worker (rooms + prompt pool) in workerd next to the app.
export default defineConfig({
  plugins: [react(), cloudflare()],
});
