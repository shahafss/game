import { describe, it, expect, beforeAll } from "vitest"
import { ESLint } from "eslint"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

// Tests the import boundary guard in eslint.config.js (Constitution Principle I, feature 004).
// Snippets are linted with virtual file paths, so the real source tree is not touched.
// The contract is specs/004-bridge-cleanup/contracts/bridge-and-sync.md (Boundary guard).

// Vitest runs from the repository root (import.meta.url is not a file URL under happy-dom).
const eslint = new ESLint({ cwd: process.cwd() })

const GUARD_RULE_ID = "no-restricted-imports"

async function guardMessages(filePath: string, importSource: string): Promise<string[]> {
  const code = `import * as imported from "${importSource}"\nexport const value = imported\n`
  const [result] = await eslint.lintText(code, { filePath })
  return result.messages
    .filter((message) => message.ruleId === GUARD_RULE_ID)
    .map((message) => message.message)
}

const SHARED_FOLDERS = ["src/data", "src/types"]
const IMPORT_SOURCE_PATTERN = /(?:from\s+|import\s+|import\(\s*)["']([^"']+)["']/g

function sourceFilesIn(folder: string): string[] {
  return readdirSync(join(process.cwd(), folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => join(entry.parentPath, entry.name))
}

function importSourcesOf(filePath: string): string[] {
  return [...readFileSync(filePath, "utf8").matchAll(IMPORT_SOURCE_PATTERN)].map(
    (match) => match[1]
  )
}

// Shared modules may import siblings and each other, nothing else (no npm packages).
function isSharedImportAllowed(importSource: string): boolean {
  return (
    importSource.startsWith("./") ||
    importSource.startsWith("@/types/") ||
    importSource.startsWith("@/data/")
  )
}

interface GuardCase {
  filePath: string
  importSource: string
}

const FORBIDDEN_CASES: GuardCase[] = [
  // Phaser side must not reach Vue code
  { filePath: "src/game/systems/Foo.ts", importSource: "@/composables/useGameState" },
  { filePath: "src/game/systems/Foo.ts", importSource: "@/components/meta/HomeView" },
  { filePath: "src/game/systems/Foo.ts", importSource: "vue" },
  { filePath: "src/game/systems/Foo.ts", importSource: "../../composables/useGameState" },
  { filePath: "src/game/systems/Foo.ts", importSource: "../../App" },
  { filePath: "src/game/systems/Foo.ts", importSource: "../../composables" },
  { filePath: "src/game/systems/Foo.ts", importSource: "@/composables" },
  { filePath: "src/game/systems/Foo.ts", importSource: "@/components" },
  { filePath: "src/game/systems/Foo.ts", importSource: "@vue/reactivity" },
  { filePath: "src/game/systems/Foo.ts", importSource: "@vue/runtime-core" },
  { filePath: "src/game/systems/Foo.ts", importSource: "@/App" },
  // Vue side must not reach Phaser code
  { filePath: "src/components/meta/Foo.tsx", importSource: "@/game/scenes/RunScene" },
  { filePath: "src/components/meta/Foo.tsx", importSource: "@/game/systems/GearDropSystem" },
  { filePath: "src/composables/useFoo.ts", importSource: "@/game/scenes/RunScene" },
  { filePath: "src/composables/useFoo.ts", importSource: "@/game/systems/GearDropSystem" },
  { filePath: "src/composables/useFoo.ts", importSource: "../game/scenes/RunScene" },
  { filePath: "src/App.tsx", importSource: "@/game/systems/GearDropSystem" },
  { filePath: "src/App.tsx", importSource: "./game/scenes/RunScene" },
  { filePath: "src/components/icons/items/Foo.tsx", importSource: "@/game/scenes/RunScene" },
  { filePath: "src/components/meta/Foo.tsx", importSource: "../../game/scenes/RunScene" },
  {
    filePath: "src/components/icons/items/Foo.tsx",
    importSource: "../../../game/scenes/RunScene",
  },
  // Shared modules stay free of Vue, Phaser and both sides
  { filePath: "src/data/foo.ts", importSource: "../game/PhaserBridge" },
  { filePath: "src/data/foo.ts", importSource: "../composables/useGameState" },
  { filePath: "src/data/foo.ts", importSource: "../components" },
  { filePath: "src/data/foo.ts", importSource: "@/App" },
  ...["src/data/foo.ts", "src/types/foo.ts"].flatMap((filePath) =>
    [
      "vue",
      "phaser",
      "@/composables/useGameState",
      "@/components/meta/HomeView",
      "@/game/PhaserBridge",
      "@/composables",
      "@/components",
      "@/game",
      "@vue/reactivity",
      "../App",
      // No npm dependencies and no API layer: the server compiles these folders too (007 R1)
      "nanoid",
      "@/api",
      "@/api/client",
    ].map((importSource) => ({ filePath, importSource }))
  ),
  // The API layer is pure: no Vue, Phaser, composables, components, game or App (feature 006)
  ...[
    "vue",
    "@vue/reactivity",
    "phaser",
    "@/composables/useGameState",
    "@/components/meta/HomeView",
    "@/game/PhaserBridge",
    "../composables/useGameState",
    "../components/meta/HomeView",
    "../game/PhaserBridge",
  ].map((importSource) => ({ filePath: "src/api/foo.ts", importSource })),
  // Components and shared modules go through useAuth, never the API layer directly
  { filePath: "src/components/meta/Foo.tsx", importSource: "@/api/client" },
  { filePath: "src/components/meta/Foo.tsx", importSource: "../../api/client" },
  { filePath: "src/data/foo.ts", importSource: "../api/client" },
  { filePath: "src/api/foo.ts", importSource: "@/App" },
  { filePath: "src/api/foo.ts", importSource: "../App" },
  { filePath: "src/components/icons/items/Foo.tsx", importSource: "../../../api/client" },
]

const ALLOWED_CASES: GuardCase[] = [
  { filePath: "src/game/systems/Foo.ts", importSource: "@/data/itemFactory" },
  { filePath: "src/game/systems/Foo.ts", importSource: "@/types/events" },
  { filePath: "src/game/systems/Foo.ts", importSource: "@/game/PhaserBridge" },
  { filePath: "src/game/systems/Foo.ts", importSource: "../pools/ObjectPool" },
  { filePath: "src/composables/useFoo.ts", importSource: "../game/PhaserBridge" },
  { filePath: "src/data/foo.ts", importSource: "@/types/item" },
  { filePath: "src/data/foo.ts", importSource: "./items.catalog" },
  { filePath: "src/types/foo.ts", importSource: "./item" },
  { filePath: "src/components/meta/Foo.tsx", importSource: "@/game/PhaserBridge" },
  { filePath: "src/components/meta/Foo.tsx", importSource: "@/data/heroes.config" },
  { filePath: "src/components/meta/Foo.tsx", importSource: "../../game/PhaserBridge" },
  // src/components/game/ is Vue code and must stay importable
  { filePath: "src/App.tsx", importSource: "@/components/game/Battlefield" },
  { filePath: "src/components/game/Battlefield.tsx", importSource: "@/components/game/HudLayer" },
  { filePath: "src/components/game/Battlefield.tsx", importSource: "./HudLayer" },
  { filePath: "src/components/meta/Foo.tsx", importSource: "../game/HudLayer" },
  { filePath: "src/components/icons/items/Foo.tsx", importSource: "../../game/HudLayer" },
  // Feature 006: the API layer and its users
  { filePath: "src/api/foo.ts", importSource: "@/types/api" },
  { filePath: "src/api/foo.ts", importSource: "axios" },
  { filePath: "src/composables/useFoo.ts", importSource: "@/api/auth" },
  { filePath: "src/components/meta/Foo.tsx", importSource: "@/data/authValidation" },
]

describe("import boundary guard (Constitution I)", () => {
  beforeAll(async () => {
    // Warm up the ESLint config load once so the per-case timeouts only cover linting.
    await guardMessages("src/game/systems/Foo.ts", "@/data/itemFactory")
  }, 30_000)

  it.each(FORBIDDEN_CASES)(
    "errors: $filePath importing $importSource",
    async ({ filePath, importSource }) => {
      const messages = await guardMessages(filePath, importSource)
      expect(messages.length).toBeGreaterThan(0)
    },
    30_000
  )

  it.each(ALLOWED_CASES)(
    "allows: $filePath importing $importSource",
    async ({ filePath, importSource }) => {
      const messages = await guardMessages(filePath, importSource)
      expect(messages).toEqual([])
    },
    30_000
  )

  // The real shared folders must only import relative files, @/types and @/data (no npm
  // dependencies, no client code). This reads the source directly, so it holds whether or not the
  // ESLint rules above exist. It fails while src/data/itemFactory.ts imports nanoid (feature 007 R1).
  it.each(SHARED_FOLDERS)("has no forbidden import in the real files of %s", (folder) => {
    const violations = sourceFilesIn(folder).flatMap((filePath) =>
      importSourcesOf(filePath)
        .filter((importSource) => !isSharedImportAllowed(importSource))
        .map((importSource) => `${filePath} imports ${importSource}`)
    )
    expect(violations).toEqual([])
  })

  // Browser globals are blocked in the shared folders: @types/node declares localStorage,
  // sessionStorage and navigator, so the server's DOM-free typecheck alone does not catch them
  // (feature 007 T062, Constitution I).
  describe("browser globals in shared folders", () => {
    const BROWSER_GLOBALS = [
      "window",
      "document",
      "localStorage",
      "sessionStorage",
      "navigator",
      "location",
      "self",
    ]
    const GLOBALS_RULE_ID = "no-restricted-globals"

    async function globalsMessages(filePath: string, globalName: string): Promise<string[]> {
      const code = `export const value = typeof ${globalName}\n`
      const [result] = await eslint.lintText(code, { filePath })
      return result.messages
        .filter((message) => message.ruleId === GLOBALS_RULE_ID)
        .map((message) => message.message)
    }

    const GLOBAL_CASES = SHARED_FOLDERS.flatMap((folder) =>
      BROWSER_GLOBALS.map((globalName) => ({ filePath: `${folder}/foo.ts`, globalName }))
    )

    it.each(GLOBAL_CASES)(
      "errors: $filePath using $globalName",
      async ({ filePath, globalName }) => {
        const messages = await globalsMessages(filePath, globalName)
        expect(messages.length).toBeGreaterThan(0)
        expect(messages.some((message) => message.includes("Constitution I"))).toBe(true)
      },
      30_000
    )

    it.each(BROWSER_GLOBALS)(
      "allows %s outside the shared folders",
      async (globalName) => {
        expect(await globalsMessages("src/composables/useFoo.ts", globalName)).toEqual([])
      },
      30_000
    )
  })

  it("names the principle in the error message", async () => {
    const messages = await guardMessages("src/game/systems/Foo.ts", "@/composables/useGameState")
    expect(messages.some((message) => message.includes("Constitution I"))).toBe(true)
  }, 30_000)
})
