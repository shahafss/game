import { describe, it, expect, vi, type Mock } from "vitest"
import type * as Phaser from "phaser"
import { SkillChestSystem } from "@/game/systems/SkillChestSystem"
import type { Player } from "@/game/entities/Player"
import {
  SKILL_CHEST_OFFSET_PX,
  SKILL_CHEST_POOL_SIZE,
  SKILL_CHEST_TINT,
} from "@/data/skillChest.config"
import { createObstacleField, setArenaState } from "@/data/obstacleCollision.rules"
import { DROP_CLEARANCE_PX } from "@/data/stageLooks.config"
import type { ObstaclePiece } from "@/types/stageLooks"
import { createPlayerStub, createSceneStub } from "../../helpers/phaserStub"

// Feature 028 T023 (FR-020-FR-022; research R9; plan review C1): the boss skill chest on the ground.

interface DirectorStub {
  canOpenSkillChest: boolean
  openSkillChest: Mock<() => void>
}

const createSystem = (heroX = 0, heroY = 0, pickupRadius = 80) => {
  const scene = createSceneStub()
  const player = createPlayerStub({ container: { x: heroX, y: heroY }, pickupRadius })
  const director: DirectorStub = { canOpenSkillChest: true, openSkillChest: vi.fn<() => void>() }
  const system = new SkillChestSystem(
    scene as unknown as Phaser.Scene,
    player as unknown as Player,
    director
  )
  return { system, scene, player, director }
}

describe("SkillChestSystem drops", () => {
  it("drops a chest for the first and the second boss, offset from the death point", () => {
    const { system } = createSystem()

    system.dropForBoss(1, 100, 200)
    system.dropForBoss(2, -50, 10)

    expect(system.snapshot()).toEqual([
      { type: "skillChest", x: 100 + SKILL_CHEST_OFFSET_PX, y: 200 },
      { type: "skillChest", x: -50 + SKILL_CHEST_OFFSET_PX, y: 10 },
    ])
  })

  it("drops nothing for the third boss", () => {
    const { system } = createSystem()

    system.dropForBoss(3, 100, 200)

    expect(system.snapshot()).toEqual([])
  })

  it("shows the chest sprite tinted", () => {
    const { system, scene } = createSystem()

    system.dropForBoss(1, 0, 0)

    const sprites = scene.add.sprite.mock.results.map((result) => result.value)
    const shown = sprites.filter((sprite) => sprite.visible && sprite.active)
    expect(shown).toHaveLength(1)
    expect(shown[0].setTint).toHaveBeenCalledWith(SKILL_CHEST_TINT)
  })

  it("keeps a pool of SKILL_CHEST_POOL_SIZE and ignores a drop beyond it", () => {
    const { system } = createSystem()

    for (let drop = 0; drop < SKILL_CHEST_POOL_SIZE + 1; drop++) system.dropForBoss(1, drop, 0)

    expect(system.snapshot()).toHaveLength(SKILL_CHEST_POOL_SIZE)
  })
})

describe("SkillChestSystem opening", () => {
  it("opens a chest within the pickup radius and frees it BEFORE openSkillChest runs (C1)", () => {
    const { system, director } = createSystem(0, 0, 80)
    const snapshotWhenOpened: number[] = []
    director.openSkillChest.mockImplementation(() => {
      snapshotWhenOpened.push(system.snapshot().length)
    })
    system.dropForBoss(1, 0, 0)

    system.update()

    expect(director.openSkillChest).toHaveBeenCalledTimes(1)
    expect(snapshotWhenOpened).toEqual([0])
    expect(system.snapshot()).toEqual([])
  })

  it("does not open a chest outside the pickup radius", () => {
    const { system, director } = createSystem(0, 0, 30)
    system.dropForBoss(1, 0, 0)

    system.update()

    expect(director.openSkillChest).not.toHaveBeenCalled()
    expect(system.snapshot()).toHaveLength(1)
  })

  it("keeps the chest on the ground while a level-up waits, and opens it on a later update", () => {
    const { system, director } = createSystem(0, 0, 80)
    director.canOpenSkillChest = false
    system.dropForBoss(1, 0, 0)

    system.update()
    system.update()
    expect(director.openSkillChest).not.toHaveBeenCalled()
    expect(system.snapshot()).toHaveLength(1)

    director.canOpenSkillChest = true
    system.update()
    expect(director.openSkillChest).toHaveBeenCalledTimes(1)
    expect(system.snapshot()).toEqual([])
  })

  it("opens one chest per update when the director closes after the first", () => {
    const { system, director } = createSystem(0, 0, 200)
    director.openSkillChest.mockImplementation(() => {
      director.canOpenSkillChest = false
    })
    system.dropForBoss(1, 0, 0)
    system.dropForBoss(2, 10, 0)

    system.update()

    expect(director.openSkillChest).toHaveBeenCalledTimes(1)
    expect(system.snapshot()).toHaveLength(1)
  })
})

describe("SkillChestSystem snapshot, restore and clear", () => {
  it("round-trips the ground chests through snapshot and restore", () => {
    const first = createSystem().system
    first.dropForBoss(1, 100, 200)
    const saved = first.snapshot()

    const resumed = createSystem().system
    resumed.restore(saved)

    expect(resumed.snapshot()).toEqual(saved)
  })

  it("restore shows the chest without a pop-in and stays inside the pool", () => {
    const { system } = createSystem()

    system.restore([
      { type: "skillChest", x: 1, y: 2 },
      { type: "skillChest", x: 3, y: 4 },
      { type: "skillChest", x: 5, y: 6 },
    ])

    expect(system.snapshot()).toHaveLength(SKILL_CHEST_POOL_SIZE)
  })

  it("snapshot returns a copy: later changes do not alter an earlier snapshot", () => {
    const { system } = createSystem()
    system.dropForBoss(1, 0, 0)
    const before = system.snapshot()

    system.clear()

    expect(before).toHaveLength(1)
    expect(system.snapshot()).toEqual([])
  })

  it("clear frees every chest", () => {
    const { system, director } = createSystem(0, 0, 500)
    system.dropForBoss(1, 0, 0)
    system.dropForBoss(2, 0, 0)

    system.clear()
    system.update()

    expect(system.snapshot()).toEqual([])
    expect(director.openSkillChest).not.toHaveBeenCalled()
  })
})

describe("SkillChestSystem and obstacles", () => {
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

  it("lands a chest dropped inside a rock outside it", () => {
    const { system } = createSystem()
    system.setObstacles(rockField())

    system.dropForBoss(1, 1004 - SKILL_CHEST_OFFSET_PX, 1003)

    const [chest] = system.snapshot()
    expect(distanceToRock(chest)).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX - 0.01)
  })

  it("lands a restored chest inside a rock outside it", () => {
    const { system } = createSystem()
    system.setObstacles(rockField())

    system.restore([{ type: "skillChest", x: 1004, y: 1003 }])

    const [chest] = system.snapshot()
    expect(distanceToRock(chest)).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX - 0.01)
  })

  it("resolveObstacles() moves a ground chest out of an obstacle that came back", () => {
    const { system } = createSystem()
    const field = rockField()
    setArenaState(field, true, 1000, 1000, 200)
    system.setObstacles(field)
    system.restore([{ type: "skillChest", x: 1004, y: 1003 }])
    expect(system.snapshot()).toEqual([{ type: "skillChest", x: 1004, y: 1003 }])

    setArenaState(field, false, 1000, 1000, 200)
    system.resolveObstacles()

    const [chest] = system.snapshot()
    expect(distanceToRock(chest)).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX - 0.01)
  })

  it("resolveObstacles() does nothing with no field", () => {
    const { system } = createSystem()
    system.restore([{ type: "skillChest", x: 1004, y: 1003 }])

    system.resolveObstacles()

    expect(system.snapshot()).toEqual([{ type: "skillChest", x: 1004, y: 1003 }])
  })
})

// Feature 043 (T006): the heal placement keeps clear of the chests through this read-only accessor.
describe("SkillChestSystem.writeChestPoints (feature 043)", () => {
  it("appends the chests on the ground after `count` points and returns the new count", () => {
    const { system } = createSystem()
    system.dropForBoss(1, 100, 200)
    const out = new Float32Array(6)

    const written = system.writeChestPoints(out, 1)

    expect(written).toBe(2)
    expect(Array.from(out.slice(2, 4))).toEqual([100 + SKILL_CHEST_OFFSET_PX, 200])
  })
})
