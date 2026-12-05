import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // host + allowedHosts: needed so Coder's forwarded port URLs can reach the dev server
  server: { port: 5173, strictPort: true, host: true, allowedHosts: true, fs: { allow: [".."] } },
});
