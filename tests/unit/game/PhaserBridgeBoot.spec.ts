import { describe, expect, it, vi } from "vitest"
import type * as PhaserModule from "phaser"

// Feature 020 T018 (spec Clarifications 2026-11-02; Principle III): Phaser 4.0.0's SpriteGPULayer reads
// the global `Phaser`, which the ESM build does not define. The engine provides it once at boot. This
// file has its own `phaser` mock override (a recording `Game`), so it stays apart from the other
// bridge tests.

const recorded = vi.hoisted(() => ({ globalSeenAtGameCreation: undefined as boolean | undefined }))

vi.mock("phaser", async (importOriginal) => {
  const original = await importOriginal<typeof PhaserModule>()
  class RecordingGame extends original.Game {
    constructor(_config: unknown) {
      super()
      recorded.globalSeenAtGameCreation = (globalThis as { Phaser?: unknown }).Phaser !== undefined
    }
  }
  return { ...original, Game: RecordingGame }
})

describe("PhaserBridge.bootEngine", () => {
  it("defines the global Phaser before the game is created", async () => {
    // tests/setup.ts already loaded the bridge with the plain mock; load a fresh one with this file's.
    vi.resetModules()
    const { phaserBridge } = await import("@/game/PhaserBridge")
    const phaserGlobal = globalThis as { Phaser?: unknown }
    const hadGlobal = "Phaser" in phaserGlobal
    const previous = phaserGlobal.Phaser
    delete phaserGlobal.Phaser
    const bridgeWithGame = phaserBridge as unknown as { game: unknown }
    try {
      phaserBridge.bootEngine("phaser-container")

      expect(recorded.globalSeenAtGameCreation).toBe(true)
      expect(phaserGlobal.Phaser).toBeDefined()
    } finally {
      bridgeWithGame.game = null
      if (hadGlobal) phaserGlobal.Phaser = previous
      else delete phaserGlobal.Phaser
    }
  })
})
