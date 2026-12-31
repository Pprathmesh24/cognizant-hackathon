import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
export default defineConfig({ root: import.meta.dirname, plugins: [react()], build: { outDir: "../edge/public", emptyOutDir: true, modulePreload: { polyfill: false }, assetsInlineLimit: 0, rollupOptions: { external: [/^\/runtime\//, "/call.js"] } } });
