import { afterEach, describe, expect, it, vi } from "vitest"
import type { GearDropSystem } from "@/game/systems/GearDropSystem"
import { LOOT_COLLECT_RADIUS } from "@/data/loot.config"
import { createObstacleField, setArenaState } from "@/data/obstacleCollision.rules"
import { DROP_CLEARANCE_PX } from "@/data/stageLooks.config"
import type { ObstaclePiece } from "@/types/stageLooks"
import { createRng, deriveSeed } from "@/data/rng"
import type { Rng } from "@/data/rng"
import { gearDropChance } from "@/data/loot.rules"
import { SPLITTER_COPIES } from "@/data/enemyTypes.config"
import { materialDropChance, rollScrollRank } from "@/data/materialDrops.rules"
import { TEST_RUN_SEED } from "../../helpers/runRandomFixture"
import {
  CHEST_PIECE_IDENTITY,
  FRAME_MS,
  MAX_FRAMES,
  buildItem,
  gearPiece,
  scalesAt,
  createSystem,
  readDrops,
  readDropIdentities,
  readPool,
  runFrames,
} from "./helpers/gearDropSystemHarness"

afterEach(() => {
  vi.restoreAllMocks()
})

// Feature 012 T016 (research R7, R9, R13): scroll drops. Every non-boss kill draws exactly one
// number from the run's scrollDrops stream, after the gear draw and the two stone draws, against
// materialDropChance(scales, "scroll", ...). A hit is a pooled drop without an item; its rank is
// derived on pickup from the run seed and the drop's index (the server derives it the same way).
describe("GearDropSystem scroll drops (feature 012)", () => {
  const SCATTER_NONE = 0.5
  const DROP_TIME_MS = 60_000
  const HIT = 0
  const MISS = 0.99

  const scripted = (values: number[], log?: string[], name = ""): Rng & { draws: number[] } => {
    const draws: number[] = []
    const stream = (() => {
      const value = values[draws.length]
      if (value === undefined) throw new Error("scripted stream exhausted")
      draws.push(value)
      log?.push(name)
      return value
    }) as Rng & { draws: number[] }
    stream.draws = draws
    return stream
  }

  const readScrollDrops = (system: GearDropSystem) => {
    const found: Array<{ x: number; y: number; dropIndex: number; stageTimeMs: number }> = []
    system.forEachAliveScrollDrop((x, y, dropIndex, stageTimeMs) =>
      found.push({ x, y, dropIndex, stageTimeMs })
    )
    return found
  }

  const expectedRank = (dropIndex: number, stageNumber = 1) =>
    rollScrollRank(createRng(deriveSeed(TEST_RUN_SEED, "scroll:" + dropIndex)).next, stageNumber)

  it("draws exactly once from scrollDrops per kill, after the gear draw and the two stone draws", () => {
    const order: string[] = []
    const scrollDrops = scripted([MISS, MISS, MISS], order, "scroll")
    const stoneDrops = scripted([MISS, MISS, MISS, MISS, MISS, MISS], order, "stone")
    const dropChance = scripted([0.9, 0.9, 0.9], order, "gear")
    const { system } = createSystem({ dropChance, stoneDrops, scrollDrops })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)

    system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS)
    system.tryDropFromEnemy(0, 0, "shaman", DROP_TIME_MS)
    system.tryDropFromEnemy(0, 0, "brute", DROP_TIME_MS)

    expect(scrollDrops.draws).toHaveLength(3)
    expect(order.slice(0, 4)).toEqual(["gear", "stone", "stone", "scroll"])
    expect(order).toHaveLength(12)
  })

  it("spawns a scroll drop without an item when the draw is below the archetype's chance", () => {
    const { system } = createSystem({
      dropChance: scripted([0.9]),
      stoneDrops: scripted([MISS, MISS]),
      scrollDrops: scripted([HIT]),
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)

    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS)

    expect(readDrops(system)).toHaveLength(0)
    expect(readScrollDrops(system)).toEqual([
      { x: 10, y: 20, dropIndex: 0, stageTimeMs: DROP_TIME_MS },
    ])
    expect(system.countAlive()).toBe(1)
    expect(system.getDropIndices().nextScrollDropIndex).toBe(1)
  })

  it("compares the draw with the chance of the enemy's archetype and stageTimeMs on the run's scales", () => {
    const scales = scalesAt(1)
    const grunt = materialDropChance(scales, "scroll", "grunt", DROP_TIME_MS, 1)
    const brute = materialDropChance(scales, "scroll", "brute", DROP_TIME_MS, 1)
    const between = (grunt + brute) / 2
    const { system } = createSystem({
      dropChance: scripted([0.9, 0.9]),
      stoneDrops: scripted([MISS, MISS, MISS, MISS]),
      scrollDrops: scripted([between, between]),
      scales,
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)

    system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS)
    expect(readScrollDrops(system)).toHaveLength(0)

    system.tryDropFromEnemy(0, 0, "brute", DROP_TIME_MS)
    expect(readScrollDrops(system)).toHaveLength(1)
  })

  it("counts scroll drops apart from gear and stone drops", () => {
    const { system } = createSystem({
      dropChance: scripted([0, 0.9]),
      stoneDrops: scripted([HIT, MISS, MISS, MISS]),
      scrollDrops: scripted([HIT, HIT]),
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)

    system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS)
    system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS)

    expect(system.getDropIndices()).toEqual({
      nextGearDropIndex: 1,
      nextStoneDropIndex: 1,
      nextPurityDropIndex: 0,
      nextScrollDropIndex: 2,
    })
  })

  it("never changes the gear or stone drops of a seed whatever the scroll draws", () => {
    const run = (scrollValues: number[]) => {
      const { system } = createSystem({
        dropChance: scripted([0, 0.9, 0]),
        stoneDrops: scripted([HIT, MISS, MISS, HIT, MISS, MISS]),
        scrollDrops: scripted(scrollValues),
      })
      vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
      system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS)
      system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS)
      system.tryDropFromEnemy(0, 0, "shaman", DROP_TIME_MS)
      const stones: Array<[string, number]> = []
      system.forEachAliveStoneDrop((_material, _x, _y, dropKind, dropIndex) =>
        stones.push([dropKind, dropIndex])
      )
      return { gear: readDropIdentities(system), stones }
    }

    expect(run([HIT, HIT, HIT])).toEqual(run([MISS, MISS, MISS]))
  })

  it("reports a collected scroll as one scroll claim and one scroll of the derived rank, with no item", () => {
    const { system, onLootCollected, player } = createSystem({
      dropChance: scripted([0.9]),
      stoneDrops: scripted([MISS, MISS]),
      scrollDrops: scripted([HIT]),
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    player.container.x = 10
    player.container.y = 20
    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS)

    system.update(FRAME_MS)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "scroll", index: 0, stageTimeMs: DROP_TIME_MS }],
      items: [],
      gold: 0,
      diamonds: 0,
      materials: { [`scroll_${expectedRank(0)}`]: 1 },
    })
    expect(readScrollDrops(system)).toHaveLength(0)
  })

  it("derives the rank from the run seed, the drop index and the stage, at the stage's odds", () => {
    const seenRanks = new Set<string>()
    for (let dropIndex = 0; dropIndex < 60; dropIndex++) {
      const { system, onLootCollected } = createSystem({
        dropChance: scripted([0.9]),
        stoneDrops: scripted([MISS, MISS]),
        scrollDrops: scripted([HIT]),
        stageNumber: 5,
        initialDropIndices: {
          nextGearDropIndex: 0,
          nextScrollDropIndex: dropIndex,
        },
      })
      vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
      system.tryDropFromEnemy(LOOT_COLLECT_RADIUS - 1, 0, "grunt", DROP_TIME_MS)

      system.update(FRAME_MS)

      const rank = expectedRank(dropIndex, 5)
      seenRanks.add(rank)
      expect(onLootCollected.mock.calls[0][0].materials).toEqual({ [`scroll_${rank}`]: 1 })
      expect(onLootCollected.mock.calls[0][0].claims).toEqual([
        { kind: "scroll", index: dropIndex, stageTimeMs: DROP_TIME_MS },
      ])
    }
    // The check is not trivial: more than one rank shows up among the indices.
    expect(seenRanks.size).toBeGreaterThan(1)
  })

  it("pulls a scroll with the pickup magnet like gear: only inside the radius", () => {
    const { system, onLootCollected } = createSystem({
      dropChance: scripted([0.9]),
      stoneDrops: scripted([MISS, MISS]),
      scrollDrops: scripted([HIT]),
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    system.tryDropFromEnemy(300, 0, "grunt", DROP_TIME_MS)

    runFrames(system, 20)

    expect(readScrollDrops(system)[0].x).toBe(300)
    expect(onLootCollected).not.toHaveBeenCalled()
  })

  it("continues the scroll counter after a resume, and starts at 0 when the snapshot has none", () => {
    const resumed = createSystem({
      dropChance: scripted([0.9]),
      stoneDrops: scripted([MISS, MISS]),
      scrollDrops: scripted([HIT]),
      initialDropIndices: { nextGearDropIndex: 0, nextScrollDropIndex: 7 },
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    resumed.system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS)

    expect(readScrollDrops(resumed.system).map((drop) => drop.dropIndex)).toEqual([7])
    expect(resumed.system.getDropIndices().nextScrollDropIndex).toBe(8)

    const old = createSystem({
      initialDropIndices: { nextGearDropIndex: 3 },
    })
    expect(old.system.getDropIndices().nextScrollDropIndex).toBe(0)
  })

  it("restores a saved scroll drop with its identity and claims it the same way", () => {
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    const { system, onLootCollected } = createSystem({ stageNumber: 2 })

    system.spawnScrollDropFromSave(LOOT_COLLECT_RADIUS - 1, 0, {
      dropKind: "scroll",
      dropIndex: 5,
      stageTimeMs: 9,
    })
    expect(readScrollDrops(system)).toEqual([
      { x: LOOT_COLLECT_RADIUS - 1, y: 0, dropIndex: 5, stageTimeMs: 9 },
    ])
    // A restore does not move the counters: they come from the snapshot.
    expect(system.getDropIndices().nextScrollDropIndex).toBe(0)

    system.update(FRAME_MS)

    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "scroll", index: 5, stageTimeMs: 9 }],
      items: [],
      gold: 0,
      diamonds: 0,
      materials: { [`scroll_${expectedRank(5, 2)}`]: 1 },
    })
  })

  it("collectAllNow reports the scroll claims and the scroll counts by rank with the other drops", () => {
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    const { system, onLootCollected } = createSystem({
      dropChance: scripted([0, 0.9, 0.9]),
      stoneDrops: scripted([MISS, MISS, HIT, MISS, MISS, MISS]),
      scrollDrops: scripted([MISS, HIT, HIT]),
    })
    system.tryDropFromEnemy(500, 500, "grunt", 2) // gear 0
    system.tryDropFromEnemy(500, 500, "grunt", 3) // stone 0 and scroll 0
    system.tryDropFromEnemy(500, 500, "grunt", 4) // scroll 1

    system.collectAllNow()

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    const report = onLootCollected.mock.calls[0][0]
    expect(report.claims).toEqual([
      { kind: "gear", index: 0, stageTimeMs: 2 },
      { kind: "stone", index: 0, stageTimeMs: 3 },
      { kind: "scroll", index: 0, stageTimeMs: 3 },
      { kind: "scroll", index: 1, stageTimeMs: 4 },
    ])
    expect(report.items).toHaveLength(1)
    const expected: Record<string, number> = { enhancement_stone: 1 }
    for (const dropIndex of [0, 1]) {
      const material = `scroll_${expectedRank(dropIndex)}`
      expected[material] = (expected[material] ?? 0) + 1
    }
    expect(report.materials).toEqual(expected)
    expect(system.countAlive()).toBe(0)
  })

  it("collectAllNow reports a lone scroll even when no item is left", () => {
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    const { system, onLootCollected } = createSystem({
      dropChance: scripted([0.9]),
      stoneDrops: scripted([MISS, MISS]),
      scrollDrops: scripted([HIT]),
    })
    system.tryDropFromEnemy(500, 500, "grunt", 2)

    system.collectAllNow()

    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "scroll", index: 0, stageTimeMs: 2 }],
      items: [],
      gold: 0,
      diamonds: 0,
      materials: { [`scroll_${expectedRank(0)}`]: 1 },
    })
  })

  it("pulls a scroll on the victory pull and credits it once", () => {
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    const { system, onLootCollected } = createSystem({
      dropChance: scripted([0.9]),
      stoneDrops: scripted([MISS, MISS]),
      scrollDrops: scripted([HIT]),
    })
    system.tryDropFromEnemy(1000, 0, "grunt", 2)

    system.startVictoryPull()
    runFrames(system, MAX_FRAMES)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected.mock.calls[0][0].claims).toEqual([
      { kind: "scroll", index: 0, stageTimeMs: 2 },
    ])
  })

  it("with factor 0.1 the same seed gives no more scroll drops than with factor 1", () => {
    const KILLS = 60_000
    const countDrops = (materialFactor: number): number => {
      const { system } = createSystem({ materialFactor })
      vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
      for (let kill = 0; kill < KILLS; kill++) system.tryDropFromEnemy(0, 0, "shaman", 450_000)
      return system.getDropIndices().nextScrollDropIndex
    }

    const atFull = countDrops(1)
    const atTenth = countDrops(0.1)

    expect(atFull).toBeGreaterThan(0)
    expect(atTenth).toBeLessThanOrEqual(atFull)
    expect(atTenth).toBeLessThan(atFull)
  })
})

// DEV hook (feature 012 T016): spawns the run's next scroll drop exactly at (x, y); the counter
// advances and the pickup sends a real claim, like spawnNextStoneDropAt.
describe("GearDropSystem spawnNextScrollDropAt (DEV)", () => {
  it("spawns the next scroll drop exactly at the offset, advancing only the scroll counter", () => {
    const { system } = createSystem()

    system.spawnNextScrollDropAt(40, -30, 4)
    system.spawnNextScrollDropAt(41, -30, 4)

    const found: Array<[number, number, number, number]> = []
    system.forEachAliveScrollDrop((x, y, dropIndex, stageTimeMs) =>
      found.push([dropIndex, x, y, stageTimeMs])
    )
    expect(found).toEqual([
      [0, 40, -30, 4],
      [1, 41, -30, 4],
    ])
    expect(system.getDropIndices()).toMatchObject({
      nextGearDropIndex: 0,
      nextStoneDropIndex: 0,
      nextScrollDropIndex: 2,
    })
  })

  it("sends a real claim on pickup", () => {
    const { system, onLootCollected } = createSystem()
    system.spawnNextScrollDropAt(30, 0, 4)

    runFrames(system, MAX_FRAMES)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected.mock.calls[0][0]).toMatchObject({
      claims: [{ kind: "scroll", index: 0, stageTimeMs: 4 }],
    })
  })
})

// Feature 016 T016 (FR-017, research R10): a splitter's family drops through its three copies.
describe("GearDropSystem splitter family drops", () => {
  const DROP_TIME_MS = 300_000
  const FAMILY_COUNT = 30_000
  const SIGMA_BOUND = 3

  const countingStream = (value: number) => {
    const state = { draws: 0 }
    const stream: Rng = () => {
      state.draws++
      return value
    }
    return { state, stream }
  }

  it("rolls nothing for the splitter itself: no stream moves, like an elite", () => {
    const gear = countingStream(0)
    const stones = countingStream(0)
    const scrolls = countingStream(0)
    const { system } = createSystem({
      dropChance: gear.stream,
      stoneDrops: stones.stream,
      scrollDrops: scrolls.stream,
    })

    system.tryDropFromEnemy(0, 0, "splitter", DROP_TIME_MS)

    expect(gear.state.draws + stones.state.draws + scrolls.state.draws).toBe(0)
    expect(system.countAlive()).toBe(0)
  })

  it("draws all four numbers for a copy and compares gear against a third of the chance", () => {
    const chance = gearDropChance("normal", 1)
    const justBelowThird = (chance / SPLITTER_COPIES) * 0.99
    const justAboveThird = (chance / SPLITTER_COPIES) * 1.01
    const gear = countingStream(justBelowThird)
    const stones = countingStream(0.99)
    const scrolls = countingStream(0.99)
    const { system } = createSystem({
      dropChance: gear.stream,
      stoneDrops: stones.stream,
      scrollDrops: scrolls.stream,
    })
    vi.spyOn(Math, "random").mockReturnValue(0.5)

    system.tryDropFromEnemy(0, 0, "splitterCopy", DROP_TIME_MS)
    expect(system.getDropIndices().nextGearDropIndex).toBe(1)
    expect([gear.state.draws, stones.state.draws, scrolls.state.draws]).toEqual([1, 2, 1])

    const above = createSystem({
      dropChance: countingStream(justAboveThird).stream,
      stoneDrops: countingStream(0.99).stream,
      scrollDrops: countingStream(0.99).stream,
    })
    above.system.tryDropFromEnemy(0, 0, "splitterCopy", DROP_TIME_MS)
    expect(above.system.getDropIndices().nextGearDropIndex).toBe(0)
  })

  it("compares the material draws against the splitterCopy chance", () => {
    const scales = scalesAt(1)
    const stoneChance = materialDropChance(scales, "stone", "splitterCopy", DROP_TIME_MS, 1)
    const purityChance = materialDropChance(scales, "purity", "splitterCopy", DROP_TIME_MS, 1)
    const stoneDraws = [stoneChance * 0.99, purityChance * 0.99]
    let stoneDrawIndex = 0
    const { system } = createSystem({
      dropChance: countingStream(0.99).stream,
      stoneDrops: () => stoneDraws[stoneDrawIndex++],
      scrollDrops: countingStream(0.99).stream,
      scales,
    })
    vi.spyOn(Math, "random").mockReturnValue(0.5)

    system.tryDropFromEnemy(0, 0, "splitterCopy", DROP_TIME_MS)

    // Both the stone and the Purity draw sit below the chance; the scroll draw does not.
    expect(system.getDropIndices()).toMatchObject({
      nextStoneDropIndex: 1,
      nextPurityDropIndex: 1,
      nextScrollDropIndex: 0,
    })
  })

  it("gives a family of three copies the drops of one splitter-weighted kill (within 3 sigma)", () => {
    const scales = scalesAt(1)
    const { system } = createSystem({ scales })
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    for (let family = 0; family < FAMILY_COUNT; family++) {
      for (let copy = 0; copy < SPLITTER_COPIES; copy++) {
        system.tryDropFromEnemy(0, 0, "splitterCopy", DROP_TIME_MS)
      }
      // The counters move on every drop attempt, even when the pool refuses the spawn.
    }
    const counts = system.getDropIndices()

    const withinBound = (observed: number, familyChance: number, copyChance: number): void => {
      const expected = FAMILY_COUNT * familyChance
      const sigma = Math.sqrt(FAMILY_COUNT * SPLITTER_COPIES * copyChance * (1 - copyChance))
      expect(Math.abs(observed - expected)).toBeLessThanOrEqual(SIGMA_BOUND * sigma)
    }
    const gearChance = gearDropChance("normal", 1)
    withinBound(counts.nextGearDropIndex, gearChance, gearChance / SPLITTER_COPIES)
    for (const [kind, observed] of [
      ["stone", counts.nextStoneDropIndex],
      ["purity", counts.nextPurityDropIndex],
      ["scroll", counts.nextScrollDropIndex],
    ] as const) {
      withinBound(
        observed,
        materialDropChance(scales, kind, "splitter", DROP_TIME_MS, 1),
        materialDropChance(scales, kind, "splitterCopy", DROP_TIME_MS, 1)
      )
    }
  })
})

// Feature 021 T015 (FR-014; research R7): a drop never lands inside a rock.
describe("GearDropSystem and obstacles", () => {
  const ROCK: ObstaclePiece = {
    frame: "rock",
    weight: 1,
    shape: { offsetX: 0, offsetY: 0, halfWidth: 30, halfHeight: 20, cornerRadius: 6 },
  }
  // A 60 x 40 rounded rectangle centred on (1000, 1000).
  const rockField = () =>
    createObstacleField([{ x: 1000, y: 1000, pieceIndex: 0, flipX: false }], [ROCK])
  const distanceToRock = (point: { x: number; y: number }): number => {
    const dx = Math.max(Math.abs(point.x - 1000) - 24, 0)
    const dy = Math.max(Math.abs(point.y - 1000) - 14, 0)
    return Math.hypot(dx, dy) - 6
  }

  // Updated by feature 038 T010 (reason: restored drops no longer scatter).
  it("a restored drop near a rock is pushed out to the clearance", () => {
    // A restored drop is placed exactly at its saved point; (1028, 988) is inside the rock, so
    // the push-out still runs on the restore path.
    const { system } = createSystem()
    system.setObstacles(rockField())

    system.spawnDropFromSave(1028, 988, buildItem(), {
      dropKind: "gear",
      dropIndex: 0,
      stageTimeMs: 0,
    })

    const drops = readDrops(system)
    expect(drops).toHaveLength(1)
    expect(distanceToRock(drops[0])).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX - 0.01)
  })

  it("a kill drop scattered into a rock is pushed out after the scatter", () => {
    // Random 0 scatters by -12 on both axes: (1040, 1000) is in the open, (1028, 988) is inside the
    // rock, so the push-out must run after the scatter.
    vi.spyOn(Math, "random").mockReturnValue(0)
    const { system } = createSystem({ dropChance: () => 0 })
    system.setObstacles(rockField())

    system.tryDropFromEnemy(1040, 1000, "grunt", 1000)

    const drops = readDrops(system)
    expect(drops).toHaveLength(1)
    expect(distanceToRock(drops[0])).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX - 0.01)
  })

  it("lands a debug drop spawned inside a rock outside it", () => {
    const { system } = createSystem()
    system.setObstacles(rockField())

    system.spawnDebugItemAt(1004, 1003, buildItem())

    expect(distanceToRock(readDrops(system)[0])).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX - 0.01)
  })

  it("resolves the landing point of a chest spill before the flight starts", () => {
    // The chest at (950, 1000) spills 40..80 px away; with random 0 the angle is 0 (to the east)
    // and the distance 40, so the landing point is (990, 1000): inside the rock.
    vi.spyOn(Math, "random").mockReturnValue(0)
    const { system } = createSystem()
    system.setObstacles(rockField())

    system.spawnChestPiece(950, 1000, gearPiece(buildItem()), CHEST_PIECE_IDENTITY)

    const [drop] = readPool(system)
    expect(distanceToRock(drop)).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX - 0.01)
  })

  it("lets a spill whose landing point is in the open land there", () => {
    vi.spyOn(Math, "random").mockReturnValue(0)
    const { system } = createSystem()
    system.setObstacles(rockField())
    system.spawnChestPiece(100, 100, gearPiece(buildItem()), CHEST_PIECE_IDENTITY)
    const withField = readPool(system)[0]

    const { system: plain } = createSystem()
    plain.spawnChestPiece(100, 100, gearPiece(buildItem()), CHEST_PIECE_IDENTITY)

    expect(withField).toMatchObject({ x: readPool(plain)[0].x, y: readPool(plain)[0].y })
  })

  it("resolveObstacles() moves a grounded drop out of an obstacle that came back", () => {
    const { system } = createSystem()
    const field = rockField()
    setArenaState(field, true, 1000, 1000, 200)
    system.setObstacles(field)
    system.spawnDebugItemAt(1004, 1003, buildItem())
    expect(readDrops(system)[0]).toMatchObject({ x: 1004, y: 1003 })

    setArenaState(field, false, 1000, 1000, 200)
    system.resolveObstacles()

    expect(distanceToRock(readDrops(system)[0])).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX - 0.01)
  })

  it("resolveObstacles() restarts the bob from the new position (the old tween would snap back)", () => {
    const { scene, system } = createSystem()
    const field = rockField()
    setArenaState(field, true, 1000, 1000, 200)
    system.setObstacles(field)
    system.spawnDebugItemAt(1004, 1003, buildItem())
    setArenaState(field, false, 1000, 1000, 200)
    const killsBefore = scene.tweens.killTweensOf.mock.calls.length

    system.resolveObstacles()

    const [moved] = readDrops(system)
    expect(moved.y).not.toBe(1003)
    expect(scene.tweens.killTweensOf.mock.calls.length).toBe(killsBefore + 1)
    const bob = scene.tweens.__held[scene.tweens.__held.length - 1] as { y?: number }
    expect(bob.y).toBe(moved.y - 5)
  })

  it("resolveObstacles() skips a drop that is still spilling", () => {
    vi.spyOn(Math, "random").mockReturnValue(0)
    const { scene, system } = createSystem()
    // The chest sits inside the rock, so the flying sprite starts inside it (the held tween does
    // not move it). A skipped drop is not touched.
    system.spawnChestPiece(1004, 1003, gearPiece(buildItem()), CHEST_PIECE_IDENTITY)
    system.setObstacles(rockField())

    system.resolveObstacles()

    const { pool } = system as unknown as {
      pool: { all: ReadonlyArray<{ sprite: { x: number; y: number } }> }
    }
    expect(pool.all[0].sprite.x).toBe(1004)
    expect(pool.all[0].sprite.y).toBe(1003)
    scene.tweens.__completeHeld()
  })

  it("resolveObstacles() does nothing with no field or an inactive obstacle", () => {
    const { system } = createSystem()
    system.spawnDebugItemAt(1004, 1003, buildItem())
    system.resolveObstacles()
    expect(readDrops(system)[0]).toMatchObject({ x: 1004, y: 1003 })

    const field = rockField()
    setArenaState(field, true, 1000, 1000, 200)
    system.setObstacles(field)
    system.resolveObstacles()
    expect(readDrops(system)[0]).toMatchObject({ x: 1004, y: 1003 })
  })
})
