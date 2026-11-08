import { describe, it, expect, vi } from "vitest"
import type * as Phaser from "phaser"
import { XpSystem } from "@/game/systems/XpSystem"
import type { Player } from "@/game/entities/Player"
import type { LevelUpDirector } from "@/game/systems/LevelUpDirector"
import { createObstacleField, setArenaState } from "@/data/obstacleCollision.rules"
import { DROP_CLEARANCE_PX } from "@/data/stageLooks.config"
import type { ObstaclePiece } from "@/types/stageLooks"
import { createPlayerStub, createSceneStub } from "../../helpers/phaserStub"

// Feature 015 T025 (research R11; FR-029, SC-006): a full gem pool never loses XP. A gem that
// finds no free slot grants its XP straight away.

const GEM_VALUE = 2
const POOL_SIZE = 3
const GEM_COUNT = 10
const FRAME_MS = 100

const makeSystem = () => {
  const director = { addXp: vi.fn() }
  const player = createPlayerStub({ container: { x: 0, y: 0 } })
  const system = new XpSystem(
    createSceneStub() as unknown as Phaser.Scene,
    player as unknown as Player,
    director as unknown as LevelUpDirector,
    POOL_SIZE
  )
  return { system, director, player }
}

const totalXp = (director: { addXp: ReturnType<typeof vi.fn> }): number =>
  director.addXp.mock.calls.reduce((sum, [amount]) => sum + (amount as number), 0)

describe("XpSystem with a full gem pool", () => {
  it("grants the XP of gems that find no slot straight away and keeps the pool's gems flying", () => {
    const { system, director } = makeSystem()

    for (let gem = 0; gem < GEM_COUNT; gem++) system.spawnGem(500, 0, GEM_VALUE)

    expect(totalXp(director)).toBe((GEM_COUNT - POOL_SIZE) * GEM_VALUE)
    expect(system.countAlive()).toBe(POOL_SIZE)
  })

  it("ends with the XP of every gem once the flying ones are collected (SC-006)", () => {
    const { system, director } = makeSystem()
    for (let gem = 0; gem < GEM_COUNT; gem++) system.spawnGem(500, 0, GEM_VALUE)

    for (let frame = 0; frame < 40; frame++) system.update(FRAME_MS)

    expect(system.countAlive()).toBe(0)
    expect(totalXp(director)).toBe(GEM_COUNT * GEM_VALUE)
  })
})

// Feature 021 T015 (FR-014; research R7): a gem never lands inside a rock.
describe("XpSystem and obstacles", () => {
  const ROCK: ObstaclePiece = {
    frame: "rock",
    weight: 1,
    shape: { offsetX: 0, offsetY: 0, halfWidth: 30, halfHeight: 20, cornerRadius: 6 },
  }
  const rockField = () =>
    createObstacleField([{ x: 1000, y: 1000, pieceIndex: 0, flipX: false }], [ROCK])
  const gemPositions = (system: XpSystem): Array<{ x: number; y: number }> => {
    const found: Array<{ x: number; y: number }> = []
    system.forEachAliveGem((x, y) => found.push({ x, y }))
    return found
  }
  const distanceToRock = (point: { x: number; y: number }): number => {
    // The rock is a 60 x 40 rounded rectangle centred on (1000, 1000).
    const dx = Math.max(Math.abs(point.x - 1000) - 24, 0)
    const dy = Math.max(Math.abs(point.y - 1000) - 14, 0)
    return Math.hypot(dx, dy) - 6
  }

  it("lands a gem spawned inside a rock at least DROP_CLEARANCE_PX outside it", () => {
    const { system } = makeSystem()
    system.setObstacles(rockField())

    system.spawnGem(1005, 1002, GEM_VALUE)

    const [gem] = gemPositions(system)
    expect(distanceToRock(gem)).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX - 0.01)
  })

  it("keeps a gem spawned in the open where it is, and with no field", () => {
    const { system } = makeSystem()
    system.spawnGem(500, 0, GEM_VALUE)
    system.setObstacles(rockField())
    system.spawnGem(-300, 40, GEM_VALUE)

    expect(gemPositions(system)).toEqual([
      { x: 500, y: 0 },
      { x: -300, y: 40 },
    ])
  })

  it("resolveObstacles() moves an alive gem out of an obstacle that came back", () => {
    const { system } = makeSystem()
    const field = rockField()
    setArenaState(field, true, 1000, 1000, 200)
    system.setObstacles(field)
    system.spawnGem(1005, 1002, GEM_VALUE)
    expect(gemPositions(system)[0]).toEqual({ x: 1005, y: 1002 })

    setArenaState(field, false, 1000, 1000, 200)
    system.resolveObstacles()

    expect(distanceToRock(gemPositions(system)[0])).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX - 0.01)
  })

  it("resolveObstacles() leaves a gem alone while its obstacle is inactive, and with no field", () => {
    const { system } = makeSystem()
    system.spawnGem(1005, 1002, GEM_VALUE)
    system.resolveObstacles()
    expect(gemPositions(system)).toEqual([{ x: 1005, y: 1002 }])

    const field = rockField()
    setArenaState(field, true, 1000, 1000, 200)
    system.setObstacles(field)
    system.resolveObstacles()
    expect(gemPositions(system)).toEqual([{ x: 1005, y: 1002 }])
  })

  it("never checks a gem on its way to the hero: update flies it straight over a rock", () => {
    const { system, player } = makeSystem()
    system.setObstacles(rockField())
    // The hero is level with the rock to its west: the gem, spawned just outside the rock's east
    // edge, flies west and one frame's step ends inside the rock. The spawn clearance is read back.
    player.container.y = 1000
    system.spawnGem(1031, 1000, GEM_VALUE)
    const { x: startX, y: startY } = gemPositions(system)[0]

    system.update(FRAME_MS)

    const after = gemPositions(system)[0]
    expect(after.x).toBeCloseTo(startX - (320 * FRAME_MS) / 1000, 1)
    expect(after.y).toBeCloseTo(startY, 1)
    expect(distanceToRock(after)).toBeLessThan(0)
  })
})

// Feature 029 T006 (research R2): the gem pool starts at initialSize and grows to the capacity.
describe("XpSystem gem pool growth (feature 029)", () => {
  const makeGrowing = (capacity: number, initialSize: number) => {
    const director = { addXp: vi.fn() }
    const player = createPlayerStub({ container: { x: 0, y: 0 } })
    const system = new XpSystem(
      createSceneStub() as unknown as Phaser.Scene,
      player as unknown as Player,
      director as unknown as LevelUpDirector,
      capacity,
      initialSize
    )
    return { system, director }
  }

  it("keeps every gem flying while the pool grows, and grants XP directly only at the capacity", () => {
    const { system, director } = makeGrowing(50, 2)

    for (let gem = 0; gem < 40; gem++) system.spawnGem(500, 0, GEM_VALUE)
    expect(system.countAlive()).toBe(40)
    expect(director.addXp).not.toHaveBeenCalled()

    for (let gem = 0; gem < 15; gem++) system.spawnGem(500, 0, GEM_VALUE)

    expect(system.countAlive()).toBe(50)
    expect(totalXp(director)).toBe(5 * GEM_VALUE)
  })

  it("moves and collects gems that were built by growth", () => {
    const { system, director } = makeGrowing(50, 1)
    for (let gem = 0; gem < 5; gem++) system.spawnGem(500, 0, GEM_VALUE)

    for (let frame = 0; frame < 40; frame++) system.update(FRAME_MS)

    expect(system.countAlive()).toBe(0)
    expect(totalXp(director)).toBe(5 * GEM_VALUE)
  })
})
