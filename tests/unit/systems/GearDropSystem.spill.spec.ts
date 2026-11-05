import { afterEach, describe, expect, it, vi } from "vitest"
import type { GearDropSystem } from "@/game/systems/GearDropSystem"
import { CHEST_SPILL_MAX_DISTANCE, CHEST_SPILL_MIN_DISTANCE } from "@/data/loot.config"
import { CHEST_SPILL_REST_MS } from "@/data/groundLoot.config"
import {
  SPILL_IDENTITY,
  FRAME_MS,
  MAX_FRAMES,
  DROP_POOL_CAPACITY,
  buildItem,
  createSystem,
  runFrames,
} from "./helpers/gearDropSystemHarness"

afterEach(() => {
  vi.restoreAllMocks()
})

describe("GearDropSystem chest material spill (feature 025, T018; research R9)", () => {
  const MATERIAL_SPILL_IDENTITY = { dropKind: "chestSpill", dropIndex: 6, stageTimeMs: 77 } as const
  const aliveDrops = (system: GearDropSystem) => system.drops.filter((drop) => drop.alive)
  const readSpilledMaterials = (system: GearDropSystem) => {
    const found: Array<{
      material: string
      chestIndex: number
      stageTimeMs: number
      x: number
      y: number
    }> = []
    system.forEachAliveSpilledMaterial((material, chestIndex, stageTimeMs, x, y) =>
      found.push({ material, chestIndex, stageTimeMs, x, y })
    )
    return found
  }

  it("flies a material drop like a spilled item, within the spill distance of the chest", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system } = createSystem()

    const spawned = system.spawnSpilledMaterial(100, 100, "scroll_high", MATERIAL_SPILL_IDENTITY)

    expect(spawned).toBe(true)
    const [drop] = aliveDrops(system)
    expect(drop.state).toBe("spilling")
    expect(drop.material).toBe("scroll_high")
    expect(drop.item).toBeNull()
    expect(drop.dropKind).toBe("chestSpill")
    const distance = Math.hypot(drop.landingX - 100, drop.landingY - 100)
    expect(distance).toBeGreaterThanOrEqual(CHEST_SPILL_MIN_DISTANCE - 0.001)
    expect(distance).toBeLessThanOrEqual(CHEST_SPILL_MAX_DISTANCE + 0.001)
    expect(scene.tweens.__held.length).toBeGreaterThan(0)
  })

  it("returns false when the pool is full", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system } = createSystem()
    for (let filled = 0; filled < DROP_POOL_CAPACITY; filled++) {
      system.spawnSpilledMaterial(0, 0, "purity_stone", MATERIAL_SPILL_IDENTITY)
    }
    expect(system.spawnSpilledMaterial(0, 0, "purity_stone", MATERIAL_SPILL_IDENTITY)).toBe(false)
  })

  it("rests on the ground after landing outside the pickup radius (feature 025 play-test: chest spills rest on the ground)", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, onLootCollected } = createSystem()
    system.spawnSpilledMaterial(1000, 0, "enhancement_stone", MATERIAL_SPILL_IDENTITY)
    scene.tweens.__completeHeld()
    const [drop] = aliveDrops(system)

    runFrames(system, 200)

    expect(drop.state).toBe("grounded")
    expect(onLootCollected).not.toHaveBeenCalled()
  })

  it("is pulled when the hero comes within the pickup radius and reports nothing on pickup", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, player, onLootCollected } = createSystem()
    system.spawnSpilledMaterial(1000, 0, "enhancement_stone", MATERIAL_SPILL_IDENTITY)
    scene.tweens.__completeHeld()
    const [drop] = aliveDrops(system)
    player.container.x = drop.sprite.x - 50
    player.container.y = drop.sprite.y

    for (let frame = 0; frame < MAX_FRAMES * 20 && drop.state !== "collected"; frame++) {
      system.update(FRAME_MS)
    }

    expect(drop.state).toBe("collected")
    expect(onLootCollected).not.toHaveBeenCalled()
    // The pickup flash plays (scale up to 1.8 x the base scale), then the drop is released.
    const flash = scene.tweens.__held.find((tween) => tween.alpha === 0)
    expect(flash?.scaleX).toBeCloseTo(drop.baseScale * 1.8)
    expect(flash?.scaleY).toBeCloseTo(drop.baseScale * 1.8)
    scene.tweens.__completeHeld()
    expect(aliveDrops(system)).toHaveLength(0)
  })

  it("is taken by the end-of-round pull without a report", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, onLootCollected } = createSystem()
    system.spawnSpilledMaterial(1000, 0, "scroll_high", MATERIAL_SPILL_IDENTITY)
    scene.tweens.__completeHeld()
    const [drop] = aliveDrops(system)
    runFrames(system, 20)
    expect(drop.state).toBe("grounded")

    system.startVictoryPull()
    for (let frame = 0; frame < MAX_FRAMES * 20 && drop.state !== "collected"; frame++) {
      system.update(FRAME_MS)
    }

    expect(drop.state).toBe("collected")
    expect(onLootCollected).not.toHaveBeenCalled()
  })

  it("collectAllNow releases it without counting it, so countAlive reaches 0", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, onLootCollected } = createSystem()
    system.spawnSpilledMaterial(0, 0, "scroll_medium", MATERIAL_SPILL_IDENTITY)
    system.spawnSpilledMaterial(0, 0, "purity_stone", MATERIAL_SPILL_IDENTITY)

    system.collectAllNow()

    expect(onLootCollected).not.toHaveBeenCalled()
    expect(system.countAlive()).toBe(0)
  })

  it("collectAllNow counts the other drops once and leaves the spilled material out", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, onLootCollected } = createSystem()
    system.spawnNextStoneDropAt(500, 500, "stone", 3)
    system.spawnSpilledMaterial(0, 0, "enhancement_stone", MATERIAL_SPILL_IDENTITY)

    system.collectAllNow()

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected.mock.calls[0][0].materials).toEqual({ enhancement_stone: 1 })
    expect(system.countAlive()).toBe(0)
  })

  it("is skipped by the stone and scroll iterators", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system } = createSystem()
    system.spawnSpilledMaterial(0, 0, "enhancement_stone", MATERIAL_SPILL_IDENTITY)
    system.spawnSpilledMaterial(0, 0, "scroll_low", MATERIAL_SPILL_IDENTITY)
    const seen: string[] = []
    system.forEachAliveStoneDrop((material) => seen.push(material))
    system.forEachAliveScrollDrop(() => seen.push("scroll"))
    system.forEachAliveDrop(() => seen.push("item"))
    expect(seen).toEqual([])
  })

  it("is yielded by forEachAliveSpilledMaterial at its landing point while flying", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system } = createSystem()
    system.spawnSpilledMaterial(100, 100, "scroll_high", MATERIAL_SPILL_IDENTITY)
    const [drop] = aliveDrops(system)

    expect(readSpilledMaterials(system)).toEqual([
      {
        material: "scroll_high",
        chestIndex: 6,
        stageTimeMs: 77,
        x: drop.landingX,
        y: drop.landingY,
      },
    ])
    // Not the spilled item iterator's business, and a spilled item is not a material.
    system.spawnSpilled(0, 0, buildItem(), SPILL_IDENTITY)
    expect(readSpilledMaterials(system)).toHaveLength(1)
    scene.tweens.__completeHeld()
    expect(readSpilledMaterials(system)[0]).toMatchObject({ x: drop.sprite.x, y: drop.sprite.y })
  })

  it("restores a saved spilled material grounded, pulled only within the pickup radius, reporting nothing", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, player, onLootCollected } = createSystem()
    system.spawnSpilledMaterialFromSave(1000, 0, "purity_stone", MATERIAL_SPILL_IDENTITY)
    const [drop] = aliveDrops(system)
    expect(drop.dropKind).toBe("chestSpill")
    expect(drop.material).toBe("purity_stone")

    runFrames(system, 200)
    expect(drop.state).toBe("grounded")

    player.container.x = drop.sprite.x - 50
    player.container.y = drop.sprite.y
    system.update(FRAME_MS)
    expect(drop.state).toBe("pulled")
    for (let frame = 0; frame < MAX_FRAMES * 20 && drop.state !== "collected"; frame++) {
      system.update(FRAME_MS)
    }
    expect(onLootCollected).not.toHaveBeenCalled()
  })
})

// Feature 025 T029: the dev showcase's stones and scrolls are display-only drops.
describe("GearDropSystem display-only material drop (dev showcase)", () => {
  it("rests exactly at the point (no scatter) holding the material, as a chest-spill drop", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.9)
    const { system } = createSystem()

    system.spawnDisplayMaterialAt(300, -200, "scroll_highest", 55)

    const [drop] = system.drops.filter((candidate) => candidate.alive)
    expect(drop.sprite.x).toBe(300)
    expect(drop.sprite.y).toBe(-200)
    expect(drop.state).toBe("grounded")
    expect(drop.material).toBe("scroll_highest")
    expect(drop.dropKind).toBe("chestSpill")
    expect(drop.stageTimeMs).toBe(55)
  })

  it("is picked up with the flash, reports nothing and moves no drop counter", () => {
    const { system, player, onLootCollected } = createSystem()
    system.spawnDisplayMaterialAt(300, 0, "purity_stone", 0)
    player.container.x = 260
    for (let frame = 0; frame < MAX_FRAMES * 20 && system.countAlive() > 0; frame++) {
      system.update(FRAME_MS)
      for (const drop of system.drops) if (drop.state === "collected") drop.reset()
    }

    expect(onLootCollected).not.toHaveBeenCalled()
    expect(system.countAlive()).toBe(0)
    // The next real scroll drop still has index 0 (a display drop does not advance the counters).
    system.spawnNextScrollDropAt(0, 0, 1)
    const [scroll] = system.drops.filter((candidate) => candidate.alive)
    expect(scroll.dropIndex).toBe(0)
  })

  it("collectAllNow releases it without counting it", () => {
    const { system, onLootCollected } = createSystem()
    system.spawnDisplayMaterialAt(300, 0, "scroll_low", 0)

    system.collectAllNow()

    expect(onLootCollected).not.toHaveBeenCalled()
    expect(system.countAlive()).toBe(0)
  })

  it("does nothing when the pool is full", () => {
    const { system } = createSystem()
    for (let count = 0; count < DROP_POOL_CAPACITY; count++) {
      system.spawnDebugItemAt(500 + count, 500, buildItem())
    }

    system.spawnDisplayMaterialAt(0, 0, "scroll_low", 0)

    expect(system.countAlive()).toBe(DROP_POOL_CAPACITY)
  })
})

// Feature 025 T031 (user's second play-test 2026-11-04; FR-015): a chest spill rests on the ground
// for CHEST_SPILL_REST_MS after landing, even inside the pickup radius, so it is always seen. The
// rest runs on the game time `update` is given (it stops with the run).
describe("GearDropSystem chest spill rest (feature 025 T031, FR-015)", () => {
  const IDENTITY = { dropKind: "chestSpill", dropIndex: 2, stageTimeMs: 5 } as const
  const aliveDrops = (system: GearDropSystem) => system.drops.filter((drop) => drop.alive)

  /** A spill that has landed with the hero standing on it (well inside the pickup radius). */
  const landedSpill = (kind: "item" | "material") => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const setup = createSystem()
    if (kind === "item") setup.system.spawnSpilled(0, 0, buildItem(), IDENTITY)
    else setup.system.spawnSpilledMaterial(0, 0, "enhancement_stone", IDENTITY)
    const [drop] = aliveDrops(setup.system)
    setup.player.container.x = drop.landingX
    setup.player.container.y = drop.landingY
    setup.scene.tweens.__completeHeld()
    return { ...setup, drop }
  }

  it("pins the rest at about 1 s", () => {
    expect(CHEST_SPILL_REST_MS).toBe(1000)
  })

  for (const kind of ["item", "material"] as const) {
    it(`keeps a landed ${kind} spill grounded inside the pickup radius until the rest has passed, then pulls it`, () => {
      const { system, drop, onLootCollected } = landedSpill(kind)

      system.update(CHEST_SPILL_REST_MS / 2)
      system.update(CHEST_SPILL_REST_MS / 2 - 1)
      expect(drop.state).toBe("grounded")
      expect(drop.sprite.visible).toBe(true)

      system.update(2)
      system.update(FRAME_MS)
      expect(drop.state).not.toBe("grounded")
      expect(onLootCollected).not.toHaveBeenCalled() // still on its way to the hero
      runFrames(system, 20)
      // A spilled item is reported (no claim); a spilled material only plays the flash.
      expect(onLootCollected).toHaveBeenCalledTimes(kind === "item" ? 1 : 0)
    })

    it(`counts the rest from the landing, not from the spawn (${kind})`, () => {
      vi.spyOn(Math, "random").mockReturnValue(0.5)
      const { scene, system, player } = createSystem()
      if (kind === "item") system.spawnSpilled(0, 0, buildItem(), IDENTITY)
      else system.spawnSpilledMaterial(0, 0, "enhancement_stone", IDENTITY)
      const [drop] = aliveDrops(system)
      player.container.x = drop.landingX
      player.container.y = drop.landingY

      runFrames(system, 200) // still flying: the stub tween has not completed
      expect(drop.state).toBe("spilling")
      scene.tweens.__completeHeld()
      system.update(FRAME_MS)
      expect(drop.state).toBe("grounded")
    })

    it(`is taken at once by the end-of-round pull during the rest (${kind})`, () => {
      const { system, drop } = landedSpill(kind)
      system.startVictoryPull()
      expect(drop.state).toBe("victoryPulled")
    })

    it(`is released by collectAllNow during the rest, without counting a material (${kind})`, () => {
      const { system, drop, onLootCollected } = landedSpill(kind)
      system.collectAllNow()
      expect(drop.alive).toBe(false)
      if (kind === "material") expect(onLootCollected).not.toHaveBeenCalled()
    })
  }

  it("takes a drop that lands during the end-of-round pull at once", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, player } = createSystem()
    system.spawnSpilledMaterial(0, 0, "enhancement_stone", IDENTITY)
    const [drop] = aliveDrops(system)
    player.container.x = drop.landingX
    player.container.y = drop.landingY
    system.startVictoryPull()
    scene.tweens.__completeHeld()
    system.update(FRAME_MS)
    expect(drop.state).toBe("victoryPulled")
  })

  it("does not rest a kill drop: it is pulled as soon as the hero is in range", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5) // visual-only scatter
    const { system, player } = createSystem({ dropChance: () => 0 })
    player.container.x = 60
    system.tryDropFromEnemy(0, 0, "grunt", 1000)
    expect(aliveDrops(system).length).toBeGreaterThan(0)
    system.update(FRAME_MS)
    for (const drop of aliveDrops(system)) expect(drop.state).toBe("pulled")
  })

  it("lets a restored spill be picked up at once (it starts without a rest)", () => {
    const { system } = createSystem()
    system.spawnSpilledMaterialFromSave(60, 0, "enhancement_stone", IDENTITY)
    system.update(FRAME_MS)
    expect(aliveDrops(system)[0].state).toBe("pulled")
  })

  it("does not take a resting spill by the magnet (hero in range of the pickup radius, away from the drop), then pulls it", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, player } = createSystem()
    system.spawnSpilledMaterial(0, 0, "enhancement_stone", IDENTITY)
    const [drop] = aliveDrops(system)
    player.pickupRadius = 5000
    player.container.x = 1500
    player.container.y = 0
    scene.tweens.__completeHeld()

    system.update(FRAME_MS)
    system.update(CHEST_SPILL_REST_MS / 2)
    expect(Math.hypot(drop.sprite.x - 1500, drop.sprite.y)).toBeGreaterThan(300)
    expect(drop.state).toBe("grounded")

    system.update(CHEST_SPILL_REST_MS)
    system.update(FRAME_MS)
    expect(drop.state).toBe("pulled")
  })

  it("still culls a resting spill off-screen like a grounded drop", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, view, player } = createSystem()
    system.spawnSpilledMaterial(0, 0, "enhancement_stone", IDENTITY)
    const [drop] = aliveDrops(system)
    player.container.x = 1500
    scene.tweens.__completeHeld()
    view.worldView.x = 1000
    view.worldView.y = 1000
    view.worldView.width = 100
    view.worldView.height = 100
    system.update(FRAME_MS)
    expect(drop.state).toBe("grounded")
    expect(drop.sprite.visible).toBe(false)
  })
})
