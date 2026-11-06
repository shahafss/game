import { afterEach, describe, expect, it, vi } from "vitest"
import type { GearDropSystem } from "@/game/systems/GearDropSystem"
import { LOOT_COLLECT_RADIUS } from "@/data/loot.config"
import type { Rng } from "@/data/rng"
import { materialDropChance } from "@/data/materialDrops.rules"
import {
  FRAME_MS,
  MAX_FRAMES,
  scalesAt,
  createSystem,
  readDrops,
  readDropIdentities,
  runFrames,
} from "./helpers/gearDropSystemHarness"

afterEach(() => {
  vi.restoreAllMocks()
})

// Feature 011 T017 (research R6, R13): stones from enemies. Every non-boss kill draws twice from the
// run's stoneDrops stream (the stone, then the Purity Stone), whatever the outcome, and never from
// the gear drop-chance stream. Feature 012 T016: the chances come from the run's scales (stage-based
// model); the seeded expectations changed with the reason "feature 012: stage-based model".
describe("GearDropSystem stone drops (feature 011)", () => {
  const SCATTER_NONE = 0.5
  const DROP_TIME_MS = 60_000
  const HIT = 0
  const MISS = 0.99

  interface CountingStream extends Rng {
    draws: number[]
  }

  const scripted = (values: number[]): CountingStream => {
    const draws: number[] = []
    const stream = (() => {
      const value = values[draws.length]
      if (value === undefined) throw new Error("scripted stream exhausted")
      draws.push(value)
      return value
    }) as CountingStream
    stream.draws = draws
    return stream
  }

  const readStoneDrops = (system: GearDropSystem) => {
    const found: Array<{
      material: string
      x: number
      y: number
      dropKind: string
      dropIndex: number
      stageTimeMs: number
    }> = []
    system.forEachAliveStoneDrop((material, x, y, dropKind, dropIndex, stageTimeMs) =>
      found.push({ material, x, y, dropKind, dropIndex, stageTimeMs })
    )
    return found
  }

  // feature 016: the caster is replaced by the Shaman (the kills below name "shaman" where they named "caster")
  it("draws exactly twice from stoneDrops per kill, whatever the outcome, and once from dropChance", () => {
    const stoneDrops = scripted([MISS, MISS, HIT, MISS, MISS, HIT, HIT, HIT])
    const dropChance = scripted([0.9, 0.9, 0.9, 0.9])
    const { system } = createSystem({
      stoneDrops,
      dropChance,
      scrollDrops: scripted([MISS, MISS, MISS, MISS]),
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)

    system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS)
    system.tryDropFromEnemy(0, 0, "brute", DROP_TIME_MS)
    system.tryDropFromEnemy(0, 0, "runner", DROP_TIME_MS)
    system.tryDropFromEnemy(0, 0, "shaman", DROP_TIME_MS)

    expect(stoneDrops.draws).toHaveLength(8)
    expect(dropChance.draws).toHaveLength(4)
  })

  it("never draws from dropChance for stones: the gear drops of a seed are the same whatever the stone draws", () => {
    const run = (stoneValues: number[]) => {
      const { system } = createSystem({
        dropChance: scripted([0, 0.9, 0]),
        stoneDrops: scripted(stoneValues),
        scrollDrops: scripted([MISS, MISS, MISS]),
      })
      vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
      system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS)
      system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS)
      system.tryDropFromEnemy(0, 0, "shaman", DROP_TIME_MS)
      return {
        gear: readDrops(system).map((drop) => drop.item.baseId),
        identities: readDropIdentities(system),
      }
    }

    const allMiss = run([MISS, MISS, MISS, MISS, MISS, MISS])
    const allHit = run([HIT, HIT, HIT, HIT, HIT, HIT])

    expect(allHit).toEqual(allMiss)
    expect(allMiss.identities).toEqual([
      { dropKind: "gear", dropIndex: 0, stageTimeMs: DROP_TIME_MS },
      { dropKind: "gear", dropIndex: 1, stageTimeMs: DROP_TIME_MS },
    ])
  })

  it("spawns a stone drop, with no item, when the first draw is below the archetype's chance", () => {
    const { system } = createSystem({
      dropChance: scripted([0.9]),
      stoneDrops: scripted([HIT, MISS]),
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)

    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS)

    expect(readDrops(system)).toHaveLength(0)
    expect(readStoneDrops(system)).toEqual([
      {
        material: "enhancementStone",
        x: 10,
        y: 20,
        dropKind: "stone",
        dropIndex: 0,
        stageTimeMs: DROP_TIME_MS,
      },
    ])
    expect(system.countAlive()).toBe(1)
  })

  it("spawns a Purity drop from the second draw, and both drops from one kill", () => {
    const { system } = createSystem({
      dropChance: scripted([0.9, 0.9]),
      stoneDrops: scripted([MISS, HIT, HIT, HIT]),
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)

    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS)
    expect(readStoneDrops(system).map((drop) => [drop.dropKind, drop.dropIndex])).toEqual([
      ["purity", 0],
    ])

    system.tryDropFromEnemy(10, 20, "grunt", 7)
    expect(
      readStoneDrops(system).map((drop) => [drop.dropKind, drop.dropIndex, drop.stageTimeMs])
    ).toEqual([
      ["purity", 0, DROP_TIME_MS],
      ["stone", 0, 7],
      ["purity", 1, 7],
    ])
    expect(system.getDropIndices()).toMatchObject({ nextStoneDropIndex: 1, nextPurityDropIndex: 2 })
  })

  it("compares the stone draw with the chance of the enemy's archetype and stageTimeMs on the run's scales", () => {
    // Feature 012: the chance is materialDropChance(scales, "stone", ...) (stage-based model).
    const scales = scalesAt(1)
    const grunt = materialDropChance(scales, "stone", "grunt", DROP_TIME_MS, 1)
    const brute = materialDropChance(scales, "stone", "brute", DROP_TIME_MS, 1)
    const between = (grunt + brute) / 2
    const { system } = createSystem({
      dropChance: scripted([0.9, 0.9]),
      stoneDrops: scripted([between, MISS, between, MISS]),
      scales,
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)

    system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS)
    expect(readStoneDrops(system)).toHaveLength(0)

    system.tryDropFromEnemy(0, 0, "brute", DROP_TIME_MS)
    expect(readStoneDrops(system)).toHaveLength(1)
  })

  it("reports a collected stone as one stone claim and one Enhancement Stone, with no item", () => {
    const { system, onLootCollected, player } = createSystem({
      dropChance: scripted([0.9]),
      stoneDrops: scripted([HIT, MISS]),
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    player.container.x = 10
    player.container.y = 20
    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS)

    system.update(FRAME_MS)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "stone", index: 0, stageTimeMs: DROP_TIME_MS }],
      items: [],
      gold: 0,
      diamonds: 0,
      materials: { enhancement_stone: 1 },
    })
  })

  it("reports a collected Purity drop as a purity claim and one Purity Stone", () => {
    const { system, onLootCollected, player } = createSystem({
      dropChance: scripted([0.9]),
      stoneDrops: scripted([MISS, HIT]),
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    player.container.x = 10
    player.container.y = 20
    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS)

    system.update(FRAME_MS)

    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "purity", index: 0, stageTimeMs: DROP_TIME_MS }],
      items: [],
      gold: 0,
      diamonds: 0,
      materials: { purity_stone: 1 },
    })
    expect(readStoneDrops(system)).toHaveLength(0)
  })

  it("pulls a stone with the pickup magnet like gear: only inside the radius", () => {
    const { system, onLootCollected } = createSystem({
      dropChance: scripted([0.9]),
      stoneDrops: scripted([HIT, MISS]),
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    system.tryDropFromEnemy(300, 0, "grunt", DROP_TIME_MS)

    runFrames(system, 20)
    expect(readStoneDrops(system)[0].x).toBe(300)
    expect(onLootCollected).not.toHaveBeenCalled()
  })

  it("continues the stone and Purity counters after a resume", () => {
    const { system } = createSystem({
      dropChance: scripted([0.9]),
      stoneDrops: scripted([HIT, HIT]),
      initialDropIndices: {
        nextGearDropIndex: 0,
        nextStoneDropIndex: 3,
        nextPurityDropIndex: 1,
      },
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)

    system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS)

    expect(readStoneDrops(system).map((drop) => [drop.dropKind, drop.dropIndex])).toEqual([
      ["stone", 3],
      ["purity", 1],
    ])
    expect(system.getDropIndices()).toEqual({
      nextGearDropIndex: 0,
      nextStoneDropIndex: 4,
      nextPurityDropIndex: 2,
      nextScrollDropIndex: 0,
    })
  })

  it("restores a saved stone drop with its identity and claims it the same way", () => {
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    const { system, onLootCollected } = createSystem()

    system.spawnStoneDropFromSave(LOOT_COLLECT_RADIUS - 1, 0, {
      dropKind: "purity",
      dropIndex: 5,
      stageTimeMs: 9,
    })
    expect(readStoneDrops(system)).toEqual([
      expect.objectContaining({
        material: "purityStone",
        dropKind: "purity",
        dropIndex: 5,
        stageTimeMs: 9,
      }),
    ])
    // A restore does not move the counters: they come from the snapshot.
    expect(system.getDropIndices().nextPurityDropIndex).toBe(0)

    system.update(FRAME_MS)

    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "purity", index: 5, stageTimeMs: 9 }],
      items: [],
      gold: 0,
      diamonds: 0,
      materials: { purity_stone: 1 },
    })
  })

  it("collectAllNow reports the stone claims and the stone counts with the other drops", () => {
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    const { system, onLootCollected } = createSystem({
      dropChance: scripted([0, 0.9]),
      stoneDrops: scripted([MISS, MISS, HIT, HIT]),
    })
    system.tryDropFromEnemy(500, 500, "grunt", 2) // gear 0
    system.tryDropFromEnemy(500, 500, "grunt", 3) // stone 0 and purity 0

    system.collectAllNow()

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    const report = onLootCollected.mock.calls[0][0]
    expect(report.claims).toEqual([
      { kind: "gear", index: 0, stageTimeMs: 2 },
      { kind: "stone", index: 0, stageTimeMs: 3 },
      { kind: "purity", index: 0, stageTimeMs: 3 },
    ])
    expect(report.items).toHaveLength(1)
    expect(report.materials).toEqual({ enhancement_stone: 1, purity_stone: 1 })
    expect(system.countAlive()).toBe(0)
  })

  it("collectAllNow reports a lone stone even when no item is left", () => {
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    const { system, onLootCollected } = createSystem({
      dropChance: scripted([0.9]),
      stoneDrops: scripted([HIT, MISS]),
    })
    system.tryDropFromEnemy(500, 500, "grunt", 2)

    system.collectAllNow()

    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "stone", index: 0, stageTimeMs: 2 }],
      items: [],
      gold: 0,
      diamonds: 0,
      materials: { enhancement_stone: 1 },
    })
  })

  it("pulls a stone on the victory pull and credits it once", () => {
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    const { system, onLootCollected } = createSystem({
      dropChance: scripted([0.9]),
      stoneDrops: scripted([HIT, MISS]),
    })
    system.tryDropFromEnemy(1000, 0, "grunt", 2)

    system.startVictoryPull()
    runFrames(system, MAX_FRAMES)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected.mock.calls[0][0].claims).toEqual([
      { kind: "stone", index: 0, stageTimeMs: 2 },
    ])
  })
})

// DEV hook (feature 011 T017): spawns the run's next stone or Purity drop exactly at (x, y); the
// counter advances and the pickup sends a real claim, like spawnNextRegularDropAt.
describe("GearDropSystem spawnNextStoneDropAt (DEV)", () => {
  it("spawns the next drop of the kind exactly at the offset, advancing only that counter", () => {
    const { system } = createSystem()

    system.spawnNextStoneDropAt(40, -30, "stone", 4)
    system.spawnNextStoneDropAt(41, -30, "stone", 4)
    system.spawnNextStoneDropAt(42, -30, "purity", 4)

    const found: Array<[string, number, number, number]> = []
    system.forEachAliveStoneDrop((_material, x, _y, dropKind, dropIndex) =>
      found.push([dropKind, dropIndex, x, _y])
    )
    expect(found).toEqual([
      ["stone", 0, 40, -30],
      ["stone", 1, 41, -30],
      ["purity", 0, 42, -30],
    ])
    expect(system.getDropIndices()).toMatchObject({
      nextGearDropIndex: 0,
      nextStoneDropIndex: 2,
      nextPurityDropIndex: 1,
    })
  })

  it("sends a real claim on pickup", () => {
    const { system, onLootCollected } = createSystem()
    system.spawnNextStoneDropAt(30, 0, "stone", 4)

    runFrames(system, MAX_FRAMES)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected.mock.calls[0][0]).toMatchObject({
      claims: [{ kind: "stone", index: 0, stageTimeMs: 4 }],
      materials: { enhancement_stone: 1 },
    })
  })
})
