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
import { createItem } from "@/data/itemFactory"
import { ITEM_CATALOG } from "@/data/items.catalog"
import type { Item } from "@/types/item"
import type * as Phaser from "phaser"

const WORLD_MIN = -2000
const WORLD_MAX = 2000
const FRAME_MS = 16
const MAX_FRAMES = 200
const DROP_POOL_CAPACITY = 60

interface MutablePlayer {
  container: { x: number; y: number }
  pickupRadius: number
}

const buildItem = (): Item => createItem({ baseId: Object.keys(ITEM_CATALOG)[0], rarity: "common" })

const createSystem = () => {
  const scene = createSceneStub({ holdTweens: true })
  const player: MutablePlayer = { container: { x: 0, y: 0 }, pickupRadius: 80 }
  const onLootCollected = vi.fn()
  const system = new GearDropSystem(scene as unknown as Phaser.Scene, {
    player,
    worldMin: WORLD_MIN,
    worldMax: WORLD_MAX,
    onLootCollected,
  })
  return { scene, player, onLootCollected, system }
}

const readDrops = (system: GearDropSystem): Array<{ item: Item; x: number; y: number }> => {
  const found: Array<{ item: Item; x: number; y: number }> = []
  system.forEachAliveDrop((item, x, y) => found.push({ item, x, y }))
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
    const item = buildItem()
    system.spawnDropAt(60, 0, item)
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
    expect(onLootCollected).toHaveBeenCalledWith({ items: [item], gold: 0, diamonds: 0 })
    expect(aliveWhenReported).toEqual([0])
    runFrames(system, 10)
    expect(onLootCollected).toHaveBeenCalledTimes(1)
  })

  it("collects within LOOT_COLLECT_RADIUS of the hero", () => {
    const { system, onLootCollected } = createSystem()
    system.spawnDropAt(LOOT_COLLECT_RADIUS - 1, 0, buildItem())

    system.update(FRAME_MS)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
  })

  it("leaves a drop outside the radius, and pulls it once the radius grows (FR-022)", () => {
    const { system, player, onLootCollected } = createSystem()
    system.spawnDropAt(150, 0, buildItem())

    runFrames(system, 50)
    expect(readDrops(system)[0].x).toBe(150)
    expect(onLootCollected).not.toHaveBeenCalled()

    player.pickupRadius = 200
    system.update(FRAME_MS)

    expect(readDrops(system)[0].x).toBeLessThan(150)
  })

  it("keeps homing after the hero moves out of range, and keeps reporting the drop (FR-024)", () => {
    const { system, player, onLootCollected } = createSystem()
    system.spawnDropAt(60, 0, buildItem())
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

    const spawned = system.spawnSpilled(100, 100, buildItem())

    expect(spawned).toBe(true)
    const [drop] = readDrops(system)
    const distance = Math.hypot(drop.x - 100, drop.y - 100)
    expect(distance).toBeGreaterThanOrEqual(CHEST_SPILL_MIN_DISTANCE - 0.001)
    expect(distance).toBeLessThanOrEqual(CHEST_SPILL_MAX_DISTANCE + 0.001)
  })

  it("clamps the landing point to the world bounds", () => {
    vi.spyOn(Math, "random").mockReturnValue(0)
    const { system } = createSystem()

    system.spawnSpilled(WORLD_MAX - 5, 0, buildItem())

    expect(readDrops(system)[0].x).toBe(WORLD_MAX)
  })

  it("cannot be pulled while spilling, then grounds and is pulled when in range", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, player, onLootCollected } = createSystem()
    system.spawnSpilled(0, 0, buildItem())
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
    system.spawnSpilled(0, 0, buildItem())
    player.container.x = 1000
    scene.tweens.__completeHeld()

    runFrames(system, 20)

    expect(onLootCollected).not.toHaveBeenCalled()
    expect(readDrops(system)).toHaveLength(1)
  })

  it("refuses to spawn once the 60-drop pool is full", () => {
    const { system } = createSystem()
    for (let count = 0; count < DROP_POOL_CAPACITY; count++) {
      system.spawnDropAt(500 + count, 500, buildItem())
    }

    expect(system.spawnSpilled(0, 0, buildItem())).toBe(false)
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
    system.spawnDropAt(60, 0, buildItem())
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
    system.spawnDropAt(1000, 0, buildItem())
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
    system.spawnDropAt(150, 0, buildItem())
    system.startVictoryPull()

    system.update(FRAME_MS)

    const [drop] = readDrops(system)
    expect(150 - drop.x).toBeGreaterThanOrEqual((LOOT_MAGNET_SPEED * FRAME_MS) / 1000 - 0.001)
    expect(onLootCollected).not.toHaveBeenCalled()
  })

  it("credits a drop 3000 px away exactly once within the target time plus one frame", () => {
    const { system, onLootCollected } = createSystem()
    const longFrameMs = 33
    system.spawnDropAt(3000, 0, buildItem())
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
    system.spawnSpilled(0, 0, buildItem())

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
    const grounded = buildItem()
    const spilling = buildItem()
    system.spawnDropAt(500, 500, grounded)
    system.spawnSpilled(0, 0, spilling)
    const aliveWhenReported: number[] = []
    onLootCollected.mockImplementation(() => aliveWhenReported.push(readDrops(system).length))

    system.collectAllNow()

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected).toHaveBeenCalledWith({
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
    system.spawnDropAt(500, 500, buildItem())
    system.spawnDropAt(60, 0, buildItem())
    system.spawnSpilled(1000, 1000, buildItem())
    system.update(FRAME_MS)
    expect(system.countAlive()).toBe(3)

    runFrames(system, MAX_FRAMES)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    // The collected drop's flash tween is held, so it is alive in the pool but not counted.
    expect(system.countAlive()).toBe(2)
  })
})
