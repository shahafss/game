import { describe, it, expect, vi } from "vitest"
import { RunScene } from "@/game/scenes/RunScene"
import { buildRunRandom } from "@/game/util/buildRunRandom"
import { createRunRandom, RUN_STREAM_NAMES } from "@/data/runRandom"
import { toStageId } from "@/types/ids"
import type { MidRunSnapshot } from "@/types/save"
import type { StageId } from "@/types/ids"

// RunScene needs a real Phaser game, so the scene is tested on a bare instance for init() and the
// seeding rule lives in the pure buildRunRandom helper that create() calls.

const SEED = "00112233445566778899aabbccddeeff"
const OTHER_SEED = "ffeeddccbbaa99887766554433221100"
const DRAW_COUNT = 5

const drawFrom = (stream: () => number, count: number): number[] =>
  Array.from({ length: count }, () => stream())

const makeSnapshot = (rngState: MidRunSnapshot["rngState"]): MidRunSnapshot => ({
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 1000,
  heroPosition: { x: 0, y: 0 },
  currentHp: 50,
  currentXp: 0,
  currentLevel: 1,
  collectedGold: 0,
  activeUpgrades: [],
  stageTimeMs: 0,
  phase: { kind: "playing" },
  bossIndex: 0,
  bossesKilled: 0,
  kills: 0,
  firedEventCount: 0,
  spawnedRegular: 0,
  forcedEntryCount: 0,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
  rngState,
  nextGearDropIndex: 0,
  nextMiniChestIndex: 0,
  nextChestIndex: 0,
})

describe("buildRunRandom", () => {
  it("gives a fresh run the streams of createRunRandom(seed)", () => {
    const built = buildRunRandom(SEED, undefined)
    const expected = createRunRandom(SEED)

    for (const name of RUN_STREAM_NAMES) {
      expect(drawFrom(built.streams[name], DRAW_COUNT)).toEqual(
        drawFrom(expected.streams[name], DRAW_COUNT)
      )
    }
  })

  it("gives a different seed different numbers", () => {
    const first = buildRunRandom(SEED, undefined)
    const second = buildRunRandom(OTHER_SEED, undefined)

    expect(drawFrom(first.streams.combat, DRAW_COUNT)).not.toEqual(
      drawFrom(second.streams.combat, DRAW_COUNT)
    )
  })

  it("restores snapshot.rngState on resume, so the streams continue where they stopped", () => {
    const original = createRunRandom(SEED)
    drawFrom(original.streams.spawn, 7)
    drawFrom(original.streams.combat, 3)
    const snapshot = makeSnapshot(original.snapshot())

    const resumed = buildRunRandom(SEED, snapshot)

    for (const name of RUN_STREAM_NAMES) {
      expect(drawFrom(resumed.streams[name], DRAW_COUNT)).toEqual(
        drawFrom(original.streams[name], DRAW_COUNT)
      )
    }
  })
})

interface SeedProbe {
  currentSeed: string | null
  init: (data: {
    stageId: StageId
    difficulty: "normal"
    stageLengthMs: number
    seed: string
  }) => void
}

describe("RunScene seed", () => {
  it("keeps the seed from the scene data for create()", () => {
    const scene = Object.create(RunScene.prototype) as unknown as SeedProbe
    vi.spyOn(console, "log").mockImplementation(() => undefined)

    scene.init({
      stageId: toStageId("stage_1"),
      difficulty: "normal",
      stageLengthMs: 900_000,
      seed: SEED,
    })

    expect(scene.currentSeed).toBe(SEED)
  })
})
