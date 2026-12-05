import { describe, it, expect, vi } from "vitest"
import type * as Phaser from "phaser"
import { GearDropSystem } from "@/game/systems/GearDropSystem"
import { createSceneStub } from "../../helpers/phaserStub"
import { buildRunRandomWiring, IDLE_SEED } from "@/game/util/buildRunRandomWiring"
import { buildRunRandom } from "@/game/util/buildRunRandom"
import { materialDropScales } from "@/data/materialDrops.rules"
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
  rngState: buildRunRandom(SEED, null).snapshot(),
  nextGearDropIndex: 0,
  nextMiniChestIndex: 0,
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
    expect(wiring.miniChestIndex).toBeUndefined()
    expect(drawFrom(wiring.runRandom.streams.combat, DRAW_COUNT)).toEqual(
      drawFrom(buildRunRandom(SEED, null).streams.combat, DRAW_COUNT)
    )
  })

  it("hands a resumed run its drop counters, chest counters and restored streams", () => {
    const advanced = buildRunRandom(SEED, null)
    drawFrom(advanced.streams.spawn, 9)
    const snapshot = makeSnapshot({
      rngState: advanced.snapshot(),
      nextGearDropIndex: 7,
      nextMiniChestIndex: 3,
      nextChestIndex: 4,
    })

    const wiring = buildRunRandomWiring({ seed: SEED, resumeSnapshot: snapshot, autoStart: true })

    expect(wiring.canStart).toBe(true)
    expect(wiring.runSeed).toBe(SEED)
    // Feature 011: the stone counters join the drop indices (missing in this snapshot = 0).
    expect(wiring.dropIndices).toEqual({
      nextGearDropIndex: 7,
      nextStoneDropIndex: 0,
      nextPurityDropIndex: 0,
      nextScrollDropIndex: 0,
    })
    expect(wiring.chestIndex).toBe(4)
    expect(wiring.miniChestIndex).toBe(3)
    expect(drawFrom(wiring.runRandom.streams.spawn, DRAW_COUNT)).toEqual(
      drawFrom(advanced.streams.spawn, DRAW_COUNT)
    )
  })

  it("resumes a pre-011 snapshot: the new streams start fresh from the seed", () => {
    const {
      stoneDrops: _stones,
      effects: _effects,
      ...oldStreams
    } = buildRunRandom(SEED, null).snapshot()
    const snapshot = makeSnapshot({ rngState: oldStreams })

    const wiring = buildRunRandomWiring({ seed: SEED, resumeSnapshot: snapshot, autoStart: true })

    expect(drawFrom(wiring.runRandom.streams.effects, DRAW_COUNT)).toEqual(
      drawFrom(buildRunRandom(SEED, null).streams.effects, DRAW_COUNT)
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

// Feature 012 T013 (research R17): the run's drop scales are built once from the stage, the
// difficulty and the server's material factor.
describe("buildRunRandomWiring material drop scales", () => {
  it("builds the scales from the stage, difficulty and factor", () => {
    const wiring = buildRunRandomWiring({
      seed: SEED,
      resumeSnapshot: null,
      autoStart: true,
      stageId: toStageId("stage_3"),
      difficulty: "hard",
      materialFactor: 0.75,
    })

    expect(wiring.materialFactor).toBe(0.75)
    expect(wiring.materialDropScales).toEqual(materialDropScales(3, "hard", 0.75))
  })

  // Feature 015 T018 (replaces the stage 21 "20-wave table" case, FR-049): the scales depend on
  // the stage, the difficulty and the factor only; a later stage has its own, and hard differs.
  it("builds the scales of stage 21 from the stage and difficulty alone (no wave table)", () => {
    const wiring = buildRunRandomWiring({
      seed: SEED,
      resumeSnapshot: null,
      autoStart: true,
      stageId: toStageId("stage_21"),
      difficulty: "normal",
    })

    expect(wiring.materialDropScales).toEqual(materialDropScales(21, "normal", 1))
    expect(wiring.materialDropScales).not.toEqual(materialDropScales(1, "normal", 1))
  })

  it("defaults the factor to 1 when the run arrived without one", () => {
    const wiring = buildRunRandomWiring({
      seed: SEED,
      resumeSnapshot: null,
      autoStart: true,
      stageId: toStageId("stage_1"),
      difficulty: "normal",
    })

    expect(wiring.materialFactor).toBe(1)
    expect(wiring.materialDropScales).toEqual(materialDropScales(1, "normal", 1))
  })

  it("gives the idle wiring factor 1 and the stage 1 normal scales", () => {
    const wiring = buildRunRandomWiring({ seed: null, resumeSnapshot: null, autoStart: false })

    expect(wiring.materialFactor).toBe(1)
    expect(wiring.materialDropScales).toEqual(materialDropScales(1, "normal", 1))
  })
})

// Feature 011 T017 (research R13): a resumed run continues the stone counters. Otherwise it would
// reuse index 0, the server would answer the stored grant, and the new stone would be lost.
describe("buildRunRandomWiring stone counters", () => {
  const ALWAYS_HIT = (): number => 0

  it("hands a resumed run its stone and Purity counters", () => {
    const snapshot = makeSnapshot({ nextStoneDropIndex: 3, nextPurityDropIndex: 1 })

    const wiring = buildRunRandomWiring({ seed: SEED, resumeSnapshot: snapshot, autoStart: true })

    expect(wiring.dropIndices).toEqual({
      nextGearDropIndex: 0,
      nextStoneDropIndex: 3,
      nextPurityDropIndex: 1,
      nextScrollDropIndex: 0,
    })
  })

  it("makes the next stone drop use index 3 and the next Purity drop index 1", () => {
    const snapshot = makeSnapshot({ nextStoneDropIndex: 3, nextPurityDropIndex: 1 })
    const wiring = buildRunRandomWiring({ seed: SEED, resumeSnapshot: snapshot, autoStart: true })
    const system = new GearDropSystem(
      createSceneStub({ holdTweens: true }) as unknown as Phaser.Scene,
      {
        player: { container: { x: 0, y: 0 }, pickupRadius: 80 },
        worldMin: -2000,
        worldMax: 2000,
        view: { worldView: { x: -3000, y: -3000, width: 6000, height: 6000 } },
        onLootCollected: vi.fn(),
        runSeed: wiring.runSeed,
        dropChance: () => 0.9,
        stoneDrops: ALWAYS_HIT,
        scrollDrops: () => 0.99,
        materialDropScales: wiring.materialDropScales,
        stageNumber: 1,
        difficulty: "normal",
        initialDropIndices: wiring.dropIndices,
      }
    )
    vi.spyOn(Math, "random").mockReturnValue(0.5)

    system.tryDropFromEnemy(500, 500, "grunt", 2)

    const found: Array<[string, number]> = []
    system.forEachAliveStoneDrop((_material, _x, _y, dropKind, dropIndex) =>
      found.push([dropKind, dropIndex])
    )
    expect(found).toEqual([
      ["stone", 3],
      ["purity", 1],
    ])
  })

  it("starts both counters at 0 for a snapshot saved before 011", () => {
    const wiring = buildRunRandomWiring({
      seed: SEED,
      resumeSnapshot: makeSnapshot(),
      autoStart: true,
    })

    expect(wiring.dropIndices).toMatchObject({ nextStoneDropIndex: 0, nextPurityDropIndex: 0 })
  })
})

// Feature 012 T016: a resumed run continues the scroll counter, and rebuilds the same scales from
// the record's material factor.
describe("buildRunRandomWiring scroll counter and scales", () => {
  it("hands a resumed run its scroll counter, 0 when the snapshot has none", () => {
    const resumed = buildRunRandomWiring({
      seed: SEED,
      resumeSnapshot: makeSnapshot({ nextScrollDropIndex: 6 }),
      autoStart: true,
    })
    const old = buildRunRandomWiring({
      seed: SEED,
      resumeSnapshot: makeSnapshot(),
      autoStart: true,
    })

    expect(resumed.dropIndices).toMatchObject({ nextScrollDropIndex: 6 })
    expect(old.dropIndices).toMatchObject({ nextScrollDropIndex: 0 })
  })

  it("rebuilds the same scales on a resume from the record's material factor", () => {
    const fresh = buildRunRandomWiring({
      seed: SEED,
      resumeSnapshot: null,
      autoStart: true,
      materialFactor: 0.5625,
    })
    const resumed = buildRunRandomWiring({
      seed: SEED,
      resumeSnapshot: makeSnapshot(),
      autoStart: true,
      materialFactor: 0.5625,
    })
    const full = buildRunRandomWiring({ seed: SEED, resumeSnapshot: null, autoStart: true })

    expect(resumed.materialDropScales).toEqual(fresh.materialDropScales)
    expect(resumed.materialDropScales.scroll).toBeCloseTo(
      full.materialDropScales.scroll * 0.5625,
      12
    )
  })
})
