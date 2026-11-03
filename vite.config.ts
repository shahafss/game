import { defineConfig } from "vite"
import vue from "@vitejs/plugin-vue"
import vueJsx from "@vitejs/plugin-vue-jsx"
import checker from "vite-plugin-checker"
import { fileURLToPath, URL } from "node:url"
import { stageArtInlineLimit } from "./scripts/stage-art/inlineLimit.ts"

export default defineConfig({
  plugins: [
    vue(),
    vueJsx(),
    // Shows TypeScript type errors and ESLint warnings in the browser overlay during dev
    checker({ typescript: true, eslint: { useFlatConfig: true, lintCommand: "eslint src" } }),
  ],
  server: {
    host: true,
  },
  build: {
    // Stage art is only downloaded when its stage starts, feature 020 FR-018; other files keep
    // Vite's default 4 KB rule
    assetsInlineLimit: stageArtInlineLimit,
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
})
