import { describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { KillCoinSystem } from "@/game/systems/KillCoinSystem"
import { LOOT_ATLAS_KEY } from "@/game/entities/GearDrop"
import {
  KILL_COIN_HOMING_SPEED,
  KILL_COIN_POOL_CAP,
  KILL_COIN_POOL_INITIAL,
  KILL_COIN_REST_MS,
  KILL_COIN_SCALE,
} from "@/data/killCoins.rules"
import { LOOT_DISPLAY_PX, LOOT_TEXTURE_PX } from "@/data/groundLoot.config"
import { createObstacleField, setArenaState } from "@/data/obstacleCollision.rules"
import { DROP_CLEARANCE_PX } from "@/data/stageLooks.config"
import type { ObstaclePiece } from "@/types/stageLooks"
import { countSceneCreations, createSceneStub } from "../../helpers/phaserStub"

// Feature 037 Revision 2 T017 (research R13; FR-022, FR-023, FR-025, SC-008): a kill coin pile lands
// where the enemy died, rests 1 s, then flies to the hero from any distance and counts its gold on
// arrival. Its own pool of 48 plain sprites; a full pool counts the gold at once.

const FRAME_MS = 16
const LONG_FRAME_MS = 100

type SceneStub = ReturnType<typeof createSceneStub>
type SpriteStub = { x: number; y: number; visible: boolean }

const setup = (capacity?: number, initialSize?: number) => {
  const scene = createSceneStub()
  const hero = { container: { x: 0, y: 0 } }
  const onCollect = vi.fn()
  const system = new KillCoinSystem(
    scene as unknown as Phaser.Scene,
    hero,
    onCollect,
    capacity,
    initialSize
  )
  return { scene, hero, onCollect, system }
}

/** The sprites of the alive coins (a released coin is hidden). */
const visibleCoins = (scene: SceneStub): SpriteStub[] =>
  scene.add.sprite.mock.results
    .map((result) => result.value as SpriteStub)
    .filter((sprite) => sprite.visible)

const collectedTotal = (onCollect: ReturnType<typeof vi.fn>): number =>
  onCollect.mock.calls.reduce((sum, [amount]) => sum + (amount as number), 0)

const runFrames = (system: KillCoinSystem, frames: number, deltaMs = LONG_FRAME_MS): void => {
  for (let frame = 0; frame < frames; frame++) system.update(deltaMs)
}

describe("KillCoinSystem pool and look", () => {
  it("builds the whole pool up front: 48 plain loot-atlas sprites", () => {
    const { scene } = setup()

    expect(KILL_COIN_POOL_INITIAL).toBe(KILL_COIN_POOL_CAP)
    expect(scene.add.sprite).toHaveBeenCalledTimes(KILL_COIN_POOL_INITIAL)
    expect(visibleCoins(scene)).toHaveLength(0)
  })

  it("shows a gold pile frame at 0.7 of a chest pile, at depth 4, with no glow and no bob", () => {
    const { scene, system } = setup()
    const tweensBefore = scene.tweens.add.mock.calls.length

    system.spawn(100, 50, 30)

    const [, , textureKey, frame] = scene.add.sprite.mock.calls[0]
    expect(textureKey).toBe(LOOT_ATLAS_KEY)
    expect(frame).toBe("gold_pile")
    const [sprite] = visibleCoins(scene) as Array<
      SpriteStub & { scaleX: number; depth: number; enableFilters: ReturnType<typeof vi.fn> }
    >
    expect(sprite.scaleX).toBeCloseTo((LOOT_DISPLAY_PX / LOOT_TEXTURE_PX) * KILL_COIN_SCALE)
    expect(sprite.depth).toBe(4)
    expect(sprite.enableFilters).not.toHaveBeenCalled()
    expect(scene.tweens.add.mock.calls.length).toBe(tweensBefore)
  })
})

describe("KillCoinSystem spawn, rest and homing", () => {
  it("lands a coin where it is asked to", () => {
    const { scene, system } = setup()

    system.spawn(300, -40, 25)

    expect(visibleCoins(scene).map(({ x, y }) => ({ x, y }))).toEqual([{ x: 300, y: -40 }])
    expect(system.countAlive()).toBe(1)
  })

  it("rests KILL_COIN_REST_MS of update time before it moves", () => {
    const { scene, system, onCollect } = setup()
    system.spawn(300, 0, 25)
    const [coin] = visibleCoins(scene)

    system.update(KILL_COIN_REST_MS - 1)
    expect(coin.x).toBe(300)
    expect(onCollect).not.toHaveBeenCalled()

    system.update(1)
    system.update(FRAME_MS)
    expect(coin.x).toBeLessThan(300)
  })

  it("is pause-safe: only update time ends the rest", () => {
    const { scene, system } = setup()
    system.spawn(300, 0, 25)
    const [coin] = visibleCoins(scene)

    for (let frame = 0; frame < 100; frame++) system.update(0)

    expect(coin.x).toBe(300)
  })

  it("flies to the hero at the homing speed once the rest is over", () => {
    const { scene, system } = setup()
    system.spawn(300, 0, 25)
    const [coin] = visibleCoins(scene)
    system.update(KILL_COIN_REST_MS)
    const startX = coin.x

    system.update(LONG_FRAME_MS)

    expect(startX - coin.x).toBeCloseTo((KILL_COIN_HOMING_SPEED * LONG_FRAME_MS) / 1000, 0)
  })

  it("homes from any distance and counts its gold once on arrival", () => {
    const { system, onCollect, hero } = setup()
    hero.container.x = -200
    hero.container.y = 100
    system.spawn(4_000, -3_000, 37)

    runFrames(system, 200)

    expect(onCollect).toHaveBeenCalledTimes(1)
    expect(onCollect).toHaveBeenCalledWith(37)
    expect(system.countAlive()).toBe(0)
  })

  it("arrives even when one frame's step is longer than the distance left", () => {
    const { system, onCollect } = setup()
    system.spawn(19, 0, 5)
    system.update(KILL_COIN_REST_MS)

    // One 1 s frame: a 420 px step over a 19 px distance.
    system.update(1_000)

    expect(onCollect).toHaveBeenCalledTimes(1)
    expect(onCollect).toHaveBeenCalledWith(5)
  })

  it("follows the hero when the hero moves", () => {
    const { system, onCollect, hero } = setup()
    system.spawn(200, 0, 9)
    system.update(KILL_COIN_REST_MS)
    hero.container.x = 600
    hero.container.y = 600

    runFrames(system, 60)

    expect(onCollect).toHaveBeenCalledTimes(1)
  })

  it("does nothing for a pile of 0 gold", () => {
    const { system, onCollect } = setup()

    system.spawn(10, 10, 0)

    expect(system.countAlive()).toBe(0)
    expect(onCollect).not.toHaveBeenCalled()
  })
})

describe("KillCoinSystem full pool (FR-023)", () => {
  it("counts the gold of a coin that finds no slot at once and keeps the others on the ground", () => {
    const { system, onCollect } = setup(3, 3)

    system.spawn(500, 0, 10)
    system.spawn(500, 0, 11)
    system.spawn(500, 0, 12)
    expect(onCollect).not.toHaveBeenCalled()

    system.spawn(500, 0, 13)
    system.spawn(500, 0, 14)

    expect(onCollect.mock.calls).toEqual([[13], [14]])
    expect(system.countAlive()).toBe(3)
  })

  it("ends with the gold of every coin once the flying ones arrive", () => {
    const { system, onCollect } = setup(3, 3)
    for (let pile = 0; pile < 8; pile++) system.spawn(500, 0, 4)

    runFrames(system, 40)

    expect(system.countAlive()).toBe(0)
    expect(collectedTotal(onCollect)).toBe(32)
  })
})

describe("KillCoinSystem countAlive and aliveTotal", () => {
  it("count the alive coins and their gold, resting or flying", () => {
    const { system } = setup()
    expect(system.countAlive()).toBe(0)
    expect(system.aliveTotal()).toBe(0)

    system.spawn(500, 0, 5)
    system.spawn(-500, 0, 7)
    system.update(KILL_COIN_REST_MS)
    system.spawn(0, 900, 11)

    expect(system.countAlive()).toBe(3)
    expect(system.aliveTotal()).toBe(23)
  })

  it("drop a coin once it has arrived", () => {
    const { system } = setup()
    system.spawn(30, 0, 5)
    system.spawn(4_000, 0, 7)
    system.update(KILL_COIN_REST_MS)

    runFrames(system, 2)

    expect(system.countAlive()).toBe(1)
    expect(system.aliveTotal()).toBe(7)
  })
})

describe("KillCoinSystem victory (FR-025)", () => {
  it("startVictoryPull() ends every rest at once", () => {
    const { scene, system } = setup()
    system.spawn(300, 0, 5)
    const [coin] = visibleCoins(scene)

    system.startVictoryPull()
    system.update(FRAME_MS)

    expect(coin.x).toBeLessThan(300)
  })

  it("coins spawned after startVictoryPull() skip the rest", () => {
    const { scene, system } = setup()
    system.startVictoryPull()
    system.spawn(300, 0, 5)
    const [coin] = visibleCoins(scene)

    system.update(FRAME_MS)

    expect(coin.x).toBeLessThan(300)
  })

  it("creditAllNow() counts the gold of every alive coin once and releases them", () => {
    const { system, onCollect } = setup()
    system.spawn(300, 0, 5)
    system.spawn(-300, 0, 7)
    system.update(KILL_COIN_REST_MS)
    system.spawn(0, 300, 11)

    system.creditAllNow()

    expect(onCollect).toHaveBeenCalledTimes(1)
    expect(onCollect).toHaveBeenCalledWith(23)
    expect(system.countAlive()).toBe(0)
    expect(system.aliveTotal()).toBe(0)
  })

  it("creditAllNow() then update() credits nothing more", () => {
    const { system, onCollect } = setup()
    system.spawn(30, 0, 5)
    system.spawn(300, 0, 7)
    system.update(KILL_COIN_REST_MS)

    system.creditAllNow()
    runFrames(system, 50)
    system.creditAllNow()

    expect(onCollect).toHaveBeenCalledTimes(1)
    expect(collectedTotal(onCollect)).toBe(12)
  })

  it("creditAllNow() with no coin alive counts nothing", () => {
    const { system, onCollect } = setup()

    system.creditAllNow()

    expect(onCollect).not.toHaveBeenCalled()
  })
})

describe("KillCoinSystem releaseAll (death, surrender, teardown)", () => {
  it("drops every coin without counting its gold", () => {
    const { scene, system, onCollect } = setup()
    system.spawn(30, 0, 5)
    system.spawn(300, 0, 7)
    system.update(KILL_COIN_REST_MS)

    system.releaseAll()
    runFrames(system, 50)
    system.creditAllNow()

    expect(onCollect).not.toHaveBeenCalled()
    expect(system.countAlive()).toBe(0)
    expect(system.aliveTotal()).toBe(0)
    expect(visibleCoins(scene)).toHaveLength(0)
  })
})

// Feature 021 (FR-014; research R7), as XpSystem: a coin never lands inside a rock.
describe("KillCoinSystem and obstacles", () => {
  const ROCK: ObstaclePiece = {
    frame: "rock",
    weight: 1,
    shape: { offsetX: 0, offsetY: 0, halfWidth: 30, halfHeight: 20, cornerRadius: 6 },
  }
  const rockField = () =>
    createObstacleField([{ x: 1000, y: 1000, pieceIndex: 0, flipX: false }], [ROCK])
  const distanceToRock = (point: { x: number; y: number }): number => {
    // The rock is a 60 x 40 rounded rectangle centred on (1000, 1000).
    const dx = Math.max(Math.abs(point.x - 1000) - 24, 0)
    const dy = Math.max(Math.abs(point.y - 1000) - 14, 0)
    return Math.hypot(dx, dy) - 6
  }

  it("lands a coin spawned inside a rock at least DROP_CLEARANCE_PX outside it", () => {
    const { scene, system } = setup()
    system.setObstacles(rockField())

    system.spawn(1005, 1002, 5)

    expect(distanceToRock(visibleCoins(scene)[0])).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX - 0.01)
  })

  it("keeps a coin where it is asked to with no field", () => {
    const { scene, system } = setup()
    system.setObstacles(null)

    system.spawn(1005, 1002, 5)

    expect(visibleCoins(scene).map(({ x, y }) => ({ x, y }))).toEqual([{ x: 1005, y: 1002 }])
  })

  it("resolveObstacles() moves an alive coin out of an obstacle that came back", () => {
    const { scene, system } = setup()
    const field = rockField()
    setArenaState(field, true, 1000, 1000, 200)
    system.setObstacles(field)
    system.spawn(1005, 1002, 5)
    expect(visibleCoins(scene)[0]).toMatchObject({ x: 1005, y: 1002 })

    setArenaState(field, false, 1000, 1000, 200)
    system.resolveObstacles()

    expect(distanceToRock(visibleCoins(scene)[0])).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX - 0.01)
  })

  it("resolveObstacles() does nothing with no field", () => {
    const { scene, system } = setup()
    system.spawn(1005, 1002, 5)

    system.resolveObstacles()

    expect(visibleCoins(scene)[0]).toMatchObject({ x: 1005, y: 1002 })
  })
})

describe("KillCoinSystem allocation guard (SC-008)", () => {
  it("creates no objects, tweens or timers in 1,000 frames of spawns, flights and pickups", () => {
    const { scene, system, onCollect } = setup()
    const creationsBefore = countSceneCreations(scene)

    for (let frame = 0; frame < 1_000; frame++) {
      if (frame % 5 === 0) system.spawn((frame % 7) * 90 - 300, (frame % 11) * 40 - 200, 3)
      system.update(FRAME_MS)
    }
    system.startVictoryPull()
    system.spawn(800, 800, 3)
    system.update(FRAME_MS)
    system.creditAllNow()

    expect(countSceneCreations(scene)).toBe(creationsBefore)
    expect(collectedTotal(onCollect)).toBe(201 * 3)
  })
})

// Feature 043 (T006): the heal placement keeps clear of the piles through this read-only accessor.
describe("KillCoinSystem.writePilePoints (feature 043)", () => {
  it("appends the alive piles after `count` points and returns the new count", () => {
    const { system } = setup()
    system.spawn(100, 50, 30)
    system.spawn(-20, 70, 30)
    const out = new Float32Array(8)
    out[0] = 5
    out[1] = 6

    const written = system.writePilePoints(out, 1)

    expect(written).toBe(3)
    expect(Array.from(out.slice(0, 6))).toEqual([5, 6, 100, 50, -20, 70])
  })

  it("stops when the buffer is full", () => {
    const { system } = setup()
    for (let pile = 0; pile < 3; pile++) system.spawn(pile * 10, 0, 1)
    expect(system.writePilePoints(new Float32Array(4), 0)).toBe(2)
  })
})
