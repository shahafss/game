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
import { nanoid } from "nanoid"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import { ITEM_CATALOG, getItemBase } from "@/data/items.catalog"
import type { Item } from "@/types/item"
import type * as Phaser from "phaser"
import { createRng, deriveSeed } from "@/data/rng"
import type { Rng } from "@/data/rng"
import { rollGearDrop, stoneDropChance } from "@/data/loot.rules"
import { TEST_RUN_SEED, makeTestRng } from "../../helpers/runRandomFixture"

const SPILL_IDENTITY = { dropKind: "chestSpill", dropIndex: 4, wave: 10 } as const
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
  stageNumber?: number
  initialDropIndices?: {
    nextGearDropIndex: number
    nextEliteDropIndex: number
    nextStoneDropIndex?: number
    nextPurityDropIndex?: number
  }
}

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
    stageNumber: systemOptions.stageNumber ?? 1,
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
  const found: Array<{ dropKind: string; dropIndex: number; wave: number }> = []
  system.forEachAliveDrop((_item, _x, _y, dropKind, dropIndex, wave) =>
    found.push({ dropKind, dropIndex, wave })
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
      claims: [{ kind: "gear", index: 0, wave: 1 }],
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
      claims: [{ kind: "gear", index: 0, wave: 1 }],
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
  const DROP_WAVE = 6

  const scriptedChance = (draws: number[]): Rng => {
    let index = 0
    return () => {
      if (index >= draws.length) throw new Error("drop chance sequence exhausted")
      return draws[index++]
    }
  }

  const killWithChance = (
    chanceDraw: number,
    isElite: boolean,
    systemOptions: SystemOptions = {}
  ) => {
    const { system, onLootCollected } = createSystem({
      dropChance: scriptedChance([chanceDraw]),
      ...systemOptions,
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    system.tryDropFromEnemy(10, 20, isElite ? "elite" : "grunt", DROP_WAVE)
    return { system, drops: readDrops(system), onLootCollected }
  }

  const expectedRoll = (label: string, isElite: boolean) =>
    rollGearDrop(createRng(deriveSeed(TEST_RUN_SEED, label)).next, isElite)

  it("drops a regular item below the 1% chance draw, rolled from the seed and index 0", () => {
    const { drops } = killWithChance(0.0099, false)

    expect(drops).toHaveLength(1)
    const roll = expectedRoll("gear:0", false)
    expect(drops[0].item.rarity).toBe("common")
    expect(drops[0].item.baseId).toBe(roll.baseId)
    expect(drops[0].x).toBe(10)
    expect(drops[0].y).toBe(20)
  })

  it("drops nothing from a regular enemy at a chance draw of exactly 1%", () => {
    const { drops, system } = killWithChance(0.01, false)

    expect(drops).toHaveLength(0)
    expect(system.getDropIndices()).toEqual({
      nextGearDropIndex: 0,
      nextEliteDropIndex: 0,
      nextStoneDropIndex: 0,
      nextPurityDropIndex: 0,
    })
  })

  it("drops an elite item below the 5% chance draw, rolled from the elite seed and index 0", () => {
    const { drops } = killWithChance(0.0499, true)

    expect(drops).toHaveLength(1)
    const roll = expectedRoll("elite:0", true)
    expect(drops[0].item.rarity).toBe(roll.rarity)
    expect(drops[0].item.baseId).toBe(roll.baseId)
  })

  it("drops nothing from an elite at a chance draw of exactly 5%", () => {
    const { drops } = killWithChance(0.05, true)

    expect(drops).toHaveLength(0)
  })

  it("uses the 5% elite chance, not the 1% regular chance, for an elite", () => {
    expect(killWithChance(0.03, true).drops).toHaveLength(1)
    expect(killWithChance(0.03, false).drops).toHaveLength(0)
  })

  it("counts regular and elite drops apart, and only successful drops", () => {
    const { system } = createSystem({ dropChance: scriptedChance([0, 0.9, 0, 0, 0]) })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)

    system.tryDropFromEnemy(0, 0, "grunt", DROP_WAVE) // drops: gear 0
    system.tryDropFromEnemy(0, 0, "grunt", DROP_WAVE) // no drop
    system.tryDropFromEnemy(0, 0, "elite", DROP_WAVE) // drops: elite 0
    system.tryDropFromEnemy(0, 0, "grunt", DROP_WAVE) // drops: gear 1
    system.tryDropFromEnemy(0, 0, "elite", DROP_WAVE) // drops: elite 1

    expect(system.getDropIndices()).toEqual({
      nextGearDropIndex: 2,
      nextEliteDropIndex: 2,
      nextStoneDropIndex: 0,
      nextPurityDropIndex: 0,
    })
  })

  it("rolls the k-th regular drop from the seed and k, also after a resume", () => {
    const { drops } = killWithChance(0, false, {
      initialDropIndices: { nextGearDropIndex: 7, nextEliteDropIndex: 3 },
    })

    expect(drops[0].item.baseId).toBe(expectedRoll("gear:7", false).baseId)
  })

  // Feature 008 T013 (FR-006): the item of a drop comes from the run seed and the drop index, never
  // from the drop-chance stream, so a helmet, gloves or boots drop is just a different base. The
  // system is base-agnostic, so this test guards it.
  it("drops a helmet, gloves or boots item with the slot and base stats of its catalog entry", () => {
    const newSlots = ["helmet", "gloves", "boots"]
    const SEARCH_LIMIT = 500
    let dropIndex = -1
    for (let index = 0; index < SEARCH_LIMIT && dropIndex < 0; index++) {
      const slot = getItemBase(expectedRoll("gear:" + index, false).baseId)?.slot
      if (slot !== undefined && newSlots.includes(slot)) dropIndex = index
    }
    expect(dropIndex, "a new-slot roll among the first " + SEARCH_LIMIT + " indices").toBeGreaterThanOrEqual(0)
    const roll = expectedRoll("gear:" + dropIndex, false)
    const base = getItemBase(roll.baseId)

    const { drops } = killWithChance(0, false, {
      initialDropIndices: { nextGearDropIndex: dropIndex, nextEliteDropIndex: 0 },
    })

    expect(drops).toHaveLength(1)
    expect(newSlots).toContain(drops[0].item.slot)
    expect(drops[0].item.slot).toBe(base?.slot)
    expect(drops[0].item.baseId).toBe(roll.baseId)
    expect(drops[0].item.baseStats).toEqual(base?.baseStats)
  })

  it("rolls the k-th elite drop from the elite seed and k, also after a resume", () => {
    const { drops, system } = killWithChance(0, true, {
      initialDropIndices: { nextGearDropIndex: 7, nextEliteDropIndex: 3 },
    })

    const roll = expectedRoll("elite:3", true)
    expect(drops[0].item.baseId).toBe(roll.baseId)
    expect(drops[0].item.rarity).toBe(roll.rarity)
    expect(system.getDropIndices()).toEqual({
      nextGearDropIndex: 7,
      nextEliteDropIndex: 4,
      nextStoneDropIndex: 0,
      nextPurityDropIndex: 0,
    })
  })
})

// Feature 007 T037: a drop carries its identity (kind, index, wave) from the moment it drops, so
// the claim sent on pickup names the right drop (research R3, R6).
describe("GearDropSystem drop identity and claims", () => {
  const DROP_WAVE = 6
  const ALWAYS_DROP = (): number => 0

  const dropAndCollect = (isElite: boolean) => {
    const { system, onLootCollected, player } = createSystem({ dropChance: ALWAYS_DROP })
    vi.spyOn(Math, "random").mockReturnValue(0.5) // visual-only scatter
    player.container.x = 10
    player.container.y = 20
    system.tryDropFromEnemy(10, 20, isElite ? "elite" : "grunt", DROP_WAVE)
    return { system, onLootCollected }
  }

  it("stores kind, index and wave on a regular and an elite drop, counted apart", () => {
    const { system } = createSystem({ dropChance: ALWAYS_DROP })
    vi.spyOn(Math, "random").mockReturnValue(0.5)

    system.tryDropFromEnemy(500, 500, "grunt", 3)
    system.tryDropFromEnemy(500, 500, "elite", 4)
    system.tryDropFromEnemy(500, 500, "grunt", 5)

    expect(readDropIdentities(system)).toEqual([
      { dropKind: "gear", dropIndex: 0, wave: 3 },
      { dropKind: "elite", dropIndex: 0, wave: 4 },
      { dropKind: "gear", dropIndex: 1, wave: 5 },
    ])
  })

  it("claims a collected regular drop with its kind, index and drop wave", () => {
    const { system, onLootCollected } = dropAndCollect(false)

    system.update(FRAME_MS)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected.mock.calls[0][0].claims).toEqual([
      { kind: "gear", index: 0, wave: DROP_WAVE },
    ])
  })

  it("claims a collected elite drop as kind elite", () => {
    const { system, onLootCollected } = dropAndCollect(true)

    system.update(FRAME_MS)

    expect(onLootCollected.mock.calls[0][0].claims).toEqual([
      { kind: "elite", index: 0, wave: DROP_WAVE },
    ])
  })

  it("restores a saved drop with its identity and claims it the same way", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5) // no visual scatter
    const { system, onLootCollected } = createSystem()
    const item = buildItem()
    system.spawnDropFromSave(LOOT_COLLECT_RADIUS - 1, 0, item, {
      dropKind: "elite",
      dropIndex: 9,
      wave: 12,
    })
    expect(readDropIdentities(system)).toEqual([{ dropKind: "elite", dropIndex: 9, wave: 12 }])

    system.update(FRAME_MS)

    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "elite", index: 9, wave: 12 }],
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

    expect(readDropIdentities(system)).toEqual([{ dropKind: "chestSpill", dropIndex: 4, wave: 10 }])
  })

  it("collectAllNow claims every remaining gear and elite drop but not a spill", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, onLootCollected } = createSystem({ dropChance: ALWAYS_DROP })
    system.tryDropFromEnemy(500, 500, "grunt", 2)
    system.tryDropFromEnemy(500, 500, "elite", 3)
    system.spawnSpilled(0, 0, buildItem(), SPILL_IDENTITY)

    system.collectAllNow()

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    const report = onLootCollected.mock.calls[0][0]
    expect(report.claims).toEqual([
      { kind: "gear", index: 0, wave: 2 },
      { kind: "elite", index: 0, wave: 3 },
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
      { dropKind: "debug", dropIndex: 0, wave: 7 },
      { dropKind: "gear", dropIndex: 0, wave: 7 },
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
    expect(report.claims).toEqual([{ kind: "gear", index: 0, wave: 3 }])
    expect(report.debugItems).toEqual([{ baseId: debugItem.baseId, rarity: debugItem.rarity }])
  })

  it("rolls a drop without an item from the seed as the next regular drop", () => {
    const { system } = createSystem()
    const expected = rollGearDrop(createRng(deriveSeed(TEST_RUN_SEED, "gear:0")).next, false)

    system.spawnNextRegularDropAt(500, 500, 2)

    const [drop] = readDrops(system)
    expect({ baseId: drop.item.baseId, rarity: drop.item.rarity }).toEqual(expected)
  })
})

// Feature 011 T017 (research R6, R13): stones from enemies. Every non-boss kill draws twice from the
// run's stoneDrops stream (the stone, then the Purity Stone), whatever the outcome, and never from
// the gear drop-chance stream.
describe("GearDropSystem stone drops (feature 011)", () => {
  const SCATTER_NONE = 0.5
  const DROP_WAVE = 6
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
      wave: number
    }> = []
    system.forEachAliveStoneDrop((material, x, y, dropKind, dropIndex, wave) =>
      found.push({ material, x, y, dropKind, dropIndex, wave })
    )
    return found
  }

  it("draws exactly twice from stoneDrops per kill, whatever the outcome, and once from dropChance", () => {
    const stoneDrops = scripted([MISS, MISS, HIT, MISS, MISS, HIT, HIT, HIT])
    const dropChance = scripted([0.9, 0.9, 0.9, 0.9])
    const { system } = createSystem({ stoneDrops, dropChance })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)

    system.tryDropFromEnemy(0, 0, "grunt", DROP_WAVE)
    system.tryDropFromEnemy(0, 0, "brute", DROP_WAVE)
    system.tryDropFromEnemy(0, 0, "runner", DROP_WAVE)
    system.tryDropFromEnemy(0, 0, "elite", DROP_WAVE)

    expect(stoneDrops.draws).toHaveLength(8)
    expect(dropChance.draws).toHaveLength(4)
  })

  it("never draws from dropChance for stones: the gear drops of a seed are the same whatever the stone draws", () => {
    const run = (stoneValues: number[]) => {
      const { system } = createSystem({
        dropChance: scripted([0, 0.9, 0]),
        stoneDrops: scripted(stoneValues),
      })
      vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
      system.tryDropFromEnemy(0, 0, "grunt", DROP_WAVE)
      system.tryDropFromEnemy(0, 0, "grunt", DROP_WAVE)
      system.tryDropFromEnemy(0, 0, "elite", DROP_WAVE)
      return {
        gear: readDrops(system).map((drop) => drop.item.baseId),
        identities: readDropIdentities(system),
      }
    }

    const allMiss = run([MISS, MISS, MISS, MISS, MISS, MISS])
    const allHit = run([HIT, HIT, HIT, HIT, HIT, HIT])

    expect(allHit).toEqual(allMiss)
    expect(allMiss.identities).toEqual([
      { dropKind: "gear", dropIndex: 0, wave: DROP_WAVE },
      { dropKind: "elite", dropIndex: 0, wave: DROP_WAVE },
    ])
  })

  it("spawns a stone drop, with no item, when the first draw is below the archetype's chance", () => {
    const { system } = createSystem({
      dropChance: scripted([0.9]),
      stoneDrops: scripted([HIT, MISS]),
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)

    system.tryDropFromEnemy(10, 20, "grunt", DROP_WAVE)

    expect(readDrops(system)).toHaveLength(0)
    expect(readStoneDrops(system)).toEqual([
      {
        material: "enhancementStone",
        x: 10,
        y: 20,
        dropKind: "stone",
        dropIndex: 0,
        wave: DROP_WAVE,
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

    system.tryDropFromEnemy(10, 20, "grunt", DROP_WAVE)
    expect(readStoneDrops(system).map((drop) => [drop.dropKind, drop.dropIndex])).toEqual([
      ["purity", 0],
    ])

    system.tryDropFromEnemy(10, 20, "grunt", 7)
    expect(readStoneDrops(system).map((drop) => [drop.dropKind, drop.dropIndex, drop.wave])).toEqual([
      ["purity", 0, DROP_WAVE],
      ["stone", 0, 7],
      ["purity", 1, 7],
    ])
    expect(system.getDropIndices()).toMatchObject({ nextStoneDropIndex: 1, nextPurityDropIndex: 2 })
  })

  it("compares the draws with the chance of the enemy's archetype, wave and stage", () => {
    const grunt = stoneDropChance("grunt", DROP_WAVE, 3)
    const elite = stoneDropChance("elite", DROP_WAVE, 3)
    const between = (grunt + elite) / 2
    const { system } = createSystem({
      dropChance: scripted([0.9, 0.9]),
      stoneDrops: scripted([between, MISS, between, MISS]),
      stageNumber: 3,
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)

    system.tryDropFromEnemy(0, 0, "grunt", DROP_WAVE)
    expect(readStoneDrops(system)).toHaveLength(0)

    system.tryDropFromEnemy(0, 0, "elite", DROP_WAVE)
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
    system.tryDropFromEnemy(10, 20, "grunt", DROP_WAVE)

    system.update(FRAME_MS)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "stone", index: 0, wave: DROP_WAVE }],
      items: [],
      gold: 0,
      diamonds: 0,
      enhancementStones: 1,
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
    system.tryDropFromEnemy(10, 20, "grunt", DROP_WAVE)

    system.update(FRAME_MS)

    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "purity", index: 0, wave: DROP_WAVE }],
      items: [],
      gold: 0,
      diamonds: 0,
      purityStones: 1,
    })
    expect(readStoneDrops(system)).toHaveLength(0)
  })

  it("pulls a stone with the pickup magnet like gear: only inside the radius", () => {
    const { system, onLootCollected } = createSystem({
      dropChance: scripted([0.9]),
      stoneDrops: scripted([HIT, MISS]),
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    system.tryDropFromEnemy(300, 0, "grunt", DROP_WAVE)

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
        nextEliteDropIndex: 0,
        nextStoneDropIndex: 3,
        nextPurityDropIndex: 1,
      },
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)

    system.tryDropFromEnemy(0, 0, "grunt", DROP_WAVE)

    expect(readStoneDrops(system).map((drop) => [drop.dropKind, drop.dropIndex])).toEqual([
      ["stone", 3],
      ["purity", 1],
    ])
    expect(system.getDropIndices()).toEqual({
      nextGearDropIndex: 0,
      nextEliteDropIndex: 0,
      nextStoneDropIndex: 4,
      nextPurityDropIndex: 2,
    })
  })

  it("restores a saved stone drop with its identity and claims it the same way", () => {
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    const { system, onLootCollected } = createSystem()

    system.spawnStoneDropFromSave(LOOT_COLLECT_RADIUS - 1, 0, {
      dropKind: "purity",
      dropIndex: 5,
      wave: 9,
    })
    expect(readStoneDrops(system)).toEqual([
      expect.objectContaining({ material: "purityStone", dropKind: "purity", dropIndex: 5, wave: 9 }),
    ])
    // A restore does not move the counters: they come from the snapshot.
    expect(system.getDropIndices().nextPurityDropIndex).toBe(0)

    system.update(FRAME_MS)

    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "purity", index: 5, wave: 9 }],
      items: [],
      gold: 0,
      diamonds: 0,
      purityStones: 1,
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
      { kind: "gear", index: 0, wave: 2 },
      { kind: "stone", index: 0, wave: 3 },
      { kind: "purity", index: 0, wave: 3 },
    ])
    expect(report.items).toHaveLength(1)
    expect(report.enhancementStones).toBe(1)
    expect(report.purityStones).toBe(1)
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
      claims: [{ kind: "stone", index: 0, wave: 2 }],
      items: [],
      gold: 0,
      diamonds: 0,
      enhancementStones: 1,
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
    expect(onLootCollected.mock.calls[0][0].claims).toEqual([{ kind: "stone", index: 0, wave: 2 }])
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
      claims: [{ kind: "stone", index: 0, wave: 4 }],
      enhancementStones: 1,
    })
  })
})
