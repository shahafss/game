import { afterEach, describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { BossDirector } from "@/game/systems/BossDirector"
import type { Player } from "@/game/entities/Player"
import { chestPieces, rollChestByIdentity, rollGearDrop } from "@/data/loot.rules"
import type { ChestPiece } from "@/data/loot.rules"
import { scrollRankOfDrop } from "@/data/materialDrops.rules"
import { createRng, deriveSeed } from "@/data/rng"
import type { Rng } from "@/data/rng"
import type { RunClaim } from "@/types/api"
import type { Item } from "@/types/item"
import type { LootReport } from "@/types/save"
import { createPlayerStub } from "../../helpers/phaserStub"
import { TEST_RUN_SEED, makeTestRng } from "../../helpers/runRandomFixture"
import {
  CHEST_PIECE_IDENTITY,
  DROP_POOL_CAPACITY,
  FRAME_MS,
  MAX_FRAMES,
  createSystem,
  fillPool,
  gearPiece,
  buildItem,
  readPool,
  runFrames,
} from "./helpers/gearDropSystemHarness"

afterEach(() => {
  vi.restoreAllMocks()
})

// Feature 037 T012 (US3, FR-011 to FR-014, SC-003, SC-005; research R5): a drop that finds no room
// on a full ground (60 drops) is credited at once: one `onLootCollected` report with its claim (the
// index it already took), its content and `direct: true`. Before, the pool refused it and the drop
// was lost with its index.

const DROP_TIME_MS = 60_000
const HIT = 0
const MISS = 0.99

/**
 * Material chance scales raised from the real ones (about 1e-5 to 3e-4 per kill) to under 1 % per
 * kill, so a short seeded segment rolls every kind. The rule under test does not depend on them.
 */
const BUSY_SCALES = { stone: 0.004, purity: 0.003, scroll: 0.005 } as const

/** A stream that always returns `value` and counts its draws. */
const countingStream = (value: number): { stream: Rng; draws: () => number } => {
  let draws = 0
  return {
    stream: () => {
      draws++
      return value
    },
    draws: () => draws,
  }
}

/** The item roll of the k-th kill gear drop of the test seed. */
const gearRollAt = (dropIndex: number, stageNumber = 1) =>
  rollGearDrop(createRng(deriveSeed(TEST_RUN_SEED, "gear:" + dropIndex)).next, stageNumber)

const reportsOf = (onLootCollected: ReturnType<typeof vi.fn>): LootReport[] =>
  onLootCollected.mock.calls.map(([report]) => report as LootReport)

/** What a report or a ground drop names, comparable across both: claim and content. */
interface CreditedDrop {
  kind: RunClaim["kind"]
  index: number
  piece?: number
  stageTimeMs: number
  item: { baseId: string; rarity: string; level: number } | null
  material: string | null
  gold: number
  diamonds: number
}

const itemKey = (item: Item | null) =>
  item === null ? null : { baseId: item.baseId, rarity: item.rarity, level: item.level }

/** One credited drop per report (a direct report holds exactly one claim and one content). */
const creditedOf = (report: LootReport): CreditedDrop => {
  expect(report.claims).toHaveLength(1)
  const materialIds = Object.keys(report.materials ?? {})
  return {
    ...report.claims[0],
    item: itemKey(report.items[0] ?? null),
    material: materialIds[0] ?? null,
    gold: report.gold,
    diamonds: report.diamonds,
  }
}

describe("GearDropSystem direct credit of a kill drop on a full ground (FR-011)", () => {
  it("credits a refused gear drop at once: one direct report with its claim and the seed's item", () => {
    const { system, onLootCollected } = createSystem({
      dropChance: () => HIT,
      stoneDrops: () => MISS,
      scrollDrops: () => MISS,
    })
    fillPool(system)
    vi.spyOn(Math, "random").mockReturnValue(0.5)

    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    const report = reportsOf(onLootCollected)[0]
    expect(report).toMatchObject({
      claims: [{ kind: "gear", index: 0, stageTimeMs: DROP_TIME_MS }],
      gold: 0,
      diamonds: 0,
      direct: true,
    })
    expect(report.items).toHaveLength(1)
    expect(itemKey(report.items[0])).toEqual(gearRollAt(0))
    expect(report).not.toHaveProperty("materials")
    expect(system.getDropIndices().nextGearDropIndex).toBe(1)
    expect(system.countAlive()).toBe(DROP_POOL_CAPACITY)
  })

  it("credits a refused stone, Purity Stone and scroll, each in its own report with its material", () => {
    const { system, onLootCollected } = createSystem({
      dropChance: () => MISS,
      stoneDrops: () => HIT,
      scrollDrops: () => HIT,
    })
    fillPool(system)
    vi.spyOn(Math, "random").mockReturnValue(0.5)

    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS)

    const scrollRank = scrollRankOfDrop(TEST_RUN_SEED, 0, 1)
    expect(reportsOf(onLootCollected)).toEqual([
      {
        claims: [{ kind: "stone", index: 0, stageTimeMs: DROP_TIME_MS }],
        items: [],
        gold: 0,
        diamonds: 0,
        materials: { enhancement_stone: 1 },
        direct: true,
      },
      {
        claims: [{ kind: "purity", index: 0, stageTimeMs: DROP_TIME_MS }],
        items: [],
        gold: 0,
        diamonds: 0,
        materials: { purity_stone: 1 },
        direct: true,
      },
      {
        claims: [{ kind: "scroll", index: 0, stageTimeMs: DROP_TIME_MS }],
        items: [],
        gold: 0,
        diamonds: 0,
        materials: { [`scroll_${scrollRank}`]: 1 },
        direct: true,
      },
    ])
  })

  it("gives every refused drop of one kill its own report, in draw order (US3 scenario 3)", () => {
    const { system, onLootCollected } = createSystem({
      dropChance: () => HIT,
      stoneDrops: () => HIT,
      scrollDrops: () => HIT,
    })
    fillPool(system)
    vi.spyOn(Math, "random").mockReturnValue(0.5)

    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS)
    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS + 1)

    const claims = reportsOf(onLootCollected).map((report) => report.claims)
    expect(claims).toEqual([
      [{ kind: "gear", index: 0, stageTimeMs: DROP_TIME_MS }],
      [{ kind: "stone", index: 0, stageTimeMs: DROP_TIME_MS }],
      [{ kind: "purity", index: 0, stageTimeMs: DROP_TIME_MS }],
      [{ kind: "scroll", index: 0, stageTimeMs: DROP_TIME_MS }],
      [{ kind: "gear", index: 1, stageTimeMs: DROP_TIME_MS + 1 }],
      [{ kind: "stone", index: 1, stageTimeMs: DROP_TIME_MS + 1 }],
      [{ kind: "purity", index: 1, stageTimeMs: DROP_TIME_MS + 1 }],
      [{ kind: "scroll", index: 1, stageTimeMs: DROP_TIME_MS + 1 }],
    ])
    expect(reportsOf(onLootCollected).every((report) => report.direct === true)).toBe(true)
  })

  // A direct report snapshots the run (streams and counters): it must already hold the whole kill,
  // or a reload right after it would draw this kill's stone and scroll numbers again.
  it("makes every draw of the kill and takes every index before it credits a refused drop", () => {
    const gear = countingStream(HIT)
    const stones = countingStream(HIT)
    const scrolls = countingStream(HIT)
    const { system, onLootCollected } = createSystem({
      dropChance: gear.stream,
      stoneDrops: stones.stream,
      scrollDrops: scrolls.stream,
    })
    fillPool(system)
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const seenAtReport: Array<[number, number, number]> = []
    const indicesAtReport: unknown[] = []
    onLootCollected.mockImplementation(() => {
      seenAtReport.push([gear.draws(), stones.draws(), scrolls.draws()])
      indicesAtReport.push(system.getDropIndices())
    })

    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS)

    expect(seenAtReport).toEqual([
      [1, 2, 1],
      [1, 2, 1],
      [1, 2, 1],
      [1, 2, 1],
    ])
    for (const indices of indicesAtReport) {
      expect(indices).toEqual({
        nextGearDropIndex: 1,
        nextStoneDropIndex: 1,
        nextPurityDropIndex: 1,
        nextScrollDropIndex: 1,
      })
    }
  })

  it("places what fits and credits only the drops that find no room", () => {
    const { system, onLootCollected } = createSystem({
      dropChance: () => HIT,
      stoneDrops: () => HIT,
      scrollDrops: () => HIT,
    })
    fillPool(system, DROP_POOL_CAPACITY - 1)
    vi.spyOn(Math, "random").mockReturnValue(0.5)

    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS)

    // The gear drop takes the last place; the stone, the Purity Stone and the scroll are credited.
    const onGround = readPool(system).filter(({ drop }) => drop.dropKind === "gear")
    expect(onGround).toHaveLength(1)
    expect(onGround[0].drop.dropIndex).toBe(0)
    expect(reportsOf(onLootCollected).map((report) => report.claims[0].kind)).toEqual([
      "stone",
      "purity",
      "scroll",
    ])
  })

  // FR-019, SC-006: below 60 drops nothing changes and nothing is reported at the kill.
  it("places the drops on the ground and reports nothing while the pool has room", () => {
    const { system, onLootCollected } = createSystem({
      dropChance: () => HIT,
      stoneDrops: () => HIT,
      scrollDrops: () => HIT,
    })
    fillPool(system, DROP_POOL_CAPACITY - 4)
    vi.spyOn(Math, "random").mockReturnValue(0.5)

    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS)

    expect(onLootCollected).not.toHaveBeenCalled()
    expect(system.countAlive()).toBe(DROP_POOL_CAPACITY)
  })

  it("never flags a ground pickup or the victory force-credit as direct", () => {
    const { system, onLootCollected, player } = createSystem({
      dropChance: () => HIT,
      stoneDrops: () => MISS,
      scrollDrops: () => MISS,
    })
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    player.container.x = 10
    player.container.y = 20
    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS)
    system.tryDropFromEnemy(900, 900, "grunt", DROP_TIME_MS)
    for (let frame = 0; frame < MAX_FRAMES && onLootCollected.mock.calls.length === 0; frame++) {
      system.update(FRAME_MS)
    }
    expect(onLootCollected).toHaveBeenCalledTimes(1)

    system.collectAllNow()

    expect(onLootCollected).toHaveBeenCalledTimes(2)
    for (const report of reportsOf(onLootCollected)) expect(report).not.toHaveProperty("direct")
  })
})

describe("GearDropSystem chest pieces on a full ground", () => {
  // Research R6: BossDirector alone reports a refused chest piece, so the pool must stay silent.
  it("refuses a chest piece on a full pool without reporting it", () => {
    const { system, onLootCollected } = createSystem()
    fillPool(system)

    expect(system.spawnChestPiece(0, 0, gearPiece(buildItem()), CHEST_PIECE_IDENTITY)).toBe(false)
    expect(onLootCollected).not.toHaveBeenCalled()
  })
})

// Research R5: the DEV hooks follow the kill rules: the counter moves first, then the drop is placed
// or, on a full ground, credited with that index.
describe("GearDropSystem DEV next-drop hooks on a full ground", () => {
  it("spawnNextRegularDropAt credits the next gear drop directly and keeps counting", () => {
    const { system, onLootCollected } = createSystem()
    fillPool(system)

    system.spawnNextRegularDropAt(0, 0, 7)
    system.spawnNextRegularDropAt(0, 0, 8)

    const reports = reportsOf(onLootCollected)
    expect(reports.map((report) => report.claims)).toEqual([
      [{ kind: "gear", index: 0, stageTimeMs: 7 }],
      [{ kind: "gear", index: 1, stageTimeMs: 8 }],
    ])
    expect(reports.map((report) => itemKey(report.items[0]))).toEqual([
      gearRollAt(0),
      gearRollAt(1),
    ])
    expect(reports.every((report) => report.direct === true)).toBe(true)
    expect(system.getDropIndices().nextGearDropIndex).toBe(2)
  })

  it("spawnNextStoneDropAt advances its counter and credits the stone or Purity Stone directly", () => {
    const { system, onLootCollected } = createSystem()
    fillPool(system)

    system.spawnNextStoneDropAt(0, 0, "stone", 4)
    system.spawnNextStoneDropAt(0, 0, "purity", 5)
    system.spawnNextStoneDropAt(0, 0, "stone", 6)

    expect(reportsOf(onLootCollected)).toEqual([
      {
        claims: [{ kind: "stone", index: 0, stageTimeMs: 4 }],
        items: [],
        gold: 0,
        diamonds: 0,
        materials: { enhancement_stone: 1 },
        direct: true,
      },
      {
        claims: [{ kind: "purity", index: 0, stageTimeMs: 5 }],
        items: [],
        gold: 0,
        diamonds: 0,
        materials: { purity_stone: 1 },
        direct: true,
      },
      {
        claims: [{ kind: "stone", index: 1, stageTimeMs: 6 }],
        items: [],
        gold: 0,
        diamonds: 0,
        materials: { enhancement_stone: 1 },
        direct: true,
      },
    ])
    expect(system.getDropIndices()).toMatchObject({ nextStoneDropIndex: 2, nextPurityDropIndex: 1 })
  })

  it("spawnNextScrollDropAt advances its counter and credits the scroll of its rank directly", () => {
    const { system, onLootCollected } = createSystem({ stageNumber: 30 })
    fillPool(system)

    system.spawnNextScrollDropAt(0, 0, 4)
    system.spawnNextScrollDropAt(0, 0, 4)

    expect(reportsOf(onLootCollected).map((report) => report.materials)).toEqual([
      { [`scroll_${scrollRankOfDrop(TEST_RUN_SEED, 0, 30)}`]: 1 },
      { [`scroll_${scrollRankOfDrop(TEST_RUN_SEED, 1, 30)}`]: 1 },
    ])
    expect(reportsOf(onLootCollected).map((report) => report.claims)).toEqual([
      [{ kind: "scroll", index: 0, stageTimeMs: 4 }],
      [{ kind: "scroll", index: 1, stageTimeMs: 4 }],
    ])
    expect(system.getDropIndices().nextScrollDropIndex).toBe(2)
  })

  it("still places the next drops on the ground (no report) while the pool has room", () => {
    const { system, onLootCollected } = createSystem()

    system.spawnNextRegularDropAt(500, 500, 1)
    system.spawnNextStoneDropAt(510, 500, "purity", 1)
    system.spawnNextScrollDropAt(520, 500, 1)

    expect(onLootCollected).not.toHaveBeenCalled()
    expect(system.countAlive()).toBe(3)
  })
})

// SC-005 (FR-014): what a run rolls never depends on the room on the ground. The same seeded kills
// on an empty and on a full ground take the same indices and name the same drops; the full ground
// credits each one where the empty ground lays it down.
describe("GearDropSystem draws and indices with a full ground (SC-005)", () => {
  const STAGE_NUMBER = 20
  const KILL_STEP_MS = 300
  const MAX_KILLS = 20_000

  const seededSystem = () =>
    createSystem({
      dropChance: makeTestRng("dropChance"),
      stoneDrops: makeTestRng("stoneDrops"),
      scrollDrops: makeTestRng("scrollDrops"),
      stageNumber: STAGE_NUMBER,
      scales: BUSY_SCALES,
    })

  it("takes the same indices and names the same drops with a full and an empty pool", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const empty = seededSystem()
    let kills = 0
    // Stop while one more kill (at most 4 drops) still fits on the empty ground.
    while (empty.system.countAlive() <= DROP_POOL_CAPACITY - 4 && kills < MAX_KILLS) {
      empty.system.tryDropFromEnemy(0, 0, "grunt", kills * KILL_STEP_MS)
      kills++
    }
    const full = seededSystem()
    fillPool(full.system)
    for (let kill = 0; kill < kills; kill++) {
      full.system.tryDropFromEnemy(0, 0, "grunt", kill * KILL_STEP_MS)
    }

    const laidDown: CreditedDrop[] = readPool(empty.system).map(({ drop }) => ({
      kind: drop.dropKind as RunClaim["kind"],
      index: drop.dropIndex,
      stageTimeMs: drop.stageTimeMs,
      item: itemKey(drop.item),
      material: drop.material,
      gold: 0,
      diamonds: 0,
    }))
    const credited = reportsOf(full.onLootCollected).map(creditedOf)

    expect(empty.onLootCollected).not.toHaveBeenCalled()
    expect(laidDown.length).toBeGreaterThan(DROP_POOL_CAPACITY / 2)
    expect(new Set(laidDown.map((drop) => drop.kind))).toEqual(
      new Set(["gear", "stone", "purity", "scroll"])
    )
    expect(credited).toEqual(laidDown)
    expect(full.system.getDropIndices()).toEqual(empty.system.getDropIndices())
  })
})

// SC-003: with the ground held full for a whole seeded run segment, every rolled kill drop and every
// piece of an opened chest is credited exactly once, and nothing is lost (US3 scenarios 1-3).
describe("A full ground loses nothing (SC-003)", () => {
  const STAGE_NUMBER = 12
  const KILLS = 6_000
  const KILL_STEP_MS = 150
  const MINI_CHEST_TIME_MS = 240_000

  /** The pieces of a chest as the rule lists them, in the shape a report credits them. */
  const expectedPieces = (
    kind: "chest" | "miniChest",
    index: number,
    stageTimeMs: number
  ): CreditedDrop[] =>
    chestPieces(rollChestByIdentity(TEST_RUN_SEED, kind, index, stageTimeMs, 1, STAGE_NUMBER)).map(
      (piece: ChestPiece, position) => ({
        kind,
        index,
        piece: position,
        stageTimeMs,
        item:
          piece.kind === "gear"
            ? { baseId: piece.item.baseId, rarity: piece.item.rarity, level: piece.item.level }
            : null,
        material: piece.kind === "material" ? piece.material : null,
        gold: piece.kind === "gold" ? piece.amount : 0,
        diamonds: piece.kind === "diamonds" ? piece.amount : 0,
      })
    )

  it("credits every rolled kill drop and every chest piece once, each flagged direct", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, onLootCollected } = createSystem({
      dropChance: makeTestRng("dropChance"),
      stoneDrops: makeTestRng("stoneDrops"),
      scrollDrops: makeTestRng("scrollDrops"),
      stageNumber: STAGE_NUMBER,
      scales: BUSY_SCALES,
    })
    // RunScene wires both systems to the one loot handler.
    const director = new BossDirector(
      scene as unknown as Phaser.Scene,
      createPlayerStub({ container: { x: 0, y: 0 }, pickupRadius: 80 }) as unknown as Player,
      {
        onLootCollected,
        spawnChestPiece: (x, y, content, identity) =>
          system.spawnChestPiece(x, y, content, identity),
        runSeed: TEST_RUN_SEED,
        stageNumber: STAGE_NUMBER,
        difficulty: "normal",
        materialFactor: 1,
      }
    )
    fillPool(system)

    for (let kill = 0; kill < KILLS; kill++) {
      system.tryDropFromEnemy(0, 0, "grunt", kill * KILL_STEP_MS)
    }
    const killReports = onLootCollected.mock.calls.length
    director.setStageTime(MINI_CHEST_TIME_MS)
    director.spawnChest(800, 800)
    director.dropMiniChest(-800, 800)
    director.completeOpeningNow()
    // Frames change nothing: the full pool holds only the far placeholders.
    runFrames(system, 10)

    const reports = reportsOf(onLootCollected)
    expect(reports.every((report) => report.direct === true)).toBe(true)
    const credited = reports.map(creditedOf)

    // Every index each kind took is credited once, in order, with the content the seed gives it.
    const indices = system.getDropIndices()
    const killCredits = credited.slice(0, killReports)
    const indicesOf = (kind: RunClaim["kind"]) =>
      killCredits.filter((drop) => drop.kind === kind).map((drop) => drop.index)
    const upTo = (count: number) => Array.from({ length: count }, (_unused, index) => index)
    expect(indicesOf("gear")).toEqual(upTo(indices.nextGearDropIndex))
    expect(indicesOf("stone")).toEqual(upTo(indices.nextStoneDropIndex))
    expect(indicesOf("purity")).toEqual(upTo(indices.nextPurityDropIndex))
    expect(indicesOf("scroll")).toEqual(upTo(indices.nextScrollDropIndex))
    for (const count of Object.values(indices)) expect(count).toBeGreaterThan(0)
    expect(killCredits.length).toBe(
      indices.nextGearDropIndex +
        indices.nextStoneDropIndex +
        indices.nextPurityDropIndex +
        indices.nextScrollDropIndex
    )
    for (const drop of killCredits) {
      if (drop.kind === "gear") expect(drop.item).toEqual(gearRollAt(drop.index, STAGE_NUMBER))
      if (drop.kind === "scroll") {
        expect(drop.material).toBe(
          `scroll_${scrollRankOfDrop(TEST_RUN_SEED, drop.index, STAGE_NUMBER)}`
        )
      }
    }

    // Every piece of both chests is credited once with its content.
    expect(credited.slice(killReports)).toEqual([
      ...expectedPieces("chest", 0, MINI_CHEST_TIME_MS),
      ...expectedPieces("miniChest", 0, MINI_CHEST_TIME_MS),
    ])
    expect(system.countAlive()).toBe(DROP_POOL_CAPACITY)
  })
})
