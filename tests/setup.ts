import { vi, beforeEach, afterEach } from "vitest"
// Phaser is aliased to tests/__mocks__/phaser.ts in vitest.config.ts so no
// canvas detection runs in the happy-dom environment.
import { phaserBridge } from "@/game/PhaserBridge"
import { LOADING_HERO_ART, setHeroArtState } from "./helpers/heroArtStub"

// ─── Capacitor Preferences mock ──────────────────────────────────────────────
// Replace the native Capacitor module with an in-memory map so persistence
// tests run without a native runtime and without hitting localStorage.
const capacitorStore = new Map<string, string>()

vi.mock("@capacitor/preferences", () => ({
  Preferences: {
    get: vi.fn(async ({ key }: { key: string }) => ({
      value: capacitorStore.get(key) ?? null,
    })),
    set: vi.fn(async ({ key, value }: { key: string; value: string }) => {
      capacitorStore.set(key, value)
    }),
    remove: vi.fn(async ({ key }: { key: string }) => {
      capacitorStore.delete(key)
    }),
  },
}))

// ─── nanoid mock ─────────────────────────────────────────────────────────────
// Replace nanoid with a deterministic counter so snapshot tests aren't flaky.
let nanoidCounter = 0
vi.mock("nanoid", () => ({
  nanoid: () => `test-id-${++nanoidCounter}`,
}))

// ─── Hero art stub ───────────────────────────────────────────────────────────
// Feature 017 T022: the lobby art loader never fetches or decodes an image in happy-dom. The stub
// stays at "loading"; specs that need art call setHeroArtState (tests/helpers/heroArtStub.ts).
vi.mock("@/composables/useHeroArt", async () => {
  const { ref, shallowRef } = await import("vue")
  const state = {
    status: ref("loading"),
    lobbyAtlas: shallowRef(null),
    rigs: shallowRef(null),
    parts: shallowRef(null),
    weaponImages: shallowRef(null),
  }
  return { useHeroArt: () => state, resetHeroArtForTests: () => {} }
})

// ─── Per-test reset ───────────────────────────────────────────────────────────
beforeEach(() => {
  capacitorStore.clear()
  nanoidCounter = 0
  // Clear all bridge handlers so tests don't bleed into each other.
  phaserBridge.clear()
  setHeroArtState(LOADING_HERO_ART)
  // Reset localStorage so each test starts from a blank slate.
  if (typeof window !== "undefined") {
    window.localStorage.clear()
  }
})

afterEach(() => {
  vi.clearAllMocks()
})
