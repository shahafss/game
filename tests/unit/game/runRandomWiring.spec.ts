import { describe, it, expect } from "vitest"
import { buildRunRandomWiring, IDLE_SEED } from "@/game/util/buildRunRandomWiring"
import { buildRunRandom } from "@/game/util/buildRunRandom"
import { toStageId } from "@/types/ids"
import type { MidRunSnapshot } from "@/types/save"

const SEED = "00112233445566778899aabbccddeeff"
const DRAW_COUNT = 5

const drawFrom = (stream: () => number, count: number): number[] =>
  Array.from({ length: count }, () => stream())

const makeSnapshot = (overrides: Partial<MidRunSnapshot> = {}): MidRunSnapshot => ({
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 1000,
  heroPosition: { x: 0, y: 0 },
  currentHp: 50,
  currentXp: 0,
  currentLevel: 1,
  collectedGold: 0,
  activeUpgrades: [],
  currentWave: 2,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
  rngState: buildRunRandom(SEED, null).snapshot(),
  nextGearDropIndex: 0,
  nextEliteDropIndex: 0,
  nextChestIndex: 0,
  ...overrides,
})

describe("buildRunRandomWiring", () => {
  it("starts a fresh run on its own seed, with every counter at the start", () => {
    const wiring = buildRunRandomWiring({ seed: SEED, resumeSnapshot: null, autoStart: true })

    expect(wiring.canStart).toBe(true)
    expect(wiring.missingSeed).toBe(false)
    expect(wiring.runSeed).toBe(SEED)
    expect(wiring.dropIndices).toBeUndefined()
    expect(wiring.chestIndex).toBeUndefined()
    expect(drawFrom(wiring.runRandom.streams.combat, DRAW_COUNT)).toEqual(
      drawFrom(buildRunRandom(SEED, null).streams.combat, DRAW_COUNT)
    )
  })

  it("hands a resumed run its drop counters, chest counter and restored streams", () => {
    const advanced = buildRunRandom(SEED, null)
    drawFrom(advanced.streams.spawn, 9)
    const snapshot = makeSnapshot({
      rngState: advanced.snapshot(),
      nextGearDropIndex: 7,
      nextEliteDropIndex: 3,
      nextChestIndex: 4,
    })

    const wiring = buildRunRandomWiring({ seed: SEED, resumeSnapshot: snapshot, autoStart: true })

    expect(wiring.canStart).toBe(true)
    expect(wiring.runSeed).toBe(SEED)
    expect(wiring.dropIndices).toEqual({ nextGearDropIndex: 7, nextEliteDropIndex: 3 })
    expect(wiring.chestIndex).toBe(4)
    expect(drawFrom(wiring.runRandom.streams.spawn, DRAW_COUNT)).toEqual(
      drawFrom(advanced.streams.spawn, DRAW_COUNT)
    )
  })

  it("refuses to start a run that arrived without a seed", () => {
    const wiring = buildRunRandomWiring({
      seed: null,
      resumeSnapshot: makeSnapshot({ nextChestIndex: 4 }),
      autoStart: true,
    })

    expect(wiring.canStart).toBe(false)
    expect(wiring.missingSeed).toBe(true)
    expect(wiring.runSeed).toBe(IDLE_SEED)
    expect(wiring.dropIndices).toBeUndefined()
    expect(wiring.chestIndex).toBeUndefined()
  })

  it("sits idle on the all-zero seed on the cold boot, without reporting a missing seed", () => {
    const wiring = buildRunRandomWiring({ seed: null, resumeSnapshot: null, autoStart: false })

    expect(wiring.canStart).toBe(false)
    expect(wiring.missingSeed).toBe(false)
    expect(wiring.runSeed).toBe(IDLE_SEED)
  })
})
