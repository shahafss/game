import { vi, beforeEach, afterEach } from "vitest"
// Phaser is aliased to tests/__mocks__/phaser.ts in vitest.config.ts so no
// canvas detection runs in the happy-dom environment.
import { phaserBridge } from "@/game/PhaserBridge"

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

// ─── Per-test reset ───────────────────────────────────────────────────────────
beforeEach(() => {
  capacitorStore.clear()
  nanoidCounter = 0
  // Clear all bridge handlers so tests don't bleed into each other.
  phaserBridge.clear()
  // Reset localStorage so each test starts from a blank slate.
  if (typeof window !== "undefined") {
    window.localStorage.clear()
  }
})

afterEach(() => {
  vi.clearAllMocks()
})
