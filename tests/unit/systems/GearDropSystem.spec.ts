import { afterEach, describe, expect, it, vi } from "vitest"
import { GearDropSystem } from "@/game/systems/GearDropSystem"
import {
  CHEST_SPILL_MAX_DISTANCE,
  CHEST_SPILL_MIN_DISTANCE,
  LOOT_COLLECT_RADIUS,
  LOOT_MAGNET_SPEED,
  VICTORY_PULL_TARGET_MS,
} from "@/data/loot.config"
import { createSceneStub } from "../../helpers/phaserStub"
import { createObstacleField, setArenaState } from "@/data/obstacleCollision.rules"
import { DROP_CLEARANCE_PX } from "@/data/stageLooks.config"
import type { ObstaclePiece } from "@/types/stageLooks"
import { nanoid } from "nanoid"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import { ITEM_CATALOG, getItemBase } from "@/data/items.catalog"
import type { Item } from "@/types/item"
import type * as Phaser from "phaser"
import { createRng, deriveSeed } from "@/data/rng"
import type { Rng } from "@/data/rng"
import { gearDropChance, hardGearChanceFactor, rollGearDrop } from "@/data/loot.rules"
import { SPLITTER_COPIES } from "@/data/enemyTypes.config"
import type { Difficulty } from "@/types/stages"
import {
  materialDropChance,
  materialDropScales,
  rollScrollRank,
} from "@/data/materialDrops.rules"
import type { MaterialDropScales } from "@/types/material"
import { TEST_RUN_SEED, makeTestRng } from "../../helpers/runRandomFixture"

const SPILL_IDENTITY = { dropKind: "chestSpill", dropIndex: 4, stageTimeMs: 10 } as const
const WORLD_MIN = -2000
const WORLD_MAX = 2000
const FRAME_MS = 16
const MAX_FRAMES = 200
const DROP_POOL_CAPACITY = 60

interface MutablePlayer {
  container: { x: number; y: number }
  pickupRadius: number
}

const buildItem = (): Item =>
  createItem({ id: toItemId(nanoid(10)), baseId: Object.keys(ITEM_CATALOG)[0], rarity: "common" })

interface SystemOptions {
  /** Replaces the drop-chance stream; a scripted sequence of draws. */
  dropChance?: Rng
  /** Replaces the stone stream (feature 011): the stone draw, then the Purity draw, per kill. */
  stoneDrops?: Rng
  /** Replaces the scroll stream (feature 012): one draw per non-boss kill, after the stone draws. */
  scrollDrops?: Rng
  stageNumber?: number
  /** The run's difficulty (feature 013): hard has its own gear chance. Default "normal". */
  difficulty?: Difficulty
  /** The run's material factor (feature 012); builds the default scales. Default 1. */
  materialFactor?: number
  scales?: MaterialDropScales
  initialDropIndices?: {
    nextGearDropIndex: number
    nextStoneDropIndex?: number
    nextPurityDropIndex?: number
    nextScrollDropIndex?: number
  }
}

/** The scales of a normal stage-1 run at the given factor, built the way the wiring builds them. */
const scalesAt = (factor: number): MaterialDropScales =>
  materialDropScales(1, "normal", factor)

const createSystem = (systemOptions: SystemOptions = {}) => {
  const scene = createSceneStub({ holdTweens: true })
  const player: MutablePlayer = { container: { x: 0, y: 0 }, pickupRadius: 80 }
  const onLootCollected = vi.fn()
  const system = new GearDropSystem(scene as unknown as Phaser.Scene, {
    player,
    worldMin: WORLD_MIN,
    worldMax: WORLD_MAX,
    onLootCollected,
    runSeed: TEST_RUN_SEED,
    dropChance: systemOptions.dropChance ?? makeTestRng("dropChance"),
    stoneDrops: systemOptions.stoneDrops ?? makeTestRng("stoneDrops"),
    scrollDrops: systemOptions.scrollDrops ?? makeTestRng("scrollDrops"),
    stageNumber: systemOptions.stageNumber ?? 1,
    difficulty: systemOptions.difficulty ?? "normal",
    materialDropScales: systemOptions.scales ?? scalesAt(systemOptions.materialFactor ?? 1),
    initialDropIndices: systemOptions.initialDropIndices,
  })
  return { scene, player, onLootCollected, system }
}

const readDrops = (system: GearDropSystem): Array<{ item: Item; x: number; y: number }> => {
  const found: Array<{ item: Item; x: number; y: number }> = []
  system.forEachAliveDrop((item, x, y) => found.push({ item, x, y }))
  return found
}

const readDropIdentities = (system: GearDropSystem) => {
  const found: Array<{ dropKind: string; dropIndex: number; stageTimeMs: number }> = []
  system.forEachAliveDrop((_item, _x, _y, dropKind, dropIndex, stageTimeMs) =>
    found.push({ dropKind, dropIndex, stageTimeMs })
  )
  return found
}

const runFrames = (system: GearDropSystem, frames: number): void => {
  for (let frame = 0; frame < frames; frame++) system.update(FRAME_MS)
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("GearDropSystem pickup magnet", () => {
  it("pulls a drop inside the pickup radius and reports it once on arrival", () => {
    const { scene, system, onLootCollected } = createSystem()
    system.spawnNextRegularDropAt(60, 0, 1)
    const [{ item }] = readDrops(system)
    // The pool's constructor resets every drop (killing tweens), so clear those calls first.
    const dropSprite = scene.add.sprite.mock.results
      .map((result) => result.value as { x: number })
      .find((sprite) => sprite.x === 60)
    scene.tweens.killTweensOf.mockClear()

    system.update(FRAME_MS)

    const [pulledDrop] = readDrops(system)
    expect(pulledDrop.x).toBeLessThan(60)
    expect(dropSprite).toBeDefined()
    expect(scene.tweens.killTweensOf).toHaveBeenCalledWith(dropSprite)

    const aliveWhenReported: number[] = []
    onLootCollected.mockImplementation(() => aliveWhenReported.push(readDrops(system).length))
    for (let frame = 0; frame < MAX_FRAMES && onLootCollected.mock.calls.length === 0; frame++) {
      system.update(FRAME_MS)
    }

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "gear", index: 0, stageTimeMs: 1 }],
      items: [item],
      gold: 0,
      diamonds: 0,
    })
    expect(aliveWhenReported).toEqual([0])
    runFrames(system, 10)
    expect(onLootCollected).toHaveBeenCalledTimes(1)
  })

  it("collects within LOOT_COLLECT_RADIUS of the hero", () => {
    const { system, onLootCollected } = createSystem()
    system.spawnDebugItemAt(LOOT_COLLECT_RADIUS - 1, 0, buildItem())

    system.update(FRAME_MS)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
  })

  it("leaves a drop outside the radius, and pulls it once the radius grows (FR-022)", () => {
    const { system, player, onLootCollected } = createSystem()
    system.spawnDebugItemAt(150, 0, buildItem())

    runFrames(system, 50)
    expect(readDrops(system)[0].x).toBe(150)
    expect(onLootCollected).not.toHaveBeenCalled()

    player.pickupRadius = 200
    system.update(FRAME_MS)

    expect(readDrops(system)[0].x).toBeLessThan(150)
  })

  it("keeps homing after the hero moves out of range, and keeps reporting the drop (FR-024)", () => {
    const { system, player, onLootCollected } = createSystem()
    system.spawnDebugItemAt(60, 0, buildItem())
    system.update(FRAME_MS)

    player.container.x = -500
    system.update(FRAME_MS)

    const [drop] = readDrops(system)
    expect(drop.x).toBeLessThan(60 - 5)
    expect(onLootCollected).not.toHaveBeenCalled()
  })
})

describe("GearDropSystem spill", () => {
  it("lands the drop within the spill distance range of the chest", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system } = createSystem()

    const spawned = system.spawnSpilled(100, 100, buildItem(), SPILL_IDENTITY)

    expect(spawned).toBe(true)
    const [drop] = readDrops(system)
    const distance = Math.hypot(drop.x - 100, drop.y - 100)
    expect(distance).toBeGreaterThanOrEqual(CHEST_SPILL_MIN_DISTANCE - 0.001)
    expect(distance).toBeLessThanOrEqual(CHEST_SPILL_MAX_DISTANCE + 0.001)
  })

  it("clamps the landing point to the world bounds", () => {
    vi.spyOn(Math, "random").mockReturnValue(0)
    const { system } = createSystem()

    system.spawnSpilled(WORLD_MAX - 5, 0, buildItem(), SPILL_IDENTITY)

    expect(readDrops(system)[0].x).toBe(WORLD_MAX)
  })

  it("cannot be pulled while spilling, then grounds and is pulled when in range", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, player, onLootCollected } = createSystem()
    system.spawnSpilled(0, 0, buildItem(), SPILL_IDENTITY)
    const landing = readDrops(system)[0]
    player.container.x = landing.x
    player.container.y = landing.y

    runFrames(system, 5)
    expect(readDrops(system)[0]).toMatchObject({ x: landing.x, y: landing.y })
    expect(onLootCollected).not.toHaveBeenCalled()

    // The tween stub does not move the sprite, so the landed drop still has to fly to the hero.
    scene.tweens.__completeHeld()
    for (let frame = 0; frame < MAX_FRAMES && onLootCollected.mock.calls.length === 0; frame++) {
      system.update(FRAME_MS)
    }

    expect(onLootCollected).toHaveBeenCalledTimes(1)
  })

  it("leaves a landed drop on the ground when the hero is out of range", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, player, onLootCollected } = createSystem()
    system.spawnSpilled(0, 0, buildItem(), SPILL_IDENTITY)
    player.container.x = 1000
    scene.tweens.__completeHeld()

    runFrames(system, 20)

    expect(onLootCollected).not.toHaveBeenCalled()
    expect(readDrops(system)).toHaveLength(1)
  })

  it("refuses to spawn once the 60-drop pool is full", () => {
    const { system } = createSystem()
    for (let count = 0; count < DROP_POOL_CAPACITY; count++) {
      system.spawnDebugItemAt(500 + count, 500, buildItem())
    }

    expect(system.spawnSpilled(0, 0, buildItem(), SPILL_IDENTITY)).toBe(false)
    expect(readDrops(system)).toHaveLength(DROP_POOL_CAPACITY)
  })
})

const countFramesUntilCollected = (
  system: GearDropSystem,
  onLootCollected: ReturnType<typeof vi.fn>,
  frameMs: number,
  maxFrames: number
): number => {
  let frames = 0
  while (frames < maxFrames && onLootCollected.mock.calls.length === 0) {
    system.update(frameMs)
    frames++
  }
  return frames
}

describe("GearDropSystem step clamp", () => {
  it("snaps onto the hero instead of overshooting when a step is longer than the distance", () => {
    const { system, player, onLootCollected } = createSystem()
    system.spawnDebugItemAt(60, 0, buildItem())
    system.update(FRAME_MS)
    // One huge step: speed x dt (320 x 10 s) is far larger than the remaining distance.
    player.container.x = -300

    system.update(10_000)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
  })
})

describe("GearDropSystem victory pull", () => {
  it("pulls a far grounded drop regardless of radius and credits it within the target time", () => {
    const { system, onLootCollected } = createSystem()
    system.spawnDebugItemAt(1000, 0, buildItem())
    system.update(FRAME_MS)
    expect(onLootCollected).not.toHaveBeenCalled()

    system.startVictoryPull()
    const frames = countFramesUntilCollected(system, onLootCollected, FRAME_MS, MAX_FRAMES)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(frames * FRAME_MS).toBeLessThanOrEqual(VICTORY_PULL_TARGET_MS + FRAME_MS)
    expect(frames * FRAME_MS).toBeGreaterThan(VICTORY_PULL_TARGET_MS * 0.5)
  })

  it("never pulls slower than the normal magnet speed for a near drop", () => {
    const { system, onLootCollected } = createSystem()
    system.spawnDebugItemAt(150, 0, buildItem())
    system.startVictoryPull()

    system.update(FRAME_MS)

    const [drop] = readDrops(system)
    expect(150 - drop.x).toBeGreaterThanOrEqual((LOOT_MAGNET_SPEED * FRAME_MS) / 1000 - 0.001)
    expect(onLootCollected).not.toHaveBeenCalled()
  })

  it("credits a drop 3000 px away exactly once within the target time plus one frame", () => {
    const { system, onLootCollected } = createSystem()
    const longFrameMs = 33
    system.spawnDebugItemAt(3000, 0, buildItem())
    system.startVictoryPull()

    const frames = countFramesUntilCollected(system, onLootCollected, longFrameMs, MAX_FRAMES)
    runFrames(system, 20)

    expect(frames * longFrameMs).toBeLessThanOrEqual(VICTORY_PULL_TARGET_MS + longFrameMs)
    expect(onLootCollected).toHaveBeenCalledTimes(1)
  })

  it("pulls drops that land after the pull started", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, player, onLootCollected } = createSystem()
    player.container.x = 900
    system.startVictoryPull()
    system.spawnSpilled(0, 0, buildItem(), SPILL_IDENTITY)

    runFrames(system, 10)
    expect(onLootCollected).not.toHaveBeenCalled()

    scene.tweens.__completeHeld()
    const frames = countFramesUntilCollected(system, onLootCollected, FRAME_MS, MAX_FRAMES)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(frames * FRAME_MS).toBeLessThanOrEqual(VICTORY_PULL_TARGET_MS + FRAME_MS)
  })
})

describe("GearDropSystem collectAllNow", () => {
  it("reports every remaining item once, including spilling ones, with no drop left alive", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, onLootCollected } = createSystem()
    const spilling = buildItem()
    system.spawnNextRegularDropAt(500, 500, 1)
    const [{ item: grounded }] = readDrops(system)
    system.spawnSpilled(0, 0, spilling, SPILL_IDENTITY)
    const aliveWhenReported: number[] = []
    onLootCollected.mockImplementation(() => aliveWhenReported.push(readDrops(system).length))

    system.collectAllNow()

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "gear", index: 0, stageTimeMs: 1 }],
      items: [grounded, spilling],
      gold: 0,
      diamonds: 0,
    })
    expect(aliveWhenReported).toEqual([0])
    expect(system.countAlive()).toBe(0)
  })

  it("does not report anything when no drop is left", () => {
    const { system, onLootCollected } = createSystem()

    system.collectAllNow()

    expect(onLootCollected).not.toHaveBeenCalled()
  })
})

describe("GearDropSystem countAlive", () => {
  it("counts spilling, grounded and pulled drops but not a collected one", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, onLootCollected } = createSystem()
    system.spawnDebugItemAt(500, 500, buildItem())
    system.spawnDebugItemAt(60, 0, buildItem())
    system.spawnSpilled(1000, 1000, buildItem(), SPILL_IDENTITY)
    system.update(FRAME_MS)
    expect(system.countAlive()).toBe(3)

    runFrames(system, MAX_FRAMES)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    // The collected drop's flash tween is held, so it is alive in the pool but not counted.
    expect(system.countAlive()).toBe(2)
  })
})

// Balance lock (feature 007 T008, SC-006), rewritten in T036 for seeded randomness: the drop
// chance comes from the injected dropChance stream, the contents from the run seed and the
// drop's index. The chances and the rarity rule are unchanged. Only the visual scatter still
// uses Math.random, pinned to the middle so positions are exact.
describe("GearDropSystem drop rules", () => {
  const SCATTER_NONE = 0.5
  const DROP_TIME_MS = 60_000

  const scriptedChance = (draws: number[]): Rng => {
    let index = 0
    return () => {
      if (index >= draws.length) throw new Error("drop chance sequence exhausted")
      return draws[index++]
    }
  }

  const killWithChance = (chanceDraw: number, systemOptions: SystemOptions = {}) => {
    const { system, onLootCollected } = createSystem({
      dropChance: scriptedChance([chanceDraw]),
      ...systemOptions,
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS)
    return { system, drops: readDrops(system), onLootCollected }
  }

  // Feature 013: the rule takes the stage (rarity bands); on stage 1 every rarity is common.
  // Feature 015: the "elite" source is removed; a mini-boss kill rolls no per-kill gear.
  const expectedRoll = (label: string, stageNumber = 1) =>
    rollGearDrop(createRng(deriveSeed(TEST_RUN_SEED, label)).next, stageNumber)

  it("drops a regular item below the 1% chance draw, rolled from the seed and index 0", () => {
    const { drops } = killWithChance(0.0099)

    expect(drops).toHaveLength(1)
    const roll = expectedRoll("gear:0")
    expect(drops[0].item.rarity).toBe("common")
    expect(drops[0].item.baseId).toBe(roll.baseId)
    expect(drops[0].x).toBe(10)
    expect(drops[0].y).toBe(20)
  })

  it("drops nothing from a regular enemy at a chance draw of exactly 1%", () => {
    const { drops, system } = killWithChance(0.01)

    expect(drops).toHaveLength(0)
    expect(system.getDropIndices()).toEqual({
      nextGearDropIndex: 0,
      nextStoneDropIndex: 0,
      nextPurityDropIndex: 0,
      nextScrollDropIndex: 0,
    })
  })

  // Feature 013 T008 (FR-011, FR-008): hard has its own per-kill chance, the rarity follows the stage.
  it("uses 1% x the hard factor for a regular kill on hard", () => {
    const regular = 0.01 * hardGearChanceFactor(1)
    expect(killWithChance(regular - 1e-9, { difficulty: "hard" }).drops).toHaveLength(1)
    expect(killWithChance(regular, { difficulty: "hard" }).drops).toHaveLength(0)
  })

  it("rolls the rarity of the drop with the stage's odds (rollGearDrop with the stage number)", () => {
    for (const stageNumber of [3, 20, 45]) {
      const { drops } = killWithChance(0, { stageNumber })
      const roll = expectedRoll("gear:0", stageNumber)
      expect(drops[0].item.rarity, `stage ${stageNumber}`).toBe(roll.rarity)
      expect(drops[0].item.baseId).toBe(roll.baseId)
    }
    expect(killWithChance(0, { stageNumber: 3 }).drops[0].item.rarity).toBe("common")
  })

  it("draws exactly once from the drop-chance stream per non-boss kill", () => {
    let draws = 0
    const counting: Rng = () => {
      draws++
      return 0.5
    }
    const { system } = createSystem({ dropChance: counting })
    system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS)
    system.tryDropFromEnemy(0, 0, "brute", DROP_TIME_MS)
    expect(draws).toBe(2)
  })

  // Feature 015 T018 (FR-022): the mini-boss ("elite") drops its small chest instead of a per-kill
  // gear or material roll, so none of the three drop streams moves and nothing spawns.
  it("rolls no per-kill drop for an elite (mini-boss) kill: no stream is advanced", () => {
    let draws = 0
    const counting: Rng = () => {
      draws++
      return 0
    }
    const { system } = createSystem({
      dropChance: counting,
      stoneDrops: counting,
      scrollDrops: counting,
    })

    system.tryDropFromEnemy(0, 0, "elite", DROP_TIME_MS)

    expect(draws).toBe(0)
    expect(system.countAlive()).toBe(0)
    expect(system.getDropIndices()).toEqual({
      nextGearDropIndex: 0,
      nextStoneDropIndex: 0,
      nextPurityDropIndex: 0,
      nextScrollDropIndex: 0,
    })
  })

  it('no longer has an "elite" drop kind or counter', () => {
    const { system } = createSystem()
    expect(system.getDropIndices()).not.toHaveProperty("nextEliteDropIndex")
  })

  it("keeps the same gear threshold and rarity whatever the material factor (FR-012)", () => {
    const atFull = killWithChance(0.0099, { materialFactor: 1, stageNumber: 20 })
    const atTenth = killWithChance(0.0099, { materialFactor: 0.1, stageNumber: 20 })
    expect(atTenth.drops).toHaveLength(1)
    expect(atTenth.drops[0].item.rarity).toBe(atFull.drops[0].item.rarity)
    expect(killWithChance(0.01, { materialFactor: 0.1, stageNumber: 20 }).drops).toHaveLength(0)
  })

  it("counts only successful drops", () => {
    const { system } = createSystem({ dropChance: scriptedChance([0, 0.9, 0]) })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)

    system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS) // drops: gear 0
    system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS) // no drop
    system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS) // drops: gear 1

    expect(system.getDropIndices()).toEqual({
      nextGearDropIndex: 2,
      nextStoneDropIndex: 0,
      nextPurityDropIndex: 0,
      nextScrollDropIndex: 0,
    })
  })

  it("rolls the k-th regular drop from the seed and k, also after a resume", () => {
    const { drops } = killWithChance(0, {
      initialDropIndices: { nextGearDropIndex: 7 },
    })

    expect(drops[0].item.baseId).toBe(expectedRoll("gear:7").baseId)
  })

  // Feature 008 T013 (FR-006): the item of a drop comes from the run seed and the drop index, never
  // from the drop-chance stream, so a helmet, gloves or boots drop is just a different base. The
  // system is base-agnostic, so this test guards it.
  it("drops a helmet, gloves or boots item with the slot and base stats of its catalog entry", () => {
    const newSlots = ["helmet", "gloves", "boots"]
    const SEARCH_LIMIT = 500
    let dropIndex = -1
    for (let index = 0; index < SEARCH_LIMIT && dropIndex < 0; index++) {
      const slot = getItemBase(expectedRoll("gear:" + index).baseId)?.slot
      if (slot !== undefined && newSlots.includes(slot)) dropIndex = index
    }
    expect(dropIndex, "a new-slot roll among the first " + SEARCH_LIMIT + " indices").toBeGreaterThanOrEqual(0)
    const roll = expectedRoll("gear:" + dropIndex)
    const base = getItemBase(roll.baseId)

    const { drops } = killWithChance(0, {
      initialDropIndices: { nextGearDropIndex: dropIndex },
    })

    expect(drops).toHaveLength(1)
    expect(newSlots).toContain(drops[0].item.slot)
    expect(drops[0].item.slot).toBe(base?.slot)
    expect(drops[0].item.baseId).toBe(roll.baseId)
    expect(drops[0].item.baseStats).toEqual(base?.baseStats)
  })
})

// Feature 007 T037: a drop carries its identity (kind, index, stageTimeMs) from the moment it drops, so
// the claim sent on pickup names the right drop (research R3, R6).
describe("GearDropSystem drop identity and claims", () => {
  const DROP_TIME_MS = 60_000
  const ALWAYS_DROP = (): number => 0

  const dropAndCollect = () => {
    const { system, onLootCollected, player } = createSystem({ dropChance: ALWAYS_DROP })
    vi.spyOn(Math, "random").mockReturnValue(0.5) // visual-only scatter
    player.container.x = 10
    player.container.y = 20
    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS)
    return { system, onLootCollected }
  }

  it("stores kind, index and stage time on each drop", () => {
    const { system } = createSystem({ dropChance: ALWAYS_DROP })
    vi.spyOn(Math, "random").mockReturnValue(0.5)

    system.tryDropFromEnemy(500, 500, "grunt", 3_000)
    system.tryDropFromEnemy(500, 500, "grunt", 5_000)

    expect(readDropIdentities(system)).toEqual([
      { dropKind: "gear", dropIndex: 0, stageTimeMs: 3_000 },
      { dropKind: "gear", dropIndex: 1, stageTimeMs: 5_000 },
    ])
  })

  it("claims a collected regular drop with its kind, index and drop stage time", () => {
    const { system, onLootCollected } = dropAndCollect()

    system.update(FRAME_MS)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected.mock.calls[0][0].claims).toEqual([
      { kind: "gear", index: 0, stageTimeMs: DROP_TIME_MS },
    ])
  })

  it("restores a saved drop with its identity and claims it the same way", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5) // no visual scatter
    const { system, onLootCollected } = createSystem()
    const item = buildItem()
    system.spawnDropFromSave(LOOT_COLLECT_RADIUS - 1, 0, item, {
      dropKind: "gear",
      dropIndex: 9,
      stageTimeMs: 12,
    })
    expect(readDropIdentities(system)).toEqual([{ dropKind: "gear", dropIndex: 9, stageTimeMs: 12 }])

    system.update(FRAME_MS)

    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "gear", index: 9, stageTimeMs: 12 }],
      items: [item],
      gold: 0,
      diamonds: 0,
    })
  })

  it("pulls a restored chest spill to the hero without the pickup radius, and emits no claim", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, player, onLootCollected } = createSystem()
    const item = buildItem()
    player.pickupRadius = 0
    system.spawnDropFromSave(1000, 0, item, SPILL_IDENTITY)

    for (let frame = 0; frame < MAX_FRAMES * 20 && onLootCollected.mock.calls.length === 0; frame++) {
      system.update(FRAME_MS)
    }

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected).toHaveBeenCalledWith({ claims: [], items: [item], gold: 0, diamonds: 0 })
  })

  it("pulls a landed chest spill to the hero without the pickup radius, and emits no claim", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, player, onLootCollected } = createSystem()
    const item = buildItem()
    player.pickupRadius = 0
    system.spawnSpilled(1000, 0, item, SPILL_IDENTITY)
    scene.tweens.__completeHeld()

    for (let frame = 0; frame < MAX_FRAMES * 20 && onLootCollected.mock.calls.length === 0; frame++) {
      system.update(FRAME_MS)
    }

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected).toHaveBeenCalledWith({ claims: [], items: [item], gold: 0, diamonds: 0 })
  })

  it("keeps the spill identity for the snapshot", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system } = createSystem()

    system.spawnSpilled(0, 0, buildItem(), SPILL_IDENTITY)

    expect(readDropIdentities(system)).toEqual([{ dropKind: "chestSpill", dropIndex: 4, stageTimeMs: 10 }])
  })

  it("collectAllNow claims every remaining gear drop but not a spill", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, onLootCollected } = createSystem({ dropChance: ALWAYS_DROP })
    system.tryDropFromEnemy(500, 500, "grunt", 2)
    system.tryDropFromEnemy(500, 500, "grunt", 3)
    system.spawnSpilled(0, 0, buildItem(), SPILL_IDENTITY)

    system.collectAllNow()

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    const report = onLootCollected.mock.calls[0][0]
    expect(report.claims).toEqual([
      { kind: "gear", index: 0, stageTimeMs: 2 },
      { kind: "gear", index: 1, stageTimeMs: 3 },
    ])
    expect(report.items).toHaveLength(3)
  })
})

describe("GearDropSystem debug drops (T053)", () => {
  it("gives an explicit-item drop the debug kind and leaves the regular counter alone", () => {
    const { system } = createSystem()

    system.spawnDebugItemAt(500, 500, buildItem(), 7)
    system.spawnNextRegularDropAt(500, 500, 7)

    expect(readDropIdentities(system)).toEqual([
      { dropKind: "debug", dropIndex: 0, stageTimeMs: 7 },
      { dropKind: "gear", dropIndex: 0, stageTimeMs: 7 },
    ])
    expect(system.getDropIndices().nextGearDropIndex).toBe(1)
  })

  it("reports a collected debug drop as a debug item with no claim", () => {
    const { system, onLootCollected } = createSystem()
    const item = buildItem()
    system.spawnDebugItemAt(60, 0, item, 3)

    for (let frame = 0; frame < MAX_FRAMES && onLootCollected.mock.calls.length === 0; frame++) {
      system.update(FRAME_MS)
    }

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [],
      items: [item],
      gold: 0,
      diamonds: 0,
      debugItems: [{ baseId: item.baseId, rarity: item.rarity }],
    })
  })

  it("collectAllNow reports debug items and claims only the regular drops", () => {
    const { system, onLootCollected } = createSystem()
    const debugItem = buildItem()
    system.spawnDebugItemAt(500, 500, debugItem, 3)
    system.spawnNextRegularDropAt(500, 500, 3)

    system.collectAllNow()

    const report = onLootCollected.mock.calls[0][0]
    expect(report.claims).toEqual([{ kind: "gear", index: 0, stageTimeMs: 3 }])
    expect(report.debugItems).toEqual([{ baseId: debugItem.baseId, rarity: debugItem.rarity }])
  })

  it("rolls a drop without an item from the seed as the next regular drop", () => {
    const { system } = createSystem()
    const expected = rollGearDrop(createRng(deriveSeed(TEST_RUN_SEED, "gear:0")).next, 1)

    system.spawnNextRegularDropAt(500, 500, 2)

    const [drop] = readDrops(system)
    expect({ baseId: drop.item.baseId, rarity: drop.item.rarity }).toEqual(expected)
  })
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
    expect(readStoneDrops(system).map((drop) => [drop.dropKind, drop.dropIndex, drop.stageTimeMs])).toEqual([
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
      expect.objectContaining({ material: "purityStone", dropKind: "purity", dropIndex: 5, stageTimeMs: 9 }),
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
    expect(onLootCollected.mock.calls[0][0].claims).toEqual([{ kind: "stone", index: 0, stageTimeMs: 2 }])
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
    expect(readScrollDrops(system)).toEqual([{ x: 10, y: 20, dropIndex: 0, stageTimeMs: DROP_TIME_MS }])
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
    expect(onLootCollected.mock.calls[0][0].claims).toEqual([{ kind: "scroll", index: 0, stageTimeMs: 2 }])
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
    system.forEachAliveScrollDrop((x, y, dropIndex, stageTimeMs) => found.push([dropIndex, x, y, stageTimeMs]))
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
    const chance = gearDropChance(false, "normal", 1)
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
    const gearChance = gearDropChance(false, "normal", 1)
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

  it("lands a drop scattered into a rock outside it (spawnDrop)", () => {
    // Random 0 scatters by -12 on both axes: (1040, 1000) is in the open, (1028, 988) is inside the
    // rock, so the push-out must run after the scatter.
    vi.spyOn(Math, "random").mockReturnValue(0)
    const { system } = createSystem()
    system.setObstacles(rockField())

    system.spawnDropFromSave(1040, 1000, buildItem(), {
      dropKind: "gear",
      dropIndex: 0,
      stageTimeMs: 0,
    })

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

    system.spawnSpilled(950, 1000, buildItem(), SPILL_IDENTITY)

    const [drop] = readDrops(system)
    expect(distanceToRock(drop)).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX - 0.01)
  })

  it("lets a spill whose landing point is in the open land there", () => {
    vi.spyOn(Math, "random").mockReturnValue(0)
    const { system } = createSystem()
    system.setObstacles(rockField())
    system.spawnSpilled(100, 100, buildItem(), SPILL_IDENTITY)
    const withField = readDrops(system)[0]

    const { system: plain } = createSystem()
    plain.spawnSpilled(100, 100, buildItem(), SPILL_IDENTITY)

    expect(withField).toMatchObject({ x: readDrops(plain)[0].x, y: readDrops(plain)[0].y })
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
    system.spawnSpilled(1004, 1003, buildItem(), SPILL_IDENTITY)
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
