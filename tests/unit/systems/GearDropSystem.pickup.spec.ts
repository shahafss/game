import { afterEach, describe, expect, it, vi } from "vitest"
import type { GearDropSystem } from "@/game/systems/GearDropSystem"
import {
  CHEST_SPILL_MAX_DISTANCE,
  CHEST_SPILL_MIN_DISTANCE,
  LOOT_COLLECT_RADIUS,
  LOOT_MAGNET_SPEED,
  VICTORY_PULL_TARGET_MS,
} from "@/data/loot.config"
import { createRng, deriveSeed } from "@/data/rng"
import { rollGearDrop } from "@/data/loot.rules"
import { TEST_RUN_SEED } from "../../helpers/runRandomFixture"
import {
  CHEST_PIECE_IDENTITY,
  WORLD_MAX,
  FRAME_MS,
  MAX_FRAMES,
  DROP_POOL_CAPACITY,
  buildItem,
  createSystem,
  gearPiece,
  readDrops,
  readDropIdentities,
  readPool,
  runFrames,
} from "./helpers/gearDropSystemHarness"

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

// Feature 037: a chest spills chest pieces (`spawnChestPiece` replaced the visual-only spill); the
// gear iterator skips them, so they are read from the pool.
describe("GearDropSystem spill", () => {
  it("lands the drop within the spill distance range of the chest", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system } = createSystem()

    const spawned = system.spawnChestPiece(100, 100, gearPiece(buildItem()), CHEST_PIECE_IDENTITY)

    expect(spawned).toBe(true)
    const [drop] = readPool(system)
    const distance = Math.hypot(drop.x - 100, drop.y - 100)
    expect(distance).toBeGreaterThanOrEqual(CHEST_SPILL_MIN_DISTANCE - 0.001)
    expect(distance).toBeLessThanOrEqual(CHEST_SPILL_MAX_DISTANCE + 0.001)
  })

  it("clamps the landing point to the world bounds", () => {
    vi.spyOn(Math, "random").mockReturnValue(0)
    const { system } = createSystem()

    system.spawnChestPiece(WORLD_MAX - 5, 0, gearPiece(buildItem()), CHEST_PIECE_IDENTITY)

    expect(readPool(system)[0].x).toBe(WORLD_MAX)
  })

  it("cannot be pulled while spilling, then grounds and is pulled when in range", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, player, onLootCollected } = createSystem()
    system.spawnChestPiece(0, 0, gearPiece(buildItem()), CHEST_PIECE_IDENTITY)
    const landing = readPool(system)[0]
    player.container.x = landing.x
    player.container.y = landing.y

    runFrames(system, 5)
    expect(readPool(system)[0]).toMatchObject({ x: landing.x, y: landing.y })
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
    system.spawnChestPiece(0, 0, gearPiece(buildItem()), CHEST_PIECE_IDENTITY)
    player.container.x = 1000
    scene.tweens.__completeHeld()

    runFrames(system, 20)

    expect(onLootCollected).not.toHaveBeenCalled()
    expect(readPool(system)).toHaveLength(1)
  })

  it("refuses to spawn once the 60-drop pool is full", () => {
    const { system } = createSystem()
    for (let count = 0; count < DROP_POOL_CAPACITY; count++) {
      system.spawnDebugItemAt(500 + count, 500, buildItem())
    }

    expect(system.spawnChestPiece(0, 0, gearPiece(buildItem()), CHEST_PIECE_IDENTITY)).toBe(false)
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
    system.spawnChestPiece(0, 0, gearPiece(buildItem()), CHEST_PIECE_IDENTITY)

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
    system.spawnChestPiece(0, 0, gearPiece(spilling), CHEST_PIECE_IDENTITY)
    const aliveWhenReported: number[] = []
    onLootCollected.mockImplementation(() => aliveWhenReported.push(readPool(system).length))

    system.collectAllNow()

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    // Feature 037: the chest piece is claimed with its piece (before, a spill had no claim).
    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [
        { kind: "gear", index: 0, stageTimeMs: 1 },
        { kind: "chest", index: 4, piece: 0, stageTimeMs: 10 },
      ],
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
    system.spawnChestPiece(1000, 1000, gearPiece(buildItem()), CHEST_PIECE_IDENTITY)
    system.update(FRAME_MS)
    expect(system.countAlive()).toBe(3)

    runFrames(system, MAX_FRAMES)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    // The collected drop's flash tween is held, so it is alive in the pool but not counted.
    expect(system.countAlive()).toBe(2)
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
    expect({ baseId: drop.item.baseId, rarity: drop.item.rarity, level: drop.item.level }).toEqual(
      expected
    )
  })
})

// Feature 043 (T006): the heal placement keeps clear of the drops through this read-only accessor.
describe("GearDropSystem.writeDropPoints (feature 043)", () => {
  it("appends the drops on the ground after `count` points and stops at the buffer end", () => {
    const { system } = createSystem()
    system.spawnNextRegularDropAt(60, 0, 1)
    system.spawnNextRegularDropAt(-80, 30, 2)
    const out = new Float32Array(8)

    expect(system.writeDropPoints(out, 1)).toBe(3)
    expect(Array.from(out.slice(2, 6))).toEqual([60, 0, -80, 30])
    expect(system.writeDropPoints(new Float32Array(4), 1)).toBe(2)
  })
})
