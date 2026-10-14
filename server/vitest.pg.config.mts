import swc from "unplugin-swc"
import { defineConfig } from "vitest/config"

// Real-Postgres lock tests (Testcontainers, needs Docker). `npm test` never runs these.
const TEST_TIMEOUT_MS = 60_000
const HOOK_TIMEOUT_MS = 180_000

export default defineConfig({
  test: {
    include: ["test-pg/**/*.spec.ts"],
    environment: "node",
    testTimeout: TEST_TIMEOUT_MS,
    hookTimeout: HOOK_TIMEOUT_MS,
  },
  plugins: [swc.vite({ module: { type: "es6" } })],
})
