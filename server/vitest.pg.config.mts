import { resolve } from "node:path"
import swc from "unplugin-swc"
import { defineConfig } from "vitest/config"

// Real-Postgres lock tests (Testcontainers, needs Docker). `npm test` never runs these.
const TEST_TIMEOUT_MS = 60_000
const HOOK_TIMEOUT_MS = 180_000

// `@/*` points at the synced copy of the client's shared rules layer (research R1). Vitest runs
// from the server directory (package scripts run there).
const SHARED_DIR = resolve(process.cwd(), "src/shared")

export default defineConfig({
  resolve: { alias: { "@": SHARED_DIR } },
  test: {
    include: ["test-pg/**/*.spec.ts"],
    environment: "node",
    testTimeout: TEST_TIMEOUT_MS,
    hookTimeout: HOOK_TIMEOUT_MS,
  },
  plugins: [swc.vite({ module: { type: "es6" } })],
})
