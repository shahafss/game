import { describe, it, expect, beforeAll } from "vitest"
import { ESLint } from "eslint"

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
  { filePath: "src/components/meta/Foo.tsx", importSource: "@/game/systems/LootSystem" },
  { filePath: "src/composables/useFoo.ts", importSource: "@/game/scenes/RunScene" },
  { filePath: "src/composables/useFoo.ts", importSource: "@/game/systems/LootSystem" },
  { filePath: "src/composables/useFoo.ts", importSource: "../game/scenes/RunScene" },
  { filePath: "src/App.tsx", importSource: "@/game/systems/LootSystem" },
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
  { filePath: "src/data/foo.ts", importSource: "@/api/client" },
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
  { filePath: "src/data/foo.ts", importSource: "nanoid" },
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

  it("names the principle in the error message", async () => {
    const messages = await guardMessages("src/game/systems/Foo.ts", "@/composables/useGameState")
    expect(messages.some((message) => message.includes("Constitution I"))).toBe(true)
  }, 30_000)
})
