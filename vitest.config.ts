import { defineConfig } from "vitest/config"
import vue from "@vitejs/plugin-vue"
import vueJsx from "@vitejs/plugin-vue-jsx"
import { fileURLToPath, URL } from "node:url"

export default defineConfig({
  plugins: [vue(), vueJsx()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // Prevent Phaser's module-level canvas detection from running in happy-dom.
      // Unit tests use phaserStub.ts instead of real Phaser objects.
      phaser: fileURLToPath(new URL("./tests/__mocks__/phaser.ts", import.meta.url)),
      tests: fileURLToPath(new URL("./tests", import.meta.url)),
    },
  },
  test: {
    environment: "happy-dom",
    globals: true,
    setupFiles: ["tests/setup.ts"],
    include: ["tests/unit/**/*.spec.ts"],
    coverage: {
      provider: "v8",
      include: [
        "src/api/**",
        "src/composables/**",
        "src/game/systems/**",
        "src/game/util/**",
        "src/types/**",
      ],
      // RunScene and entity files are covered by Cypress E2E
      exclude: [
        "src/game/scenes/**",
        "src/game/entities/**",
        "src/game/pools/**",
        "src/game/input/**",
        "src/game/PhaserBridge.ts",
        "src/components/**",
      ],
      thresholds: {
        lines: 70,
        functions: 70,
      },
    },
  },
})
