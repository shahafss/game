import { defineConfig } from "vite"
import vue from "@vitejs/plugin-vue"
import vueJsx from "@vitejs/plugin-vue-jsx"
import checker from "vite-plugin-checker"
import { fileURLToPath, URL } from "node:url"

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
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
})
