import { describe, expect, it } from "vitest"
import type * as Phaser from "phaser"
import { Projectile, PROJECTILE_TEXTURE_KEY } from "@/game/entities/Projectile"
import type { ArrowFrameSize, ProjectileFireOptions } from "@/game/entities/Projectile"
import { ProjectilePool } from "@/game/pools/ProjectilePool"
import { ARROW_FRAME, EFFECTS_ATLAS_KEY } from "@/game/effects/effectAssets"
import { ARROW_LENGTH_PX } from "@/data/effectArt.config"
import { createSceneStub } from "../../helpers/phaserStub"
import type { createSpriteStub } from "../../helpers/phaserStub"

// Feature 019 T007: the arrow look of the pooled projectile (contracts/arrow-projectile.md).

const ARROW_FRAME_SIZE: ArrowFrameSize = {
  sourceWidth: 96,
  sourceHeight: 38,
  opaqueWidth: 92,
  opaqueHeight: 19,
}

const ARROW_SCALE = ARROW_LENGTH_PX / ARROW_FRAME_SIZE.sourceWidth
const HIT_HALF_LENGTH = (ARROW_FRAME_SIZE.opaqueWidth * ARROW_SCALE) / 2
const HIT_HALF_WIDTH = (ARROW_FRAME_SIZE.opaqueHeight * ARROW_SCALE) / 2
const BODY_WORLD_RADIUS = Math.ceil(Math.hypot(HIT_HALF_LENGTH, HIT_HALF_WIDTH))
const BODY_RADIUS = BODY_WORLD_RADIUS / ARROW_SCALE

type SpriteStub = ReturnType<typeof createSpriteStub>

const makeProjectile = () => {
  const scene = createSceneStub()
  const projectile = new Projectile(scene as unknown as Phaser.Scene, ARROW_FRAME_SIZE)
  // The stub's sprite is the only member the tests read back.
  const sprite = projectile.sprite as unknown as SpriteStub
  return { scene, projectile, sprite }
}

const fireOptions = (overrides: Partial<ProjectileFireOptions> = {}): ProjectileFireOptions => ({
  x: 10,
  y: 20,
  dirX: 0,
  dirY: 1,
  speed: 540,
  damage: 7,
  crit: false,
  rangeMs: 1400,
  ...overrides,
})

describe("Projectile arrow look (feature 019)", () => {
  it("draws an arrow: atlas frame, centred origin, turned along the flight, untinted, sized by ARROW_LENGTH_PX", () => {
    const { projectile, sprite } = makeProjectile()
    projectile.fire(
      fireOptions({
        look: "arrow",
        tint: 0x123456,
        scale: 3,
        dirX: 0.6,
        dirY: 0.8,
        piercesRemaining: 2,
      })
    )

    expect(sprite.setTexture).toHaveBeenCalledWith(EFFECTS_ATLAS_KEY, ARROW_FRAME)
    expect(sprite.setOrigin).toHaveBeenCalledWith(0.5, 0.5)
    expect(sprite.rotation).toBeCloseTo(Math.atan2(0.8, 0.6), 10)
    expect(sprite.scaleX).toBeCloseTo(ARROW_SCALE, 10)
    expect(sprite.scaleY).toBeCloseTo(ARROW_SCALE, 10)
    expect(sprite.setTint).not.toHaveBeenCalled()
    expect(sprite.clearTint).toHaveBeenCalled()
    expect(projectile.look).toBe("arrow")
    expect(projectile.dirX).toBe(0.6)
    expect(projectile.dirY).toBe(0.8)
    expect(projectile.piercesRemaining).toBe(2)
  })

  it("sets the hit rectangle to the drawn arrow and a whole-pixel enclosing body circle", () => {
    const { projectile, sprite } = makeProjectile()
    projectile.fire(fireOptions({ look: "arrow" }))

    expect(projectile.hitHalfLength).toBeCloseTo(HIT_HALF_LENGTH, 10)
    expect(projectile.hitHalfWidth).toBeCloseTo(HIT_HALF_WIDTH, 10)
    // The broad-phase circle: a whole world px radius (Arcade floors halfWidth), centred on the arrow.
    expect(BODY_WORLD_RADIUS).toBe(18)
    const body = sprite.body as unknown as { setCircle: { mock: { calls: unknown[][] } } }
    const lastCall = body.setCircle.mock.calls.at(-1)
    expect(lastCall?.[0]).toBeCloseTo(BODY_RADIUS, 10)
    expect(lastCall?.[1]).toBeCloseTo(ARROW_FRAME_SIZE.sourceWidth / 2 - BODY_RADIUS, 10)
    expect(lastCall?.[2]).toBeCloseTo(ARROW_FRAME_SIZE.sourceHeight / 2 - BODY_RADIUS, 10)
  })

  it("draws a crit arrow at exactly the size of a normal one, with the same hit rectangle and body", () => {
    const normal = makeProjectile()
    normal.projectile.fire(fireOptions({ look: "arrow", crit: false }))
    const crit = makeProjectile()
    crit.projectile.fire(fireOptions({ look: "arrow", crit: true }))

    expect(crit.sprite.scaleX).toBe(normal.sprite.scaleX)
    expect(crit.sprite.scaleY).toBe(normal.sprite.scaleY)
    expect(crit.projectile.hitHalfLength).toBe(normal.projectile.hitHalfLength)
    expect(crit.projectile.hitHalfWidth).toBe(normal.projectile.hitHalfWidth)
    const normalBody = normal.sprite.body as unknown as {
      setCircle: { mock: { calls: unknown[][] } }
    }
    const critBody = crit.sprite.body as unknown as { setCircle: { mock: { calls: unknown[][] } } }
    expect(critBody.setCircle.mock.calls.at(-1)).toEqual(normalBody.setCircle.mock.calls.at(-1))
    expect(crit.projectile.crit).toBe(true)
  })

  it("does not switch the texture again for a second arrow", () => {
    const { projectile, sprite } = makeProjectile()
    projectile.fire(fireOptions({ look: "arrow" }))
    projectile.reset()
    projectile.fire(fireOptions({ look: "arrow" }))
    expect(sprite.setTexture).toHaveBeenCalledTimes(1)
  })

  it("goes back to today's dot after an arrow: texture, body, default scale, tint, no hit rectangle", () => {
    const { projectile, sprite } = makeProjectile()
    projectile.fire(fireOptions({ look: "arrow" }))
    projectile.reset()
    projectile.fire(fireOptions({ crit: true, tint: 0xabcdef }))

    expect(sprite.setTexture).toHaveBeenLastCalledWith(PROJECTILE_TEXTURE_KEY)
    const body = sprite.body as unknown as { setCircle: { mock: { calls: unknown[][] } } }
    expect(body.setCircle.mock.calls.at(-1)).toEqual([5, 0, 0])
    expect(sprite.scaleX).toBe(1.35)
    expect(sprite.setTint).toHaveBeenCalledWith(0xabcdef)
    expect(projectile.look).toBe("dot")
    expect(projectile.hitHalfLength).toBe(0)
    expect(projectile.hitHalfWidth).toBe(0)
  })

  it("keeps the dot of a fresh projectile without touching its texture or body", () => {
    const { projectile, sprite } = makeProjectile()
    const body = sprite.body as unknown as { setCircle: { mock: { calls: unknown[][] } } }
    const circleCallsBefore = body.setCircle.mock.calls.length
    projectile.fire(fireOptions({ dirX: 1, dirY: 0 }))

    expect(sprite.setTexture).not.toHaveBeenCalled()
    expect(body.setCircle.mock.calls.length).toBe(circleCallsBefore)
    expect(sprite.scaleX).toBe(1)
    expect(sprite.clearTint).toHaveBeenCalled()
    expect(projectile.dirX).toBe(1)
    expect(projectile.dirY).toBe(0)
  })

  it("keeps the look on reset and sets velocity, damage, crit, lifetime and pierce for both looks", () => {
    for (const look of ["arrow", "dot"] as const) {
      const { projectile, sprite } = makeProjectile()
      projectile.fire(
        fireOptions({ look, crit: true, damage: 11, rangeMs: 100, dirX: 1, dirY: 0, speed: 300 })
      )
      const body = sprite.body as unknown as { setVelocity: { mock: { calls: unknown[][] } } }
      expect(body.setVelocity.mock.calls.at(-1)).toEqual([300, 0])
      expect(projectile.damage).toBe(11)
      expect(projectile.crit).toBe(true)
      expect(projectile.alive).toBe(true)
      expect(projectile.update(99)).toBe(true)
      expect(projectile.update(2)).toBe(false)

      projectile.reset()
      expect(projectile.look).toBe(look)
      expect(projectile.alive).toBe(false)
    }
  })
})

describe("ProjectilePool arrow frame (feature 019)", () => {
  it("reads the arrow frame size once and shares it with every projectile", () => {
    const scene = createSceneStub()
    scene.textures.getFrame.mockImplementation(() => ({
      realWidth: 96,
      realHeight: 38,
      cutWidth: 92,
      cutHeight: 19,
    }))
    const pool = new ProjectilePool(scene as unknown as Phaser.Scene, 4)
    const first = pool.acquire()
    const second = pool.acquire()
    first?.fire(fireOptions({ look: "arrow" }))
    second?.fire(fireOptions({ look: "arrow" }))

    expect(scene.textures.getFrame).toHaveBeenCalledTimes(1)
    expect(scene.textures.getFrame).toHaveBeenCalledWith(EFFECTS_ATLAS_KEY, ARROW_FRAME)
    expect(first?.hitHalfLength).toBeCloseTo(HIT_HALF_LENGTH, 10)
    expect(second?.hitHalfWidth).toBeCloseTo(HIT_HALF_WIDTH, 10)
  })
})
