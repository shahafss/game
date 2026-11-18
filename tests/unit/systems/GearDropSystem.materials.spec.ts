import { afterEach, describe, expect, it, vi } from "vitest"
import type { GearDropSystem } from "@/game/systems/GearDropSystem"
import { GearDrop } from "@/game/entities/GearDrop"
import { LOOT_CULL_MARGIN_PX } from "@/data/groundLoot.config"
import type { Rng } from "@/data/rng"
import { scrollRankOfDrop } from "@/data/materialDrops.rules"
import { TEST_RUN_SEED } from "../../helpers/runRandomFixture"
import {
  CHEST_PIECE_IDENTITY,
  FRAME_MS,
  MAX_FRAMES,
  DROP_POOL_CAPACITY,
  buildItem,
  createSystem,
  gearPiece,
  runFrames,
} from "./helpers/gearDropSystemHarness"

afterEach(() => {
  vi.restoreAllMocks()
})

// Feature 025 T016 (FR-010, FR-012; research R8): every drop is spawned holding its material, a
// scroll's rank known from the start.
describe("GearDropSystem spawns drops holding their material (feature 025)", () => {
  const HIT = 0
  const scatterNone = () => vi.spyOn(Math, "random").mockReturnValue(0.5)
  const spawnSpy = () => vi.spyOn(GearDrop.prototype, "spawn")
  const scriptedStream = (values: number[]): Rng => {
    let drawn = 0
    return (() => values[drawn++]) as Rng
  }
  const materialsSpawned = (spy: ReturnType<typeof spawnSpy>) =>
    spy.mock.calls.map((call) => call[4])

  it("passes null for an item drop", () => {
    scatterNone()
    const spy = spawnSpy()
    const { system } = createSystem()
    system.spawnNextRegularDropAt(100, 100, 1)
    system.spawnDebugItemAt(100, 100, buildItem())
    system.spawnDropFromSave(100, 100, buildItem(), {
      dropKind: "gear",
      dropIndex: 7,
      stageTimeMs: 1,
    })
    system.spawnChestPiece(100, 100, gearPiece(buildItem()), CHEST_PIECE_IDENTITY)
    expect(materialsSpawned(spy)).toEqual([null, null, null, null])
  })

  it("gives a kill's stone, Purity Stone and scroll their materials", () => {
    scatterNone()
    const spy = spawnSpy()
    const { system } = createSystem({
      dropChance: scriptedStream([0.99]),
      stoneDrops: scriptedStream([HIT, HIT]),
      scrollDrops: scriptedStream([HIT]),
      stageNumber: 10,
    })
    system.tryDropFromEnemy(0, 0, "grunt", 60_000)
    expect(materialsSpawned(spy)).toEqual([
      "enhancement_stone",
      "purity_stone",
      `scroll_${scrollRankOfDrop(TEST_RUN_SEED, 0, 10)}`,
    ])
  })

  it("gives restored drops their materials, a scroll's rank from its index", () => {
    scatterNone()
    const spy = spawnSpy()
    const { system } = createSystem({ stageNumber: 25 })
    system.spawnStoneDropFromSave(0, 0, { dropKind: "stone", dropIndex: 1, stageTimeMs: 1 })
    system.spawnStoneDropFromSave(0, 0, { dropKind: "purity", dropIndex: 2, stageTimeMs: 1 })
    system.spawnScrollDropFromSave(0, 0, { dropKind: "scroll", dropIndex: 9, stageTimeMs: 1 })
    expect(materialsSpawned(spy)).toEqual([
      "enhancement_stone",
      "purity_stone",
      `scroll_${scrollRankOfDrop(TEST_RUN_SEED, 9, 25)}`,
    ])
  })

  it("gives the dev hooks' stone, Purity Stone and scroll their materials", () => {
    scatterNone()
    const spy = spawnSpy()
    const { system } = createSystem({ stageNumber: 50 })
    system.spawnNextStoneDropAt(0, 0, "stone", 1)
    system.spawnNextStoneDropAt(0, 0, "purity", 1)
    system.spawnNextScrollDropAt(0, 0, 1)
    expect(materialsSpawned(spy)).toEqual([
      "enhancement_stone",
      "purity_stone",
      `scroll_${scrollRankOfDrop(TEST_RUN_SEED, 0, 50)}`,
    ])
  })
})

describe("GearDropSystem pickup of a drop holding its material (feature 025, T017)", () => {
  const HIT = 0
  const MISS = 0.99
  const scripted = (values: number[]): Rng => {
    let drawn = 0
    return (() => values[drawn++]) as Rng
  }

  it("reports the stored material of a pickup, not a freshly drawn one", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, onLootCollected } = createSystem({
      dropChance: scripted([MISS]),
      stoneDrops: scripted([MISS, MISS]),
      scrollDrops: scripted([HIT]),
    })
    system.tryDropFromEnemy(500, 0, "grunt", 7)
    const scrollDrop = system.drops.find((drop) => drop.alive)
    if (scrollDrop === undefined) throw new Error("expected a scroll drop")
    scrollDrop.material = "scroll_highest"

    system.startVictoryPull()
    runFrames(system, MAX_FRAMES)

    expect(onLootCollected.mock.calls[0][0].materials).toEqual({ scroll_highest: 1 })
    expect(onLootCollected.mock.calls[0][0].claims).toEqual([
      { kind: "scroll", index: 0, stageTimeMs: 7 },
    ])
  })

  it("shows the rank it later reports, for 50 scroll drops", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    for (let dropIndex = 0; dropIndex < 50; dropIndex++) {
      const { system, onLootCollected } = createSystem({
        dropChance: scripted([MISS]),
        stoneDrops: scripted([MISS, MISS]),
        scrollDrops: scripted([HIT]),
        stageNumber: 25,
        initialDropIndices: { nextGearDropIndex: 0, nextScrollDropIndex: dropIndex },
      })
      system.tryDropFromEnemy(10, 0, "grunt", 3)
      const shown = system.drops.find((drop) => drop.alive)?.material
      system.update(FRAME_MS)
      expect(onLootCollected.mock.calls[0][0].materials).toEqual({ [shown as string]: 1 })
      expect(onLootCollected.mock.calls[0][0].claims).toEqual([
        { kind: "scroll", index: dropIndex, stageTimeMs: 3 },
      ])
    }
  })

  it("restores a scroll and spawns the dev scroll with the rank of their index", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system } = createSystem({ stageNumber: 40 })
    system.spawnScrollDropFromSave(0, 0, { dropKind: "scroll", dropIndex: 12, stageTimeMs: 1 })
    system.spawnNextScrollDropAt(5, 5, 1)
    const materials = system.drops.filter((drop) => drop.alive).map((drop) => drop.material)
    expect(materials).toEqual([
      `scroll_${scrollRankOfDrop(TEST_RUN_SEED, 12, 40)}`,
      `scroll_${scrollRankOfDrop(TEST_RUN_SEED, 0, 40)}`,
    ])
  })
})

describe("GearDropSystem off-screen culling (feature 025, T017; R7)", () => {
  // The view is 800 x 600 at the origin; the hero stays at the origin, far from the test drops.
  const placeView = (view: {
    worldView: { x: number; y: number; width: number; height: number }
  }) => {
    view.worldView.x = 0
    view.worldView.y = 0
    view.worldView.width = 800
    view.worldView.height = 600
  }
  const setup = () => {
    const created = createSystem()
    placeView(created.view)
    created.player.container.x = 400
    created.player.container.y = 300
    created.player.pickupRadius = 10
    return created
  }
  const spawnAt = (system: GearDropSystem, x: number, y: number) => {
    system.spawnDebugItemAt(x, y, buildItem())
    const drop = system.drops.filter((candidate) => candidate.alive).at(-1)
    if (drop === undefined) throw new Error("expected a spawned drop")
    return drop
  }

  it("hides a grounded drop further than the margin outside the view, on each side", () => {
    const { system } = setup()
    const far = LOOT_CULL_MARGIN_PX + 1
    const drops = [
      spawnAt(system, -far, 300),
      spawnAt(system, 800 + far, 300),
      spawnAt(system, 400, -far),
      spawnAt(system, 400, 600 + far),
    ]
    system.update(FRAME_MS)
    for (const drop of drops) expect(drop.sprite.visible).toBe(false)
  })

  it("keeps a drop within the margin visible", () => {
    const { system } = setup()
    const near = spawnAt(system, -LOOT_CULL_MARGIN_PX, 300)
    const inside = spawnAt(system, 100, 100)
    system.update(FRAME_MS)
    expect(near.sprite.visible).toBe(true)
    expect(inside.sprite.visible).toBe(true)
  })

  it("shows a hidden drop again when the view comes back to it", () => {
    const { system, view } = setup()
    const drop = spawnAt(system, 2000, 300)
    system.update(FRAME_MS)
    expect(drop.sprite.visible).toBe(false)
    view.worldView.x = 1500
    system.update(FRAME_MS)
    expect(drop.sprite.visible).toBe(true)
  })

  it("never hides a pulled drop", () => {
    const { system, player } = setup()
    player.pickupRadius = 5000
    const drop = spawnAt(system, 2000, 300)
    system.update(FRAME_MS)
    expect(drop.state).toBe("pulled")
    expect(drop.sprite.visible).toBe(true)
  })

  it("shows a hidden drop on the next update after it enters the magnet", () => {
    const { system, player } = setup()
    const drop = spawnAt(system, 2000, 300)
    system.update(FRAME_MS)
    expect(drop.sprite.visible).toBe(false)
    player.pickupRadius = 5000
    system.update(FRAME_MS)
    expect(drop.state).toBe("pulled")
    expect(drop.sprite.visible).toBe(true)
  })

  it("shows a hidden drop on the next update after the victory pull started", () => {
    const { system } = setup()
    const drop = spawnAt(system, 2000, 300)
    system.update(FRAME_MS)
    expect(drop.sprite.visible).toBe(false)
    system.startVictoryPull()
    system.update(FRAME_MS)
    expect(drop.state).toBe("victoryPulled")
    expect(drop.sprite.visible).toBe(true)
  })

  it("allocates nothing and calls setVisible only when the visibility changes", () => {
    const { scene, system, view } = setup()
    // Three drops on screen, three far away to the right (hidden until the view moves over them).
    const nearDrops = [
      spawnAt(system, 100, 100),
      spawnAt(system, 200, 200),
      spawnAt(system, 300, 300),
    ]
    const farDrops = [
      spawnAt(system, 3000, 100),
      spawnAt(system, 3100, 200),
      spawnAt(system, 3200, 300),
    ]
    const dropSprites = [...nearDrops, ...farDrops].map((drop) => drop.sprite)

    const surfaces = { add: scene.add, make: scene.make }
    const countCreations = () => {
      const counts: Record<string, number> = {}
      for (const [surfaceName, surface] of Object.entries(surfaces)) {
        for (const [methodName, method] of Object.entries(surface)) {
          counts[`${surfaceName}.${methodName}`] = (
            method as ReturnType<typeof vi.fn>
          ).mock.calls.length
        }
      }
      counts["tweens.add"] = scene.tweens.add.mock.calls.length
      return counts
    }
    const setVisibleCalls = () =>
      dropSprites.reduce(
        (total, sprite) =>
          total + (sprite.setVisible as ReturnType<typeof vi.fn>).mock.calls.length,
        0
      )

    system.update(FRAME_MS)
    const creationsBefore = countCreations()
    expect(Object.keys(creationsBefore).length).toBeGreaterThan(2)
    const visibleCallsBefore = setVisibleCalls()

    // 200 updates; the view sits over the near drops, then over the far ones, then back (3 flips).
    let visibilityChanges = 0
    for (let step = 0; step < 200; step++) {
      const nextViewX = step < 50 ? 0 : step < 100 ? 2900 : step < 150 ? 0 : 2900
      if (nextViewX !== view.worldView.x) visibilityChanges += 6
      view.worldView.x = nextViewX
      system.update(FRAME_MS)
    }

    expect(countCreations()).toEqual(creationsBefore)
    expect(visibilityChanges).toBe(18)
    expect(setVisibleCalls() - visibleCallsBefore).toBe(visibilityChanges)
  })

  it("exposes the pool's drops as a read-only list", () => {
    const { system } = setup()
    expect(system.drops).toHaveLength(DROP_POOL_CAPACITY)
    const drop = spawnAt(system, 10, 10)
    expect(system.drops).toContain(drop)
  })
})
