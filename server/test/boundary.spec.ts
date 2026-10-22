import { beforeAll, describe, expect, it } from "vitest"
import { ESLint } from "eslint"

// Tests the import boundary in server/eslint.config.mjs (Constitution I 2.1.0, research R1):
// value and type imports are allowed from @/types/* and @/data/*; every other @/ import and any
// relative path into the client tree is refused.
// Snippets are linted with virtual file paths, so the real source tree is not touched.
// Vitest runs from the server directory (package scripts run there).
const SERVER_DIR = process.cwd()
const GUARD_RULE_ID = "@typescript-eslint/no-restricted-imports"
const VIRTUAL_FILE = "src/auth/foo.ts"

const eslint = new ESLint({ cwd: SERVER_DIR })

async function guardMessages(code: string, filePath = VIRTUAL_FILE): Promise<string[]> {
  const [result] = await eslint.lintText(`${code}\n`, { filePath })
  return result.messages
    .filter((message) => message.ruleId === GUARD_RULE_ID)
    .map((message) => message.message)
}

const FORBIDDEN_SNIPPETS: string[] = [
  'import type { X } from "@/composables/useGameState"',
  'import { x } from "@/composables/useGameState"',
  'import type { X } from "@/game/PhaserBridge"',
  'import { x } from "@/game/PhaserBridge"',
  'import type { X } from "@/styles/tokens"',
  'import { x } from "@/api/client"',
  'import { x } from "@/components/meta/HomeView"',
  'import { x } from "@/App"',
  'import { x } from "../../src/data/heroes.config"',
  'import type { X } from "../../src/data/heroes.config"',
  'import type { X } from "../../src/types/save"',
  'import { x } from "../../src/types/save"',
  'import "vue"',
  'import "phaser"',
]

const ALLOWED_SNIPPETS: string[] = [
  'import type { MidRunSnapshot } from "@/types/save"',
  'import type { AccountDto } from "@/types/api"',
  'import { DEFAULT_STAGE_ID } from "@/types/save"',
  'import { toItemId } from "@/types/ids"',
  'import { heroLevelFromXp } from "@/data/heroes.config"',
  'import type { HeroConfig } from "@/data/heroes.config"',
]

describe("server import boundary", () => {
  beforeAll(async () => {
    const config = await eslint.calculateConfigForFile(VIRTUAL_FILE)
    expect(config).toBeDefined()
  })

  it.each(FORBIDDEN_SNIPPETS)("refuses %s", async (snippet) => {
    const messages = await guardMessages(snippet)
    expect(messages.length).toBeGreaterThan(0)
  })

  it.each(ALLOWED_SNIPPETS)("allows %s", async (snippet) => {
    const messages = await guardMessages(snippet)
    expect(messages).toEqual([])
  })

  // The relative-path rule is anchored to the folder depth of the linted file.
  it("refuses a relative path into the client tree from test/*.ts", async () => {
    const messages = await guardMessages(
      'import type { X } from "../../src/types/save"',
      "test/x.spec.ts"
    )
    expect(messages.length).toBeGreaterThan(0)
  })

  it("allows the server's own src from test/*.ts", async () => {
    const messages = await guardMessages(
      'import { AppModule } from "../src/app.module"',
      "test/x.spec.ts"
    )
    expect(messages).toEqual([])
  })

  it("refuses a relative path into the client tree from test/helpers/*.ts", async () => {
    const messages = await guardMessages(
      'import type { X } from "../../../src/types/save"',
      "test/helpers/x.ts"
    )
    expect(messages.length).toBeGreaterThan(0)
  })

  it("allows the server's own src from test/helpers/*.ts", async () => {
    const messages = await guardMessages(
      'import { AppModule } from "../../src/app.module"',
      "test/helpers/x.ts"
    )
    expect(messages).toEqual([])
  })

  it("refuses a relative path into the client tree from test-pg/*.ts", async () => {
    const messages = await guardMessages(
      'import type { X } from "../../src/types/save"',
      "test-pg/x.spec.ts"
    )
    expect(messages.length).toBeGreaterThan(0)
  })

  it("allows the server's own src from test-pg/*.ts", async () => {
    const messages = await guardMessages(
      'import { AppModule } from "../src/app.module"',
      "test-pg/x.spec.ts"
    )
    expect(messages).toEqual([])
  })

  it("refuses a relative path into the client tree from test-pg/helpers/*.ts", async () => {
    const messages = await guardMessages(
      'import type { X } from "../../../src/types/save"',
      "test-pg/helpers/x.ts"
    )
    expect(messages.length).toBeGreaterThan(0)
  })

  it("allows the server's own src from test-pg/helpers/*.ts", async () => {
    const messages = await guardMessages(
      'import { AppModule } from "../../src/app.module"',
      "test-pg/helpers/x.ts"
    )
    expect(messages).toEqual([])
  })
})
