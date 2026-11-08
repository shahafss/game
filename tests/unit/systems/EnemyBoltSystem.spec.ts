import { describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { EnemyBoltSystem } from "@/game/systems/EnemyBoltSystem"
import { ENEMY_BOLT_POOL_SIZE } from "@/data/enemyTypes.config"
import { ProjectilePool } from "@/game/pools/ProjectilePool"
import { createSceneStub } from "../../helpers/phaserStub"

// Feature 016 T008 (research R6; FR-005, FR-020): 200 bolt images are created once from one
// texture; the bolts live in typed arrays and hit the hero once each.

const makeScene = () => {
  const images: Array<{
    setDepth: ReturnType<typeof vi.fn>
    setPosition: ReturnType<typeof vi.fn>
    setVisible: ReturnType<typeof vi.fn>
    setActive: ReturnType<typeof vi.fn>
  }> = []
  const add = {
    image: vi.fn(() => {
      const image = {
        setDepth: vi.fn(),
        setPosition: vi.fn(),
        setVisible: vi.fn(),
        setActive: vi.fn(),
      }
      images.push(image)
      return image
    }),
  }
  const graphics = {
    fillStyle: vi.fn(),
    fillCircle: vi.fn(),
    generateTexture: vi.fn(),
    destroy: vi.fn(),
  }
  const make = { graphics: vi.fn(() => graphics) }
  const textures = { exists: vi.fn(() => false) }
  const scene = { add, make, textures }
  return { scene: scene as unknown as Phaser.Scene, images, add, graphics }
}

const makeSystem = (capacity?: number) => {
  const built = makeScene()
  const onHeroHit = vi.fn()
  const system = new EnemyBoltSystem(built.scene, onHeroHit, capacity)
  return { ...built, system, onHeroHit }
}

describe("EnemyBoltSystem", () => {
  it("creates 200 images and one texture at construction, and nothing later", () => {
    const { system, add, graphics } = makeSystem()
    expect(add.image).toHaveBeenCalledTimes(ENEMY_BOLT_POOL_SIZE)
    expect(graphics.generateTexture).toHaveBeenCalledTimes(1)
    system.fire(0, 0, 100, 0, 5)
    system.update(16, 500, 500)
    system.clearAll()
    expect(add.image).toHaveBeenCalledTimes(ENEMY_BOLT_POOL_SIZE)
    expect(graphics.generateTexture).toHaveBeenCalledTimes(1)
  })

  it("fire returns false when every slot is alive", () => {
    const { system } = makeSystem(2)
    expect(system.fire(0, 0, 100, 0, 5)).toBe(true)
    expect(system.fire(0, 0, 100, 0, 5)).toBe(true)
    expect(system.fire(0, 0, 100, 0, 5)).toBe(false)
    expect(system.aliveCount).toBe(2)
  })

  it("update moves the images and shows them", () => {
    const { system, images } = makeSystem(3)
    system.fire(0, 0, 100, 0, 5)
    system.update(1000, 0, 500)
    expect(images[0].setVisible).toHaveBeenLastCalledWith(true)
    const [x, y] = images[0].setPosition.mock.calls.at(-1) as [number, number]
    expect(x).toBeCloseTo(160)
    expect(y).toBeCloseTo(0)
    // Only the live bolt's image moved.
    expect(images[1].setPosition).not.toHaveBeenCalled()
  })

  it("calls onHeroHit with the damage once per hit", () => {
    const { system, onHeroHit } = makeSystem(3)
    system.fire(0, 0, 100, 0, 7)
    system.fire(0, 0, 100, 0, 9)
    // Hero stands on the path 160 px away: both bolts arrive together.
    system.update(1000, 160, 0)
    expect(onHeroHit).toHaveBeenCalledTimes(1)
    expect(onHeroHit).toHaveBeenCalledWith(7)
    // The second bolt is still alive and hits on the next step.
    system.update(16, 160, 0)
    expect(onHeroHit).toHaveBeenCalledTimes(2)
    expect(onHeroHit).toHaveBeenLastCalledWith(9)
    system.update(16, 160, 0)
    expect(onHeroHit).toHaveBeenCalledTimes(2)
    expect(system.aliveCount).toBe(0)
  })

  it("does not hit a hero who is out of the way, and the bolt expires", () => {
    const { system, onHeroHit, images } = makeSystem(2)
    system.fire(0, 0, 100, 0, 7)
    system.update(1000, 0, 400)
    system.update(2100, 0, 400)
    expect(onHeroHit).not.toHaveBeenCalled()
    expect(system.aliveCount).toBe(0)
    expect(images[0].setVisible).toHaveBeenLastCalledWith(false)
  })

  it("clearAll hides every bolt", () => {
    const { system, images } = makeSystem(3)
    system.fire(0, 0, 100, 0, 5)
    system.fire(0, 0, 0, 100, 5)
    system.update(16, 900, 900)
    system.clearAll()
    expect(system.aliveCount).toBe(0)
    expect(images[0].setVisible).toHaveBeenLastCalledWith(false)
    expect(images[1].setVisible).toHaveBeenLastCalledWith(false)
  })

  it("hits at step end: a step of the scene's capped delta cannot tunnel past a distant hero", () => {
    // 160 px/s x 0.05 s = 8 px per capped step, smaller than the hit radius (13 + 6).
    const { system, onHeroHit } = makeSystem(1)
    system.fire(0, 0, 100, 0, 3)
    for (let step = 0; step < 40; step++) system.update(50, 160, 0)
    expect(onHeroHit).toHaveBeenCalledTimes(1)
  })
})

// Feature 029 T007: projectiles are built as a run needs them, so they can join the display list
// after the bolts. Bolts must not share the projectile depth, or the order would depend on creation.
describe("EnemyBoltSystem depth (feature 029)", () => {
  it("draws above the projectiles, whenever either was created", () => {
    const { images } = makeSystem(1)
    const boltDepth = images[0].setDepth.mock.calls[0][0] as number
    const projectiles = new ProjectilePool(createSceneStub() as unknown as Phaser.Scene, 1, 1)
    const projectileDepth = (
      projectiles.pool.all[0].sprite as unknown as { setDepth: ReturnType<typeof vi.fn> }
    ).setDepth.mock.calls[0][0] as number

    expect(boltDepth).toBeGreaterThan(projectileDepth)
  })
})
