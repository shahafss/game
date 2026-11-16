import { describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { Projectile, PROJECTILE_TEXTURE_KEY } from "@/game/entities/Projectile"
import type { ArrowFrameSize, ProjectileFireOptions } from "@/game/entities/Projectile"
import { ProjectilePool } from "@/game/pools/ProjectilePool"
import { ARROW_FRAME, EFFECTS_ATLAS_KEY } from "@/game/effects/effectAssets"
import { ARROW_LENGTH_PX } from "@/data/effectArt.config"
import {
  DAGGER_FRAME,
  DAGGER_MEGA_FRAME,
  FIREBALL_FRAMES,
  SHURIKEN_FRAME,
  SHURIKEN_MEGA_FRAME,
  SKILLS_ATLAS_KEY,
  WIND_FRAMES,
} from "@/game/effects/skillAssets"
import { CATCH_RADIUS_PX, MAX_FLIGHT_MS } from "@/data/activeSkills.config"
import {
  DAGGER_ART_ANGLE_DEG,
  DAGGER_BODY_RADIUS_PX,
  DAGGER_MEGA_BODY_RADIUS_PX,
  FIREBALL_ART_ANGLE_DEG,
  FIREBALL_BODY_RADIUS_PX,
  FIREBALL_FPS,
  SHURIKEN_BODY_RADIUS_PX,
  WIND_BODY_RADIUS_PX,
  WIND_FPS,
} from "@/data/skillArt.config"
import type { ActiveSkill } from "@/game/systems/ActiveSkillSystem"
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

  // Feature 036 (FR-025, research R11): the crit is rolled at each hit, so a projectile has no
  // `crit` field or fire option any more (was: "draws a crit arrow at exactly the size of a normal
  // one"; every arrow is drawn one size, so there is no crit look left to compare).
  it("has no crit field, and an arrow fired with the same options is drawn the same every time", () => {
    const first = makeProjectile()
    first.projectile.fire(fireOptions({ look: "arrow" }))
    const second = makeProjectile()
    second.projectile.fire(fireOptions({ look: "arrow", damage: 19.6 }))

    expect("crit" in first.projectile).toBe(false)
    expect(second.sprite.scaleX).toBe(first.sprite.scaleX)
    expect(second.projectile.hitHalfLength).toBe(first.projectile.hitHalfLength)
    expect(second.projectile.hitHalfWidth).toBe(first.projectile.hitHalfWidth)
    // The damage is kept as given (the bow's damage before the crit is unrounded)
    expect(second.projectile.damage).toBe(19.6)
    second.projectile.reset()
    expect("crit" in second.projectile).toBe(false)
    expect(second.projectile.damage).toBe(0)
  })

  // Feature 036: the dot's default scale is 1 (was crit ? 1.35 : 1; no hero projectile uses the dot)
  it("draws the dot at scale 1 unless the caller sets a scale", () => {
    const { projectile, sprite } = makeProjectile()
    projectile.fire(fireOptions({ scale: 2 }))
    expect(sprite.scaleX).toBe(2)
    projectile.reset()
    projectile.fire(fireOptions())
    expect(sprite.scaleX).toBe(1)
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
    // Feature 036: no crit option; the dot's default scale is 1 (was 1.35 for a crit)
    projectile.fire(fireOptions({ tint: 0xabcdef }))

    expect(sprite.setTexture).toHaveBeenLastCalledWith(PROJECTILE_TEXTURE_KEY)
    const body = sprite.body as unknown as { setCircle: { mock: { calls: unknown[][] } } }
    expect(body.setCircle.mock.calls.at(-1)).toEqual([5, 0, 0])
    expect(sprite.scaleX).toBe(1)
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

  // Feature 036: the crit option and field are gone (was "velocity, damage, crit, ...").
  it("keeps the look on reset and sets velocity, damage, lifetime and pierce for both looks", () => {
    for (const look of ["arrow", "dot"] as const) {
      const { projectile, sprite } = makeProjectile()
      projectile.fire(fireOptions({ look, damage: 11, rangeMs: 100, dirX: 1, dirY: 0, speed: 300 }))
      const body = sprite.body as unknown as { setVelocity: { mock: { calls: unknown[][] } } }
      expect(body.setVelocity.mock.calls.at(-1)).toEqual([300, 0])
      expect(projectile.damage).toBe(11)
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

// Feature 028 T016 (contracts/active-skills.md "Projectile seam"): active skill projectiles.
describe("Projectile active skill seam (feature 028)", () => {
  // The scene stub's skills frame is 77 x 429 (any frame that is not the arrow).
  const FRAME_WIDTH = 77
  const FRAME_HEIGHT = 429
  const makeSkill = (): ActiveSkill => ({
    id: "twin_fang",
    setLevel: vi.fn(),
    update: vi.fn(),
    clear: vi.fn(),
  })
  const bodyOf = (sprite: SpriteStub) =>
    sprite.body as unknown as {
      setCircle: { mock: { calls: number[][] } }
      setVelocity: { mock: { calls: number[][] } }
    }

  it("sets every active field on fire and resets them all for a later basic fire", () => {
    const { projectile, sprite } = makeProjectile()
    const skill = makeSkill()
    const returnTo = { x: 5, y: 6 }
    projectile.fire(
      fireOptions({
        look: "shuriken",
        activeSkill: skill,
        damageMultiplier: 1.5,
        mode: "ricochet",
        bounces: 3,
        spinRadPerS: 14,
        sizePx: 28,
        returnTo,
        outMs: 400,
      })
    )
    expect(projectile.activeSkill).toBe(skill)
    expect(projectile.damageMultiplier).toBe(1.5)
    expect(projectile.mode).toBe("ricochet")
    expect(projectile.bouncesLeft).toBe(3)
    expect(projectile.spinRadPerS).toBe(14)
    expect(projectile.phase).toBe("out")

    projectile.hitSprites.add({} as never)
    projectile.reset()
    expect(projectile.activeSkill).toBeNull()
    expect(projectile.mode).toBe("pierce")
    expect(projectile.bouncesLeft).toBe(0)

    // A later basic fire is today's dot (feature 036: no crit option; the dot's default scale is 1)
    projectile.fire(fireOptions())
    expect(projectile.activeSkill).toBeNull()
    expect(projectile.damageMultiplier).toBe(0)
    expect(projectile.mode).toBe("pierce")
    expect(projectile.bouncesLeft).toBe(0)
    expect(projectile.spinRadPerS).toBe(0)
    expect(projectile.phase).toBe("out")
    expect(projectile.look).toBe("dot")
    expect(projectile.damage).toBe(7)
    expect(projectile.hitSprites.size).toBe(0)
    expect(sprite.setTexture).toHaveBeenLastCalledWith(PROJECTILE_TEXTURE_KEY)
    expect(sprite.scaleX).toBe(1)
    // The spin and the animation of the earlier fire are gone
    projectile.update(100)
    expect(sprite.rotation).toBeCloseTo(Math.atan2(1, 0), 10)
    expect(sprite.setFrame).not.toHaveBeenCalled()
  })

  it("a basic fire straight after an active fire (no reset) puts every 028 field back to basic", () => {
    const { projectile, sprite } = makeProjectile()
    const returnTo = { x: 5, y: 6 }
    const activeOptions = fireOptions({
      look: "wind",
      activeSkill: makeSkill(),
      damageMultiplier: 1.5,
      mode: "boomerang",
      bounces: 3,
      spinRadPerS: 14,
      skillTag: 1,
      sizePx: 48,
      returnTo,
      outMs: 400,
      piercesRemaining: 2,
    })
    projectile.fire(activeOptions)
    projectile.hitSprites.add({} as never)
    projectile.update(100)
    expect(sprite.setFrame).toHaveBeenCalled()
    sprite.setFrame.mockClear()

    // No reset() in between: the pool releases a projectile, but fire must not rely on it.
    // Feature 036: no crit option; the dot's default scale is 1 (was 1.35 for a crit).
    projectile.fire(fireOptions())

    expect(projectile.activeSkill).toBeNull()
    expect(projectile.damageMultiplier).toBe(0)
    expect(projectile.mode).toBe("pierce")
    expect(projectile.bouncesLeft).toBe(0)
    expect(projectile.spinRadPerS).toBe(0)
    expect(projectile.skillTag).toBe(0)
    expect(projectile.phase).toBe("out")
    expect(projectile.piercesRemaining).toBe(0)
    expect(projectile.hitSprites.size).toBe(0)
    expect(projectile.look).toBe("dot")
    expect(sprite.scaleX).toBe(1)
    // No spin, no animation and no boomerang steering left over
    projectile.update(100)
    expect(sprite.rotation).toBeCloseTo(Math.atan2(1, 0), 10)
    expect(sprite.setFrame).not.toHaveBeenCalled()
    const body = sprite.body as unknown as { setVelocity: { mock: { calls: number[][] } } }
    expect(body.setVelocity.mock.calls.at(-1)).toEqual([0, 540])
  })

  it("redirect turns the velocity and starts a new range budget (a ricochet)", () => {
    const { projectile, sprite } = makeProjectile()
    projectile.fire(fireOptions({ look: "shuriken", sizePx: 28, rangeMs: 1000, skillTag: 2 }))
    expect(projectile.skillTag).toBe(2)
    projectile.update(900)

    projectile.redirect(1, 0, 500, 700)

    expect(projectile.dirX).toBe(1)
    expect(projectile.dirY).toBe(0)
    const body = sprite.body as unknown as { setVelocity: { mock: { calls: number[][] } } }
    expect(body.setVelocity.mock.calls.at(-1)).toEqual([500, 0])
    // The old budget (100 ms left) is replaced by 700 ms
    expect(projectile.update(600)).toBe(true)
    expect(projectile.update(200)).toBe(false)
    projectile.reset()
    expect(projectile.skillTag).toBe(0)
  })

  it("an arrow fire straight after a skill look draws the arrow and clears the skill's state", () => {
    const { projectile, sprite } = makeProjectile()
    projectile.fire(
      fireOptions({
        look: "shuriken",
        activeSkill: makeSkill(),
        mode: "ricochet",
        bounces: 2,
        spinRadPerS: 14,
        sizePx: 28,
      })
    )

    projectile.fire(fireOptions({ look: "arrow", dirX: 1, dirY: 0 }))

    expect(projectile.look).toBe("arrow")
    expect(sprite.setTexture).toHaveBeenLastCalledWith(EFFECTS_ATLAS_KEY, ARROW_FRAME)
    expect(sprite.scaleX).toBeCloseTo(ARROW_SCALE, 10)
    expect(sprite.rotation).toBeCloseTo(0, 10)
    expect(projectile.activeSkill).toBeNull()
    expect(projectile.mode).toBe("pierce")
    expect(projectile.bouncesLeft).toBe(0)
    expect(projectile.spinRadPerS).toBe(0)
    expect(projectile.hitHalfLength).toBeCloseTo(HIT_HALF_LENGTH, 10)
    projectile.update(100)
    expect(sprite.rotation).toBeCloseTo(0, 10)
  })

  it.each([
    ["dagger", DAGGER_FRAME, DAGGER_BODY_RADIUS_PX],
    ["daggerMega", DAGGER_MEGA_FRAME, DAGGER_MEGA_BODY_RADIUS_PX],
    ["shuriken", SHURIKEN_FRAME, SHURIKEN_BODY_RADIUS_PX],
    ["shurikenMega", SHURIKEN_MEGA_FRAME, SHURIKEN_BODY_RADIUS_PX],
    ["fireball", FIREBALL_FRAMES[0], FIREBALL_BODY_RADIUS_PX],
    ["wind", WIND_FRAMES[0], WIND_BODY_RADIUS_PX],
  ] as const)(
    "draws the %s look from the skills atlas with its body radius",
    (look, frame, radius) => {
      const { projectile, sprite } = makeProjectile()
      projectile.fire(fireOptions({ look, sizePx: 30, tint: 0x123456 }))

      expect(sprite.setTexture).toHaveBeenCalledWith(SKILLS_ATLAS_KEY, frame)
      expect(sprite.setOrigin).toHaveBeenCalledWith(0.5, 0.5)
      expect(projectile.look).toBe(look)
      const scale = 30 / FRAME_HEIGHT
      expect(sprite.scaleX).toBeCloseTo(scale, 10)
      expect(sprite.setTint).not.toHaveBeenCalled()
      const bodyRadius = radius / scale
      const [circleRadius, offsetX, offsetY] = bodyOf(sprite).setCircle.mock.calls.at(-1) ?? []
      expect(circleRadius).toBeCloseTo(bodyRadius, 9)
      expect(offsetX).toBeCloseTo(FRAME_WIDTH / 2 - bodyRadius, 9)
      expect(offsetY).toBeCloseTo(FRAME_HEIGHT / 2 - bodyRadius, 9)
      expect(projectile.hitHalfLength).toBe(0)
    }
  )

  it("turns a dagger along the flight minus the picture's own tilt", () => {
    const { projectile, sprite } = makeProjectile()
    projectile.fire(fireOptions({ look: "dagger", sizePx: 30, dirX: 0, dirY: 1 }))
    expect(sprite.rotation).toBeCloseTo(Math.PI / 2 - (DAGGER_ART_ANGLE_DEG * Math.PI) / 180, 10)

    projectile.fire(fireOptions({ look: "wind", sizePx: 48, dirX: 0, dirY: 1 }))
    expect(sprite.rotation).toBeCloseTo(Math.PI / 2, 10)
  })

  it("switches the texture only when the look changes", () => {
    const { projectile, sprite } = makeProjectile()
    projectile.fire(fireOptions({ look: "dagger", sizePx: 30 }))
    projectile.reset()
    projectile.fire(fireOptions({ look: "dagger", sizePx: 30 }))
    expect(sprite.setTexture).toHaveBeenCalledTimes(1)
    projectile.fire(fireOptions({ look: "shuriken", sizePx: 28 }))
    expect(sprite.setTexture).toHaveBeenCalledTimes(2)
  })

  it("spins by spinRadPerS in update", () => {
    const { projectile, sprite } = makeProjectile()
    projectile.fire(
      fireOptions({ look: "shuriken", sizePx: 28, spinRadPerS: 14, dirX: 1, dirY: 0 })
    )
    const startRotation = sprite.rotation
    projectile.update(100)
    expect(sprite.rotation).toBeCloseTo(startRotation + 1.4, 10)
    projectile.update(50)
    expect(sprite.rotation).toBeCloseTo(startRotation + 2.1, 10)
  })

  it("the red star (shurikenMega) spins like the shuriken", () => {
    const { projectile, sprite } = makeProjectile()
    projectile.fire(
      fireOptions({ look: "shurikenMega", sizePx: 36, spinRadPerS: 14, dirX: 1, dirY: 0 })
    )
    const startRotation = sprite.rotation
    projectile.update(100)
    expect(sprite.rotation).toBeCloseTo(startRotation + 1.4, 10)
  })

  it("advances an animated look's frames at its fps, looping, and starts again on the next fire", () => {
    const { projectile, sprite } = makeProjectile()
    projectile.fire(fireOptions({ look: "wind", sizePx: 48, rangeMs: 10_000 }))
    const frameMs = 1000 / WIND_FPS
    projectile.update(frameMs * 0.5)
    expect(sprite.setFrame).not.toHaveBeenCalled()
    projectile.update(frameMs * 0.6)
    expect(sprite.setFrame).toHaveBeenLastCalledWith(WIND_FRAMES[1])
    projectile.update(frameMs * (WIND_FRAMES.length - 1))
    expect(sprite.setFrame).toHaveBeenLastCalledWith(WIND_FRAMES[0])

    projectile.update(frameMs * 3)
    expect(sprite.frameName).not.toBe(WIND_FRAMES[0])
    projectile.reset()
    projectile.fire(fireOptions({ look: "wind", sizePx: 48 }))
    expect(sprite.setFrame).toHaveBeenLastCalledWith(WIND_FRAMES[0])

    const fireball = makeProjectile()
    fireball.projectile.fire(fireOptions({ look: "fireball", sizePx: 34, rangeMs: 10_000 }))
    fireball.projectile.update(1000 / FIREBALL_FPS + 1)
    expect(fireball.sprite.setFrame).toHaveBeenLastCalledWith(FIREBALL_FRAMES[1])
  })

  it("turns the fireball so its head (pointing left in the picture) leads the flight", () => {
    expect(FIREBALL_ART_ANGLE_DEG).toBe(180)
    const { projectile, sprite } = makeProjectile()
    projectile.fire(fireOptions({ look: "fireball", sizePx: 34, dirX: 0, dirY: 1 }))
    expect(sprite.rotation).toBeCloseTo(Math.PI / 2 - (FIREBALL_ART_ANGLE_DEG * Math.PI) / 180, 10)
  })

  it("loops the 8 Fire Spell frames of the fireball at 16 fps", () => {
    expect(FIREBALL_FRAMES).toHaveLength(8)
    expect(FIREBALL_FPS).toBe(16)
  })

  it("does not animate or spin a static look", () => {
    const { projectile, sprite } = makeProjectile()
    projectile.fire(fireOptions({ look: "dagger", sizePx: 30, rangeMs: 10_000 }))
    projectile.update(500)
    expect(sprite.setFrame).not.toHaveBeenCalled()
  })

  describe("boomerang mode", () => {
    const OUT_MS = 450
    const STEP_MS = 1000 / 60

    const throwBoomerang = (returnTo: { x: number; y: number }) => {
      const made = makeProjectile()
      made.projectile.fire(
        fireOptions({
          look: "wind",
          sizePx: 48,
          mode: "boomerang",
          speed: 600,
          outMs: OUT_MS,
          rangeMs: 450,
          x: 0,
          y: 0,
          dirX: 1,
          dirY: 0,
          returnTo,
          activeSkill: makeSkill(),
        })
      )
      return made
    }

    /** Runs the boomerang like the physics step would: update, then move by the body velocity. */
    const fly = (made: ReturnType<typeof makeProjectile>, untilMs: number) => {
      let elapsedMs = 0
      let alive = true
      const calls = bodyOf(made.sprite).setVelocity.mock.calls
      while (alive && elapsedMs < untilMs) {
        alive = made.projectile.update(STEP_MS)
        elapsedMs += STEP_MS
        const [vx, vy] = calls.at(-1) ?? [0, 0]
        made.sprite.x += (vx * STEP_MS) / 1000
        made.sprite.y += (vy * STEP_MS) / 1000
      }
      return { alive, elapsedMs }
    }

    it("flies out for outMs, then homes back and ends within the catch radius", () => {
      const hero = { x: 0, y: 0 }
      const made = throwBoomerang(hero)
      const staleHit = {} as never
      made.projectile.hitSprites.add(staleHit)

      const out = fly(made, OUT_MS - STEP_MS * 2)
      expect(out.alive).toBe(true)
      expect(made.projectile.phase).toBe("out")
      expect(made.projectile.hitSprites.has(staleHit)).toBe(true)
      expect(made.sprite.x).toBeGreaterThan(100)
      const farthestX = made.sprite.x

      const back = fly(made, MAX_FLIGHT_MS)
      expect(made.projectile.phase).toBe("back")
      expect(made.projectile.hitSprites.size).toBe(0)
      expect(back.alive).toBe(false)
      expect(back.elapsedMs).toBeLessThan(MAX_FLIGHT_MS)
      expect(Math.hypot(made.sprite.x - hero.x, made.sprite.y - hero.y)).toBeLessThanOrEqual(
        CATCH_RADIUS_PX + 700 * (STEP_MS / 1000)
      )
      expect(farthestX).toBeGreaterThan(0)
    })

    it("follows the live hero position on the way back", () => {
      const hero = { x: 0, y: 0 }
      const made = throwBoomerang(hero)
      fly(made, OUT_MS + STEP_MS)
      hero.y = 300
      fly(made, STEP_MS * 3)
      const [, vy] = bodyOf(made.sprite).setVelocity.mock.calls.at(-1) ?? []
      expect(vy).toBeGreaterThan(0)
    })

    it("ends after MAX_FLIGHT_MS when the hero is never reached", () => {
      const made = throwBoomerang({ x: 1_000_000, y: 0 })
      const result = fly(made, MAX_FLIGHT_MS + 1000)
      expect(result.alive).toBe(false)
      expect(result.elapsedMs).toBeGreaterThanOrEqual(MAX_FLIGHT_MS)
      expect(result.elapsedMs).toBeLessThan(MAX_FLIGHT_MS + 2 * STEP_MS)
    })
  })
})
