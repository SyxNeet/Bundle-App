import { defineConfig } from "vite";
import preact from "@preact/preset-vite";
import { getOutputDir } from "../vite-utils";

export default defineConfig(({ mode }) => ({
  plugins: [preact()],
  build: {
    outDir: getOutputDir(mode, __dirname),
    emptyOutDir: false,
    rollupOptions: {
      input: { "bundle-block": "./src/main.tsx" },
      output: {
        entryFileNames: "bundle-block.js",
        assetFileNames: "bundle-block.css",
      },
    },
  },
}));
