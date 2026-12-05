import { afterEach, describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { WindBoomerang } from "@/game/systems/actives/WindBoomerang"
import { SkillHits } from "@/game/systems/skills/skillHits"
import type { AreaHit } from "@/game/systems/skills/skillHits"
import { Projectile } from "@/game/entities/Projectile"
import type { ArrowFrameSize } from "@/game/entities/Projectile"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import {
  ACTIVE_SPAWN_OFFSET_PX,
  CATCH_RADIUS_PX,
  MAX_FLIGHT_MS,
  TYPHOON,
  TYPHOON_POOL_SIZE,
  WIND_BOOMERANG_LEVELS,
} from "@/data/activeSkills.config"
import { fanAngle, typhoonPointAt } from "@/data/activeSkills.rules"
import type { Point2 } from "@/data/activeSkills.rules"
import { skillHitDamage } from "@/data/specialSkills.rules"
import {
  TYPHOON_DEPTH,
  TYPHOON_FADE_IN_MS,
  TYPHOON_FADE_OUT_MS,
  TYPHOON_FPS,
  TYPHOON_VISIBLE_WIDTH_PER_RADIUS,
  WIND_BODY_RADIUS_PX,
  WIND_FPS,
} from "@/data/skillArt.config"
import { SKILLS_ATLAS_KEY, TYPHOON_FRAMES, WIND_FRAMES } from "@/game/effects/skillAssets"
import { MAX_SKILL_LEVEL } from "@/data/skills.catalog"
import {
  createSceneStub,
  PHONE_VIEW_AT_ORIGIN,
  setStubWorldView,
} from "../../../helpers/phaserStub"
import type { createSpriteStub } from "../../../helpers/phaserStub"
import {
  asBoss,
  asEnemy,
  asProjectile,
  makeActiveContext,
  makeFakeProjectile,
  makeTarget,
  runSkill,
} from "../../../helpers/activeSkillHarness"
import type { TargetStub } from "../../../helpers/activeSkillHarness"
import {
  TARGET_RADIUS_PX,
  TYPHOON_TARGET_DISTANCE_PX,
  singleTargetRate,
  typhoonTicksOnTarget,
} from "../../data/helpers/singleTargetRate"
import type { FanRow, TyphoonRow } from "../../data/helpers/singleTargetRate"

// Feature 028 T021 (FR-008; research R5; data-model §5): Wind Boomerang. Revision 2 (T041): level 5
// is the Typhoon, no crescents.

afterEach(() => {
  vi.restoreAllMocks()
})

const makeWind = (level: number, options: Parameters<typeof makeActiveContext>[0] = {}) => {
  const harness = makeActiveContext(options)
  const skill = new WindBoomerang(harness.context)
  skill.setLevel(level)
  return { ...harness, skill }
}

describe("Wind Boomerang revision 1 sizes (data-model section 5)", () => {
  it("draws the crescents 1.5 times larger and hits with a bigger body; the table has 4 rows", () => {
    expect(WIND_BOOMERANG_LEVELS.map((level) => level.sizePx)).toEqual([72, 75, 78, 81])
    expect(WIND_BODY_RADIUS_PX).toBe(30)
  })
})

describe("Wind Boomerang cast", () => {
  it.each([1, 2, 3, 4])(
    "level %i throws its count of boomerang crescents at the nearest target",
    (level) => {
      const config = WIND_BOOMERANG_LEVELS[level - 1]
      const { skill, shots, player } = makeWind(level, { enemies: [makeTarget(0, 300)] })

      runSkill(skill, config.cooldownMs - 10)
      expect(shots).toHaveLength(0)
      runSkill(skill, 10)

      expect(shots).toHaveLength(config.count)
      shots.forEach((shot, index) => {
        const angle = fanAngle(index, config.count, config.spreadDeg, Math.PI / 2)
        expect(shot.dirX).toBeCloseTo(Math.cos(angle), 9)
        expect(shot.dirY).toBeCloseTo(Math.sin(angle), 9)
        expect(shot.x).toBeCloseTo(Math.cos(angle) * ACTIVE_SPAWN_OFFSET_PX, 9)
        expect(shot.y).toBeCloseTo(Math.sin(angle) * ACTIVE_SPAWN_OFFSET_PX, 9)
        expect(shot.mode).toBe("boomerang")
        expect(shot.look).toBe("wind")
        expect(shot.speed).toBe(config.speed)
        expect(shot.outMs).toBe(config.outMs)
        expect(shot.sizePx).toBe(config.sizePx)
        expect(shot.damageMultiplier).toBe(config.multiplier)
        expect(shot.rangeMs).toBe(MAX_FLIGHT_MS)
        expect(shot.activeSkill).toBe(skill)
        // A live reference to the hero, not a copy of his position
        expect(shot.returnTo).toBe(player.container)
      })
    }
  )

  it("with no target it throws nothing, keeps the cooldown and throws when one appears", () => {
    const { skill, shots, enemies } = makeWind(1)

    runSkill(skill, 5_000)
    expect(shots).toHaveLength(0)
    enemies.push(makeTarget(200, 0))
    runSkill(skill, 10)

    expect(shots).toHaveLength(1)
  })

  it("a cooldownFactor of 0.7 shortens the period by 30%", () => {
    const { skill, shots } = makeWind(1, { enemies: [makeTarget(200, 0)] })

    runSkill(skill, 1_250, { cooldownFactor: 0.7 })
    expect(shots).toHaveLength(0)
    runSkill(skill, 20, { cooldownFactor: 0.7 })

    expect(shots).toHaveLength(1)
  })

  it("throws at a closer enemy instead of a farther boss", () => {
    const { skill, shots } = makeWind(1, {
      enemies: [makeTarget(0, 100)],
      bosses: [makeTarget(300, 0)],
    })

    runSkill(skill, 1_800)

    expect(shots[0].dirY).toBeCloseTo(1, 9)
  })
})

describe("Wind Boomerang hits", () => {
  it("deals skillHitDamage with one crit roll, reports the damage and the kill, and keeps flying", () => {
    const enemy = makeTarget(100, 0, true)
    const { skill, callbacks } = makeWind(1, {
      enemies: [enemy],
      rolls: [0.1],
      atk: 50,
      critChance: 0.5,
      critRollChance: 0.5, // feature 036: the roll uses critRollChance, not critChance
    })
    const crescent = makeFakeProjectile(100, 0)
    crescent.damageMultiplier = 0.8

    const released = skill.resolveHit(asProjectile(crescent), asEnemy(enemy), false, false)

    const damage = skillHitDamage(50, 0.8, true, 2)
    expect(released).toBe(false)
    expect(enemy.applyDamage).toHaveBeenCalledWith(damage)
    expect(callbacks.onDamageDealt).toHaveBeenCalledWith(100, 0, damage, true)
    expect(callbacks.onEnemyKilled).toHaveBeenCalledWith(enemy)
  })

  it("rolls the crit at critRollChance, not at critChance (feature 036)", () => {
    const enemy = makeTarget(100, 0)
    const { skill, callbacks } = makeWind(1, {
      enemies: [enemy],
      rolls: [0.4, 0.2],
      atk: 50,
      critChance: 0.9,
      critRollChance: 0.3,
    })
    const crescent = makeFakeProjectile(100, 0)
    crescent.damageMultiplier = 1

    skill.resolveHit(asProjectile(crescent), asEnemy(enemy), false, false)
    skill.resolveHit(asProjectile(crescent), asEnemy(enemy), false, false)

    expect(enemy.applyDamage).toHaveBeenNthCalledWith(1, skillHitDamage(50, 1, false, 2))
    expect(enemy.applyDamage).toHaveBeenNthCalledWith(2, skillHitDamage(50, 1, true, 2))
    expect(callbacks.onDamageDealt.mock.calls.map((call) => call[3])).toEqual([false, true])
  })

  it("hits a boss like an enemy", () => {
    const boss = makeTarget(100, 0, true)
    const { skill, callbacks } = makeWind(1, { bosses: [boss] })
    const crescent = makeFakeProjectile(100, 0)
    crescent.damageMultiplier = 1

    expect(skill.resolveHit(asProjectile(crescent), asBoss(boss), true, false)).toBe(false)

    expect(boss.applyDamage).toHaveBeenCalledTimes(1)
    expect(callbacks.onBossKilled).toHaveBeenCalledWith(boss)
  })

  it("a shield block deals no damage and ends the throw", () => {
    const shield = makeTarget(100, 0)
    const { skill } = makeWind(1, { enemies: [shield] })

    expect(
      skill.resolveHit(asProjectile(makeFakeProjectile(100, 0)), asEnemy(shield), false, true)
    ).toBe(true)

    expect(shield.applyDamage).not.toHaveBeenCalled()
  })
})

// ─── A real projectile flown through a small stand-in for the scene's hit handling ───────────────

type SpriteStub = ReturnType<typeof createSpriteStub>

const ARROW_FRAME_SIZE: ArrowFrameSize = {
  sourceWidth: 96,
  sourceHeight: 38,
  opaqueWidth: 92,
  opaqueHeight: 19,
}
const STEP_MS = 1000 / 60

/**
 * Throws the crescents of one cast as real `Projectile`s and flies them: each frame the projectile
 * updates, moves by its body velocity, and overlapping targets are handed to the skill the way
 * RunScene does (the double-hit guard, then `resolveHit`; the return value decides the release).
 */
const flyCast = (
  level: number,
  targets: TargetStub[],
  options: { heroMoves?: (frameMs: number, hero: { x: number; y: number }) => void } = {}
) => {
  const scene = createSceneStub()
  const harness = makeActiveContext({ enemies: targets, rolls: [] })
  const flying: Projectile[] = []
  harness.context.projectiles = {
    acquire: () => {
      const projectile = new Projectile(scene as unknown as Phaser.Scene, ARROW_FRAME_SIZE)
      flying.push(projectile)
      return projectile
    },
    release: () => undefined,
  } as unknown as ProjectilePool
  const skill = new WindBoomerang(harness.context)
  skill.setLevel(level)
  // Cast on the first frame
  skill.update(WIND_BOOMERANG_LEVELS[level - 1].cooldownMs, 1)

  const hits: { target: TargetStub; frameMs: number; phase: string }[] = []
  const releasedAtMs: number[] = []
  const alive = new Set(flying)
  const hero = harness.player.container
  let frameMs = 0
  while (alive.size > 0 && frameMs < MAX_FLIGHT_MS + 500) {
    frameMs += STEP_MS
    options.heroMoves?.(frameMs, hero)
    for (const projectile of [...alive]) {
      const sprite = projectile.sprite as unknown as SpriteStub
      if (!projectile.update(STEP_MS)) {
        alive.delete(projectile)
        releasedAtMs.push(frameMs)
        projectile.reset()
        continue
      }
      const body = sprite.body as unknown as { setVelocity: { mock: { calls: number[][] } } }
      const [vx, vy] = body.setVelocity.mock.calls.at(-1) ?? [0, 0]
      sprite.x += (vx * STEP_MS) / 1000
      sprite.y += (vy * STEP_MS) / 1000
      for (const target of targets) {
        const reach = WIND_BODY_RADIUS_PX + TARGET_RADIUS_PX
        if (Math.hypot(target.sprite.x - sprite.x, target.sprite.y - sprite.y) > reach) continue
        if (projectile.hitSprites.has(target.sprite as never)) continue
        projectile.hitSprites.add(target.sprite as never)
        hits.push({ target, frameMs, phase: projectile.phase })
        if (skill.resolveHit(projectile, asEnemy(target), false, false)) {
          alive.delete(projectile)
          releasedAtMs.push(frameMs)
          projectile.reset()
          break
        }
      }
    }
  }
  return { hits, releasedAtMs, projectiles: flying, hero, frameMs }
}

describe("Wind Boomerang flight", () => {
  it("one enemy on the path is hit once going out and once coming back", () => {
    const enemy = makeTarget(150, 0)

    const { hits } = flyCast(1, [enemy])

    expect(hits.map((hit) => hit.phase)).toEqual(["out", "back"])
    expect(enemy.applyDamage).toHaveBeenCalledTimes(2)
  })

  it("is released at the hero within the catch radius", () => {
    const { releasedAtMs, projectiles, frameMs, hero } = flyCast(1, [makeTarget(150, 0)])

    expect(releasedAtMs).toHaveLength(1)
    expect(frameMs).toBeLessThan(MAX_FLIGHT_MS)
    const sprite = projectiles[0].sprite as unknown as SpriteStub
    // reset() hides it; the last position it flew to is within the catch radius plus a step
    expect(Math.hypot(sprite.x - hero.x, sprite.y - hero.y)).toBeLessThanOrEqual(
      CATCH_RADIUS_PX + 700 * (STEP_MS / 1000)
    )
  })

  it("is released after MAX_FLIGHT_MS when it never gets back to the hero", () => {
    const { releasedAtMs } = flyCast(1, [makeTarget(150, 0)], {
      // The hero runs away faster than the crescent returns
      heroMoves: (_frameMs, hero) => {
        hero.x -= 12
      },
    })

    expect(releasedAtMs).toHaveLength(1)
    expect(releasedAtMs[0]).toBeGreaterThanOrEqual(MAX_FLIGHT_MS)
    expect(releasedAtMs[0]).toBeLessThan(MAX_FLIGHT_MS + 2 * STEP_MS)
  })

  it("the crescent animates its frames in a loop at 30 fps", () => {
    const scene = createSceneStub()
    const projectile = new Projectile(scene as unknown as Phaser.Scene, ARROW_FRAME_SIZE)
    const sprite = projectile.sprite as unknown as SpriteStub
    projectile.fire({
      x: 0,
      y: 0,
      dirX: 1,
      dirY: 0,
      speed: 600,
      damage: 0,
      // Feature 036: no `crit` fire option any more (the crit is rolled at each hit)
      rangeMs: MAX_FLIGHT_MS,
      look: "wind",
      mode: "boomerang",
      sizePx: 48,
      outMs: 450,
      returnTo: { x: 0, y: 0 },
      activeSkill: makeWind(1).skill,
    })

    const frames: string[] = []
    const frameMs = 1000 / WIND_FPS
    for (let frame = 1; frame <= WIND_FRAMES.length + 3; frame++) {
      projectile.update(frameMs)
      frames.push(sprite.frameName ?? "")
    }
    const setFrame = (sprite as unknown as { setFrame: { mock: { calls: string[][] } } }).setFrame
    const shown = setFrame.mock.calls.map((call) => call[0])
    expect(shown.slice(0, 3)).toEqual([WIND_FRAMES[1], WIND_FRAMES[2], WIND_FRAMES[3]])
    // It wraps back to the first frame after the last one
    expect(shown).toContain(WIND_FRAMES[0])
    expect(frames).toHaveLength(WIND_FRAMES.length + 3)
  })
})

// ─── Typhoon (level 5, revision 2; data-model §5 Revision 2) ─────────────────────────────────────

const REAL_HIT_AREA = SkillHits.prototype.hitArea

interface TyphoonSpriteView {
  visible: boolean
  alpha: number
  x: number
  y: number
  scaleX: number
  depth: number
  frameName?: string
}

/** The Typhoon at level 5, with every area hit recorded as a copy (and still carried out). */
const makeTyphoon = (options: Parameters<typeof makeActiveContext>[0] = {}) => {
  const scene = createSceneStub()
  const harness = makeActiveContext({ ...options, scene })
  const areaHits: AreaHit[] = []
  vi.spyOn(SkillHits.prototype, "hitArea").mockImplementation(function (this: SkillHits, hit) {
    areaHits.push({ ...hit })
    REAL_HIT_AREA.call(this, hit)
  })
  const skill = new WindBoomerang(harness.context)
  skill.setLevel(5)
  const sprites = (): TyphoonSpriteView[] =>
    vi.mocked(scene.add.sprite).mock.results.map((result) => result.value as TyphoonSpriteView)
  const visible = (): TyphoonSpriteView[] => sprites().filter((sprite) => sprite.visible)
  return { ...harness, skill, scene, areaHits, sprites, visible }
}

/**
 * Sends one typhoon (the cooldown is reached on the last frame) and returns the elapsed time of
 * that frame. Later frames use a huge cooldown factor, so no second typhoon starts.
 */
const sendOne = (skill: WindBoomerang): number => runSkill(skill, TYPHOON.intervalMs)
const ageTo = (skill: WindBoomerang, castAtMs: number, ageMs: number, stepMs = 5): number =>
  runSkill(skill, ageMs, { stepMs, cooldownFactor: 1_000, startMs: castAtMs })

describe("Typhoon pool and levels", () => {
  it("the table has 4 rows, the Typhoon numbers are the start values and the pool is 5", () => {
    expect(WIND_BOOMERANG_LEVELS).toHaveLength(4)
    expect(TYPHOON).toEqual({
      intervalMs: 750,
      lifeMs: 1_500,
      speedPxPerS: 110,
      radiusPx: 60,
      tickMs: 250,
      multiplier: 1.4,
    })
    expect(TYPHOON_POOL_SIZE).toBe(5)
  })

  it("builds the typhoon sprites on the first setLevel(5) only, never for levels 1-4", () => {
    const low = makeActiveContext({ scene: createSceneStub() })
    const lowSkill = new WindBoomerang(low.context)
    for (const level of [1, 2, 3, 4]) lowSkill.setLevel(level)
    const lowScene = low.context.scene as unknown as ReturnType<typeof createSceneStub>
    expect(lowScene.add.sprite).not.toHaveBeenCalled()

    const { sprites, skill, scene } = makeTyphoon()
    expect(sprites()).toHaveLength(TYPHOON_POOL_SIZE)
    expect(vi.mocked(scene.add.sprite).mock.calls[0].slice(2)).toEqual([
      SKILLS_ATLAS_KEY,
      TYPHOON_FRAMES[0],
    ])
    skill.setLevel(5)
    expect(sprites()).toHaveLength(TYPHOON_POOL_SIZE)
    expect(sprites().every((sprite) => !sprite.visible && sprite.depth === TYPHOON_DEPTH)).toBe(
      true
    )
  })

  it("clamps the level with MAX_SKILL_LEVEL", () => {
    const harness = makeActiveContext({ scene: createSceneStub() })
    const skill = new WindBoomerang(harness.context)
    skill.setLevel(MAX_SKILL_LEVEL + 3)
    runSkill(skill, TYPHOON.intervalMs)

    expect(harness.shots).toHaveLength(0)
    expect(harness.context.scene.add.sprite).toHaveBeenCalledTimes(TYPHOON_POOL_SIZE)
  })
})

describe("Typhoon send", () => {
  it("level 5 fires no crescent, with or without enemies", () => {
    const { skill, shots } = makeTyphoon({ enemies: [makeTarget(0, 300)] })

    runSkill(skill, 3_000)

    expect(shots).toHaveLength(0)
  })

  it("sends one typhoon every intervalMs at the hero, whether or not an enemy is in range", () => {
    const { skill, areaHits, visible, player } = makeTyphoon({ rolls: [0.25] })
    player.container.x = 40
    player.container.y = -20

    runSkill(skill, TYPHOON.intervalMs - 10)
    expect(visible()).toHaveLength(0)
    runSkill(skill, 10, { startMs: TYPHOON.intervalMs - 10 })

    expect(visible()).toHaveLength(1)
    // The spawn frame ticks at the hero's body point
    expect(areaHits).toHaveLength(1)
    expect([areaHits[0].centreX, areaHits[0].centreY]).toEqual([40, -20])
  })

  it("a cooldownFactor shortens the period", () => {
    const { skill, visible } = makeTyphoon()

    runSkill(skill, TYPHOON.intervalMs * 0.5 - 10, { cooldownFactor: 0.5 })
    expect(visible()).toHaveLength(0)
    runSkill(skill, 20, { cooldownFactor: 0.5, startMs: 1_000 })

    expect(visible()).toHaveLength(1)
  })

  it("goes in the direction random() x 2 PI, in a straight line at 110 px/s", () => {
    const { skill, areaHits } = makeTyphoon({ rolls: [0.125] })
    const angle = 0.125 * Math.PI * 2
    const castAt = sendOne(skill)

    ageTo(skill, castAt, TYPHOON.lifeMs)

    expect(areaHits).toHaveLength(6)
    const expected: Point2 = { x: 0, y: 0 }
    areaHits.forEach((hit, index) => {
      typhoonPointAt(index * TYPHOON.tickMs, Math.cos(angle), Math.sin(angle), expected)
      expect(hit.centreX).toBeCloseTo(expected.x, 9)
      expect(hit.centreY).toBeCloseTo(expected.y, 9)
    })
    // 27.5 px per tick along the line
    expect(Math.hypot(areaHits[1].centreX, areaHits[1].centreY)).toBeCloseTo(27.5, 9)
  })

  it("the start point is the hero's position at the send; later hero moves do not drag it", () => {
    const { skill, areaHits, player } = makeTyphoon({ rolls: [0] })
    player.container.x = 100
    const castAt = sendOne(skill)

    player.container.x = 900
    ageTo(skill, castAt, 500)

    expect(areaHits.map((hit) => hit.centreX)).toEqual([100, 127.5, 155])
  })
})

describe("Typhoon ticks", () => {
  it("ticks at ages 0, 250, ..., 1250 (6 ticks, none at 1500) through hitArea with the Typhoon numbers", () => {
    const { skill, areaHits } = makeTyphoon({ rolls: [0] })
    const castAt = sendOne(skill)
    expect(areaHits).toHaveLength(1)

    // The skill keeps its own clock: each call below ages the typhoon by its length
    let ageMs = 0
    const advanceTo = (targetAgeMs: number): number => {
      ageTo(skill, castAt + ageMs, targetAgeMs - ageMs)
      ageMs = targetAgeMs
      return areaHits.length
    }
    expect(advanceTo(240)).toBe(1)
    expect(advanceTo(250)).toBe(2)
    expect(advanceTo(490)).toBe(2)
    expect(advanceTo(500)).toBe(3)
    expect(advanceTo(1_240)).toBe(5)
    expect(advanceTo(1_250)).toBe(6)
    expect(advanceTo(1_500)).toBe(6)
    expect(advanceTo(1_800)).toBe(6)
    for (const hit of areaHits) {
      expect(hit).toMatchObject({
        radius: TYPHOON.radiusPx,
        multiplier: TYPHOON.multiplier,
        knockback: 0,
        yScale: 1,
      })
      expect(hit.hitEnemies).toBeUndefined()
    }
  })

  it("a long frame still delivers every tick that fell in it, and a frame length that does not divide 250 loses none", () => {
    const { skill, areaHits } = makeTyphoon({ rolls: [0] })
    const castAt = sendOne(skill)

    ageTo(skill, castAt, TYPHOON.lifeMs + 50, 33)

    expect(areaHits).toHaveLength(6)
  })

  it("hits an enemy whose centre is inside the circle and no one outside it", () => {
    const inside = makeTarget(TYPHOON.radiusPx - 1, 0)
    const outside = makeTarget(TYPHOON.radiusPx + 1, 0)
    // Direction 0.5 x 2 PI: away along -x, so only the spawn tick can reach either of them
    const { skill } = makeTyphoon({ enemies: [inside, outside], rolls: [0.5] })

    sendOne(skill)

    expect(inside.applyDamage).toHaveBeenCalledTimes(1)
    expect(outside.applyDamage).not.toHaveBeenCalled()
  })

  it("an enemy is hit once per tick it is inside (the circle carries it along)", () => {
    const rider = makeTarget(30, 0)
    const { skill } = makeTyphoon({ enemies: [rider], rolls: [0] })
    const castAt = sendOne(skill)

    // The typhoon rides at 110 px/s toward +x: ticks at 0, 27.5, 55, 82.5, 110, 137.5 px; the
    // enemy at 30 px is within 60 px of the first four (30, 2.5, 25, 52.5 px away), not of the
    // last two (80 and 107.5 px)
    ageTo(skill, castAt, TYPHOON.lifeMs)

    expect(rider.applyDamage).toHaveBeenCalledTimes(4)
  })

  it("damages bosses too, with no knockback", () => {
    const boss = makeTarget(20, 0)
    const enemy = makeTarget(-20, 0)
    const { skill } = makeTyphoon({ bosses: [boss], enemies: [enemy], rolls: [0.25] })

    sendOne(skill)

    expect(boss.applyDamage).toHaveBeenCalledTimes(1)
    expect(enemy.applyDamage).toHaveBeenCalledTimes(1)
    expect(enemy.applyKnockback).not.toHaveBeenCalled()
    expect(enemy.sprite.body.setVelocity).not.toHaveBeenCalled()
  })

  it("rolls one crit per hit and deals skillHitDamage with the Typhoon multiplier", () => {
    const enemy = makeTarget(20, 0, true)
    const { skill, callbacks } = makeTyphoon({ enemies: [enemy], rolls: [0.25, 0.1], atk: 50 })

    sendOne(skill)

    const damage = skillHitDamage(50, TYPHOON.multiplier, true, 2)
    expect(enemy.applyDamage).toHaveBeenCalledWith(damage)
    expect(callbacks.onDamageDealt).toHaveBeenCalledWith(20, 0, damage, true)
    expect(callbacks.onEnemyKilled).toHaveBeenCalledWith(enemy)
  })

  it("skips dead enemies", () => {
    const dead = makeTarget(20, 0, false, false)
    const { skill } = makeTyphoon({ enemies: [dead], rolls: [0.5] })

    sendOne(skill)

    expect(dead.applyDamage).not.toHaveBeenCalled()
  })
})

describe("Typhoon pool of 5", () => {
  it("about two typhoons are out at any moment once it has settled in", () => {
    const { skill, visible } = makeTyphoon()
    let elapsedMs = runSkill(skill, 2_250)

    for (let frame = 0; frame < 225; frame++) {
      elapsedMs = runSkill(skill, 10, { startMs: elapsedMs })
      expect(visible()).toHaveLength(2)
    }
  })

  it("a full pool skips the send, spends the timer, and frees a slot when one ends", () => {
    // A tiny period (Focus floor would be 0.5; this is harsher) fills the pool at once
    const { skill, visible, player, areaHits, sprites } = makeTyphoon()
    let elapsedMs = 0
    let spawns = 0
    for (let frame = 0; frame < 40; frame++) {
      player.container.x += 1_000
      elapsedMs = runSkill(skill, 10, { startMs: elapsedMs, cooldownFactor: 0.05 })
      if (areaHits.some((hit) => hit.centreX === player.container.x)) spawns += 1
      areaHits.length = 0
    }

    // 37.5 ms period: one send per 4 frames would be 10 in 400 ms; the pool of 5 allows 5 until
    // the first one ends at 1500 ms
    expect(spawns).toBe(TYPHOON_POOL_SIZE)
    expect(visible()).toHaveLength(TYPHOON_POOL_SIZE)
    expect(sprites()).toHaveLength(TYPHOON_POOL_SIZE)

    // After the first typhoon ends (1500 ms after its send) a free slot takes the next send
    for (let frame = 0; frame < 160; frame++) {
      player.container.x += 1_000
      elapsedMs = runSkill(skill, 10, { startMs: elapsedMs, cooldownFactor: 0.05 })
      if (areaHits.some((hit) => hit.centreX === player.container.x)) spawns += 1
      areaHits.length = 0
    }
    expect(spawns).toBeGreaterThan(TYPHOON_POOL_SIZE)
  })

  it("clear() hides every typhoon, stops their ticks and restarts the cooldown", () => {
    const { skill, visible, areaHits } = makeTyphoon()
    let elapsedMs = runSkill(skill, 1_600)
    expect(visible().length).toBeGreaterThan(0)

    skill.clear()
    expect(visible()).toHaveLength(0)
    areaHits.length = 0
    elapsedMs = runSkill(skill, TYPHOON.intervalMs - 10, { startMs: elapsedMs })
    expect(areaHits).toHaveLength(0)
    expect(visible()).toHaveLength(0)
    runSkill(skill, 10, { startMs: elapsedMs })
    expect(visible()).toHaveLength(1)
  })
})

describe("Typhoon art", () => {
  // Stub frames (tests/helpers/phaserStub.ts): 800 x 800; frame n is 530 + n wide, 520 high, trimmed
  // at x 140, y 130, so its visible centre is 5 + n / 2 right of and 10 above the frame centre.
  const WIDEST_CUT_WIDTH = 530 + (TYPHOON_FRAMES.length - 1)
  const offsetOf = (frameIndex: number): Point2 => ({
    x: 140 + (530 + frameIndex) / 2 - 400,
    y: 130 + 520 / 2 - 400,
  })
  const scale = (TYPHOON_VISIBLE_WIDTH_PER_RADIUS * TYPHOON.radiusPx) / WIDEST_CUT_WIDTH

  it("draws the widest visible frame TYPHOON_VISIBLE_WIDTH_PER_RADIUS x radius wide, centred on the typhoon point", () => {
    const { skill, visible, player } = makeTyphoon({ rolls: [0] })
    player.container.x = 200
    player.container.y = 50
    const castAt = sendOne(skill)

    const sprite = visible()[0]
    expect(sprite.scaleX).toBeCloseTo(scale, 9)
    expect(sprite.scaleX * WIDEST_CUT_WIDTH).toBeCloseTo(120, 9)
    expect(sprite.x).toBeCloseTo(200 - offsetOf(0).x * scale, 9)
    expect(sprite.y).toBeCloseTo(50 - offsetOf(0).y * scale, 9)

    // 100 ms later: it moved 11 px along +x, on frame 2 (20 fps), still centred from the trim
    ageTo(skill, castAt, 100)
    expect(sprite.frameName).toBe(TYPHOON_FRAMES[2])
    expect(sprite.x).toBeCloseTo(211 - offsetOf(2).x * scale, 9)
    expect(sprite.y).toBeCloseTo(50 - offsetOf(2).y * scale, 9)
    expect(sprite.scaleX).toBeCloseTo(scale, 9)
  })

  it("loops its 12 frames at TYPHOON_FPS", () => {
    const { skill, visible } = makeTyphoon({ rolls: [0] })
    const castAt = sendOne(skill)
    const sprite = visible()[0]
    const frameMs = 1_000 / TYPHOON_FPS
    expect(sprite.frameName).toBe(TYPHOON_FRAMES[0])

    ageTo(skill, castAt, frameMs * 5, frameMs)
    expect(sprite.frameName).toBe(TYPHOON_FRAMES[5])
    ageTo(skill, castAt + frameMs * 5, frameMs * 7, frameMs)
    // Twelve frames later it is back at the first one
    expect(sprite.frameName).toBe(TYPHOON_FRAMES[0])
    ageTo(skill, castAt + frameMs * 12, frameMs * 2, frameMs)
    expect(sprite.frameName).toBe(TYPHOON_FRAMES[2])
  })

  it("fades in over 120 ms, stays opaque, fades out over the last 250 ms and hides at 1500 ms", () => {
    const { skill, visible, sprites } = makeTyphoon({ rolls: [0] })
    const castAt = sendOne(skill)
    const sprite = sprites().find((candidate) => candidate.visible) as TyphoonSpriteView
    expect(sprite.alpha).toBeCloseTo(0, 9)

    ageTo(skill, castAt, TYPHOON_FADE_IN_MS / 2)
    expect(sprite.alpha).toBeCloseTo(0.5, 9)
    ageTo(skill, castAt + TYPHOON_FADE_IN_MS / 2, TYPHOON_FADE_IN_MS / 2)
    expect(sprite.alpha).toBeCloseTo(1, 9)
    ageTo(skill, castAt + TYPHOON_FADE_IN_MS, 600)
    expect(sprite.alpha).toBeCloseTo(1, 9)

    const fadeStartAge = TYPHOON.lifeMs - TYPHOON_FADE_OUT_MS
    ageTo(skill, castAt + TYPHOON_FADE_IN_MS + 600, fadeStartAge - TYPHOON_FADE_IN_MS - 600)
    expect(sprite.alpha).toBeCloseTo(1, 9)
    ageTo(skill, castAt + fadeStartAge, TYPHOON_FADE_OUT_MS / 2)
    expect(sprite.alpha).toBeCloseTo(0.5, 9)
    ageTo(skill, castAt + fadeStartAge + TYPHOON_FADE_OUT_MS / 2, TYPHOON_FADE_OUT_MS / 2 - 10)
    expect(visible()).toContain(sprite)
    ageTo(skill, castAt + TYPHOON.lifeMs - 10, 10)
    expect(sprite.visible).toBe(false)
  })

  it("a reused sprite starts again from the first frame and a fresh fade", () => {
    const { skill, sprites } = makeTyphoon({ rolls: [0] })
    const first = sprites()[0]
    // Sends at 750 (slot 0), 1500, 2250: the first typhoon ends at 2250, just before the third send
    const elapsedMs = runSkill(skill, 2_240)
    expect(first.visible).toBe(true)
    expect(first.frameName).toBe(TYPHOON_FRAMES[5])
    expect(first.alpha).toBeLessThan(1)

    runSkill(skill, 10, { startMs: elapsedMs })

    expect(first.visible).toBe(true)
    expect(first.frameName).toBe(TYPHOON_FRAMES[0])
    expect(first.alpha).toBeCloseTo(0, 9)
  })
})

describe("Typhoon single-target check (FR-011, plan review C2)", () => {
  const fanRowOf = (level: number): FanRow => {
    const config = WIND_BOOMERANG_LEVELS[level - 1]
    return {
      kind: "fan",
      cooldownMs: config.cooldownMs,
      multiplier: config.multiplier,
      count: config.count,
      spreadDeg: config.spreadDeg,
      bodyRadiusPx: WIND_BODY_RADIUS_PX,
      // Out and back
      hitsPerProjectile: 2,
    }
  }
  const typhoonRow: TyphoonRow = {
    kind: "typhoon",
    intervalMs: TYPHOON.intervalMs,
    lifeMs: TYPHOON.lifeMs,
    speedPxPerS: TYPHOON.speedPxPerS,
    radiusPx: TYPHOON.radiusPx,
    tickMs: TYPHOON.tickMs,
    multiplier: TYPHOON.multiplier,
    targetDistancePx: TYPHOON_TARGET_DISTANCE_PX,
  }

  it("a target at the stop distance (38 px) takes about 2.40 ticks per typhoon, 4.48 atk/s", () => {
    expect(TYPHOON_TARGET_DISTANCE_PX).toBe(38)
    expect(typhoonTicksOnTarget(typhoonRow)).toBeCloseTo(2.4, 1)
    expect(singleTargetRate(typhoonRow)).toBeCloseTo(4.48, 1)
  })

  it("the table rises every level and the Typhoon is at least 1.3 times level 4", () => {
    const rates = [1, 2, 3, 4].map((level) => singleTargetRate(fanRowOf(level)))
    const typhoonRate = singleTargetRate(typhoonRow)

    for (let level = 1; level < 4; level++) expect(rates[level]).toBeGreaterThan(rates[level - 1])
    expect(typhoonRate).toBeGreaterThanOrEqual(1.3 * rates[3])
  })

  it("the scripted case over 720 directions agrees with the helper", () => {
    const directions = 720
    let hits = 0
    for (let direction = 0; direction < directions; direction++) {
      const lone = makeTarget(TYPHOON_TARGET_DISTANCE_PX, 0)
      const harness = makeActiveContext({
        enemies: [lone],
        rolls: [(direction + 0.5) / directions],
        critChance: 0,
      })
      const skill = new WindBoomerang(harness.context)
      skill.setLevel(5)
      const castAt = runSkill(skill, TYPHOON.intervalMs, { stepMs: 50 })
      runSkill(skill, TYPHOON.lifeMs + 50, { stepMs: 50, cooldownFactor: 1_000, startMs: castAt })
      hits += lone.applyDamage.mock.calls.length
    }

    const scripted = hits / directions
    expect(scripted).toBeCloseTo(typhoonTicksOnTarget(typhoonRow), 1)
    expect((scripted * TYPHOON.multiplier * 1_000) / TYPHOON.intervalMs).toBeGreaterThanOrEqual(
      1.3 * singleTargetRate(fanRowOf(4))
    )
  })
})

// Feature 043 T009 (FR-019, SC-007, research R7): Wind Boomerang aims only inside the visible view.
describe("Wind Boomerang and the visible view (feature 043)", () => {
  it("does not throw at an enemy 300 px to the side on a phone even though it is in range", () => {
    const { skill, shots, context } = makeWind(1, { enemies: [makeTarget(300, 0)] })
    setStubWorldView(context.scene, PHONE_VIEW_AT_ORIGIN)

    runSkill(skill, WIND_BOOMERANG_LEVELS[0].cooldownMs * 2)

    expect(shots).toHaveLength(0)
  })

  it("throws at it once it is 20 px inside the view", () => {
    const { skill, shots, context } = makeWind(1, { enemies: [makeTarget(175, 0)] })
    setStubWorldView(context.scene, PHONE_VIEW_AT_ORIGIN)

    runSkill(skill, WIND_BOOMERANG_LEVELS[0].cooldownMs)

    expect(shots).toHaveLength(WIND_BOOMERANG_LEVELS[0].count)
  })
})
