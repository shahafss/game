import { resolve } from "node:path"
import swc from "unplugin-swc"
import { defineConfig } from "vitest/config"

// `@/*` points at the synced copy of the client's shared rules layer (research R1). Vitest runs
// from the server directory (package scripts run there).
const SHARED_DIR = resolve(process.cwd(), "src/shared")

export default defineConfig({
  resolve: { alias: { "@": SHARED_DIR } },
  test: {
    include: ["test/**/*.spec.ts"],
    environment: "node",
    globalSetup: ["test/globalSetup.ts"],
  },
  plugins: [swc.vite({ module: { type: "es6" } })],
})
