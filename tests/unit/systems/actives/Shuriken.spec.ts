import { describe, expect, it } from "vitest"
import { Shuriken } from "@/game/systems/actives/Shuriken"
import {
  ACTIVE_SPAWN_OFFSET_PX,
  BOUNCE_RANGE_MS,
  SHURIKEN_LEVELS,
  SHURIKEN_SPIN_RAD_PER_S,
  SHURIKEN_TAG_SPLIT,
  SHURIKEN_TAG_THROW,
  SHURIKEN_THROW_RANGE_MS,
  STORM_STAR_SPLIT,
} from "@/data/activeSkills.config"
import { fanAngle } from "@/data/activeSkills.rules"
import { skillHitDamage } from "@/data/specialSkills.rules"
import { SHURIKEN_BODY_RADIUS_PX } from "@/data/skillArt.config"
import {
  asEnemy,
  asProjectile,
  makeActiveContext,
  makeFakeProjectile,
  makeTarget,
  runSkill,
} from "../../../helpers/activeSkillHarness"
import { PHONE_VIEW_AT_ORIGIN, setStubWorldView } from "../../../helpers/phaserStub"
import type { FakeProjectile, TargetStub } from "../../../helpers/activeSkillHarness"
import {
  REF_DISTANCE_PX,
  TARGET_RADIUS_PX,
  singleTargetRate,
} from "../../data/helpers/singleTargetRate"
import type { FanRow } from "../../data/helpers/singleTargetRate"

// Feature 028 T019 (FR-008; research R5 and R7; data-model §5): Shuriken -> Storm Star.

const makeShuriken = (level: number, options: Parameters<typeof makeActiveContext>[0] = {}) => {
  const harness = makeActiveContext(options)
  const skill = new Shuriken(harness.context)
  skill.setLevel(level)
  return { ...harness, skill }
}

/** A shuriken at the target it just hit, the way RunScene records the hit before the skill runs. */
const throwAt = (target: TargetStub, bounces: number, skillTag = SHURIKEN_TAG_THROW) => {
  const shuriken = makeFakeProjectile(target.sprite.x, target.sprite.y)
  shuriken.damageMultiplier = 1
  shuriken.bouncesLeft = bounces
  shuriken.skillTag = skillTag
  shuriken.hitSprites.add(target.sprite)
  return shuriken
}

const resolve = (
  skill: Shuriken,
  shuriken: FakeProjectile,
  target: TargetStub,
  blocked = false
): boolean => skill.resolveHit(asProjectile(shuriken), asEnemy(target), false, blocked)

describe("Shuriken cast", () => {
  it.each([1, 2, 3, 4, 5])("level %i throws its count of spinning ricochet shurikens", (level) => {
    const config = SHURIKEN_LEVELS[level - 1]
    const { skill, shots } = makeShuriken(level, { enemies: [makeTarget(0, 300)] })

    runSkill(skill, config.cooldownMs - 10)
    expect(shots).toHaveLength(0)
    runSkill(skill, 10)

    expect(shots).toHaveLength(config.count)
    shots.forEach((shot, index) => {
      const angle = fanAngle(index, config.count, config.spreadDeg, Math.PI / 2)
      expect(shot.dirX).toBeCloseTo(Math.cos(angle), 9)
      expect(shot.dirY).toBeCloseTo(Math.sin(angle), 9)
      expect(shot.x).toBeCloseTo(Math.cos(angle) * ACTIVE_SPAWN_OFFSET_PX, 9)
      expect(shot.mode).toBe("ricochet")
      // Revision 2: the red star from level 5 on, the steel star before
      expect(shot.look).toBe(level === 5 ? "shurikenMega" : "shuriken")
      expect(shot.bounces).toBe(config.bounces)
      expect(shot.speed).toBe(config.speed)
      expect(shot.sizePx).toBe(config.sizePx)
      expect(shot.damageMultiplier).toBe(config.multiplier)
      expect(shot.rangeMs).toBe(SHURIKEN_THROW_RANGE_MS)
      expect(shot.spinRadPerS).toBe(SHURIKEN_SPIN_RAD_PER_S)
      expect(shot.skillTag).toBe(SHURIKEN_TAG_THROW)
      expect(shot.activeSkill).toBe(skill)
    })
  })

  it("levels 1-4 keep the steel star look", () => {
    for (const level of [1, 2, 3, 4]) {
      const { skill, shots } = makeShuriken(level, { enemies: [makeTarget(0, 300)] })
      runSkill(skill, SHURIKEN_LEVELS[level - 1].cooldownMs)
      expect(shots[0].look).toBe("shuriken")
    }
  })

  it("level 5 has 7 bounces", () => {
    expect(SHURIKEN_LEVELS[4].bounces).toBe(7)
  })

  it("with no target it fires nothing, keeps the cooldown and fires when one appears", () => {
    const { skill, shots, enemies } = makeShuriken(1)

    runSkill(skill, 4_000)
    expect(shots).toHaveLength(0)
    enemies.push(makeTarget(200, 0))
    runSkill(skill, 10)

    expect(shots).toHaveLength(1)
  })

  it("a cooldownFactor of 0.7 shortens the period by 30%", () => {
    const { skill, shots } = makeShuriken(1, { enemies: [makeTarget(200, 0)] })

    runSkill(skill, 970, { cooldownFactor: 0.7 })
    expect(shots).toHaveLength(0)
    runSkill(skill, 20, { cooldownFactor: 0.7 })

    expect(shots).toHaveLength(1)
  })
})

describe("Shuriken ricochet", () => {
  it("a hit with bounces left turns to the nearest unhit target in range and keeps flying", () => {
    const hit = makeTarget(100, 0)
    const near = makeTarget(100, 120)
    const farther = makeTarget(100, -200)
    const { skill } = makeShuriken(1, { enemies: [hit, farther, near] })
    const shuriken = throwAt(hit, 2)

    const released = resolve(skill, shuriken, hit)

    expect(released).toBe(false)
    expect(shuriken.redirect).toHaveBeenCalledTimes(1)
    const [dirX, dirY, speed, rangeMs] = shuriken.redirect.mock.calls[0]
    expect(dirX).toBeCloseTo(0, 9)
    expect(dirY).toBeCloseTo(1, 9)
    expect(speed).toBe(SHURIKEN_LEVELS[0].speed)
    expect(rangeMs).toBe(BOUNCE_RANGE_MS)
    expect(shuriken.bouncesLeft).toBe(1)
  })

  it("deals skillHitDamage with one crit roll and reports the damage and a kill", () => {
    const hit = makeTarget(100, 0, true)
    const { skill, callbacks } = makeShuriken(1, {
      enemies: [hit],
      rolls: [0.1],
      critChance: 0.5,
      critRollChance: 0.5, // feature 036: the roll uses critRollChance, not critChance
    })
    const shuriken = throwAt(hit, 0)
    shuriken.damageMultiplier = 0.9

    resolve(skill, shuriken, hit)

    expect(hit.applyDamage).toHaveBeenCalledWith(skillHitDamage(40, 0.9, true, 2))
    expect(callbacks.onDamageDealt).toHaveBeenCalledWith(100, 0, 72, true)
    expect(callbacks.onEnemyKilled).toHaveBeenCalledWith(hit)
  })

  it("rolls the crit at critRollChance, not at critChance (feature 036)", () => {
    const hit = makeTarget(100, 0)
    const { skill, callbacks } = makeShuriken(1, {
      enemies: [hit],
      rolls: [0.4, 0.2],
      critChance: 0.9,
      critRollChance: 0.3,
    })
    const shuriken = throwAt(hit, 0)
    shuriken.damageMultiplier = 1

    resolve(skill, shuriken, hit)
    resolve(skill, shuriken, hit)

    expect(hit.applyDamage).toHaveBeenNthCalledWith(1, skillHitDamage(40, 1, false, 2))
    expect(hit.applyDamage).toHaveBeenNthCalledWith(2, skillHitDamage(40, 1, true, 2))
    expect(callbacks.onDamageDealt.mock.calls.map((call) => call[3])).toEqual([false, true])
  })

  it("ignores a target beyond the level's bounce range and releases the shuriken", () => {
    const hit = makeTarget(0, 0)
    const outOfRange = makeTarget(SHURIKEN_LEVELS[0].bounceRangePx + 1, 0)
    const { skill } = makeShuriken(1, { enemies: [hit, outOfRange] })
    const shuriken = throwAt(hit, 2)

    expect(resolve(skill, shuriken, hit)).toBe(true)
    expect(shuriken.redirect).not.toHaveBeenCalled()
  })

  it("uses the bounce range of its level", () => {
    const hit = makeTarget(0, 0)
    const between = makeTarget(250, 0)
    const levelOne = makeShuriken(1, { enemies: [hit, between] })
    const levelTwo = makeShuriken(2, { enemies: [hit, between] })

    expect(resolve(levelOne.skill, throwAt(hit, 2), hit)).toBe(true)
    expect(resolve(levelTwo.skill, throwAt(hit, 2), hit)).toBe(true)
    const wide = makeShuriken(4, { enemies: [hit, between] })
    expect(resolve(wide.skill, throwAt(hit, 2), hit)).toBe(false)
  })

  it("releases with no bounces left, even when a target is in reach", () => {
    const hit = makeTarget(0, 0)
    const next = makeTarget(50, 0)
    const { skill } = makeShuriken(1, { enemies: [hit, next] })
    const shuriken = throwAt(hit, 0)

    expect(resolve(skill, shuriken, hit)).toBe(true)
    expect(shuriken.redirect).not.toHaveBeenCalled()
  })

  it("skips dead targets and can turn to a boss", () => {
    const hit = makeTarget(0, 0)
    const dead = makeTarget(30, 0, false, false)
    const boss = makeTarget(0, 150)
    const { skill } = makeShuriken(1, { enemies: [hit, dead], bosses: [boss] })
    const shuriken = throwAt(hit, 1)

    expect(resolve(skill, shuriken, hit)).toBe(false)
    const [dirX, dirY] = shuriken.redirect.mock.calls[0]
    expect(dirX).toBeCloseTo(0, 9)
    expect(dirY).toBeCloseTo(1, 9)
  })

  it("never hits the same enemy twice in one throw", () => {
    // Three enemies in a row, all within bounce range of each other
    const first = makeTarget(0, 0)
    const second = makeTarget(100, 0)
    const third = makeTarget(200, 0)
    const { skill } = makeShuriken(4, { enemies: [first, second, third] })
    const shuriken = throwAt(first, 4)
    const order: TargetStub[] = [first]

    for (let step = 0; step < 10; step++) {
      const current = order[order.length - 1]
      const released = resolve(skill, shuriken, current)
      if (released) break
      // Follow the turn to the target it now flies at (nearest to its position)
      const [dirX, dirY] = shuriken.redirect.mock.calls.at(-1) as number[]
      const next = [first, second, third].find((candidate) => {
        const dx = candidate.sprite.x - current.sprite.x
        const dy = candidate.sprite.y - current.sprite.y
        const length = Math.hypot(dx, dy)
        return (
          length > 0 && Math.abs(dx / length - dirX) < 1e-9 && Math.abs(dy / length - dirY) < 1e-9
        )
      })
      expect(next).toBeDefined()
      order.push(next as TargetStub)
      shuriken.sprite.x = (next as TargetStub).sprite.x
      shuriken.sprite.y = (next as TargetStub).sprite.y
      shuriken.hitSprites.add((next as TargetStub).sprite)
    }

    expect(order).toEqual([first, second, third])
    for (const enemy of [first, second, third]) {
      expect(enemy.applyDamage.mock.calls.length).toBeLessThanOrEqual(1)
    }
  })

  it("a shield block deals no damage, turns nowhere and releases it", () => {
    const shield = makeTarget(0, 0)
    const next = makeTarget(50, 0)
    const { skill, callbacks } = makeShuriken(1, { enemies: [shield, next] })
    const shuriken = throwAt(shield, 2)
    shuriken.hitSprites.clear()

    expect(resolve(skill, shuriken, shield, true)).toBe(true)
    expect(shield.applyDamage).not.toHaveBeenCalled()
    expect(callbacks.onDamageDealt).not.toHaveBeenCalled()
    expect(shuriken.redirect).not.toHaveBeenCalled()
  })
})

/** One short frame: the queued splits are fired at its start, the cooldown is not reached. */
const nextFrame = (skill: Shuriken): void => skill.update(1, 1)

describe("Storm Star (level 5)", () => {
  it("fires nothing inside resolveHit, and the splits on the next update", () => {
    const hit = makeTarget(100, 50)
    const { skill, shots } = makeShuriken(5, { enemies: [hit] })

    resolve(skill, throwAt(hit, 0), hit)
    expect(shots).toHaveLength(0)
    nextFrame(skill)
    expect(shots).toHaveLength(STORM_STAR_SPLIT.count)
    nextFrame(skill)
    expect(shots).toHaveLength(STORM_STAR_SPLIT.count)
  })

  it("queues many splits in a fixed buffer, fires them all, and skips what does not fit", () => {
    const hit = makeTarget(0, 0)
    const { skill, shots } = makeShuriken(5, { enemies: [hit] })

    for (let hits = 0; hits < 20; hits++) resolve(skill, throwAt(hit, 0), hit)
    nextFrame(skill)

    expect(shots).toHaveLength(16 * STORM_STAR_SPLIT.count)
  })

  it("clear() drops the queued splits", () => {
    const hit = makeTarget(0, 0)
    const { skill, shots } = makeShuriken(5, { enemies: [hit] })

    resolve(skill, throwAt(hit, 0), hit)
    skill.clear()
    nextFrame(skill)

    expect(shots).toHaveLength(0)
  })

  it("fires 4 splits in an even ring on its last hit: mult 0.8, 1 bounce each", () => {
    const hit = makeTarget(100, 50)
    const { skill, shots, fired } = makeShuriken(5, { enemies: [hit] })
    const shuriken = throwAt(hit, 0)
    shuriken.damageMultiplier = 1.5

    const released = resolve(skill, shuriken, hit)
    nextFrame(skill)

    expect(released).toBe(true)
    expect(shots).toHaveLength(STORM_STAR_SPLIT.count)
    shots.forEach((shot, index) => {
      const angle = fanAngle(index, STORM_STAR_SPLIT.count, 360, 0)
      expect(shot.dirX).toBeCloseTo(Math.cos(angle), 9)
      expect(shot.dirY).toBeCloseTo(Math.sin(angle), 9)
      expect(shot.x).toBeCloseTo(100 + Math.cos(angle) * ACTIVE_SPAWN_OFFSET_PX, 9)
      expect(shot.y).toBeCloseTo(50 + Math.sin(angle) * ACTIVE_SPAWN_OFFSET_PX, 9)
      expect(shot.mode).toBe("ricochet")
      expect(shot.look).toBe("shurikenMega")
      expect(shot.damageMultiplier).toBe(STORM_STAR_SPLIT.multiplier)
      expect(shot.bounces).toBe(STORM_STAR_SPLIT.bounces)
      expect(shot.sizePx).toBe(STORM_STAR_SPLIT.sizePx)
      expect(shot.rangeMs).toBe(STORM_STAR_SPLIT.rangeMs)
      expect(shot.speed).toBe(SHURIKEN_LEVELS[4].speed)
      expect(shot.spinRadPerS).toBe(SHURIKEN_SPIN_RAD_PER_S)
      expect(shot.skillTag).toBe(SHURIKEN_TAG_SPLIT)
    })
    // The ring is even: 90 degrees apart
    expect(shots[1].dirX).toBeCloseTo(0, 9)
    expect(shots[1].dirY).toBeCloseTo(1, 9)
    // A split does not start with the target it was born on in reach
    for (const split of fired) expect(split.hitSprites.has(hit.sprite)).toBe(true)
  })

  it("splits on a last hit that still had bounces left but nothing in reach", () => {
    const hit = makeTarget(0, 0)
    const { skill, shots } = makeShuriken(5, { enemies: [hit] })

    expect(resolve(skill, throwAt(hit, 3), hit)).toBe(true)
    nextFrame(skill)

    expect(shots).toHaveLength(4)
  })

  it("does not split while it still bounces", () => {
    const hit = makeTarget(0, 0)
    const next = makeTarget(100, 0)
    const { skill, shots } = makeShuriken(5, { enemies: [hit, next] })

    expect(resolve(skill, throwAt(hit, 3), hit)).toBe(false)
    nextFrame(skill)

    expect(shots).toHaveLength(0)
  })

  it("a split never splits again, and lower levels never split", () => {
    const hit = makeTarget(0, 0)
    const five = makeShuriken(5, { enemies: [hit] })
    expect(resolve(five.skill, throwAt(hit, 0, SHURIKEN_TAG_SPLIT), hit)).toBe(true)
    nextFrame(five.skill)
    expect(five.shots).toHaveLength(0)

    const four = makeShuriken(4, { enemies: [hit] })
    expect(resolve(four.skill, throwAt(hit, 0), hit)).toBe(true)
    nextFrame(four.skill)
    expect(four.shots).toHaveLength(0)
  })

  it("a shield block does not split", () => {
    const shield = makeTarget(0, 0)
    const { skill, shots } = makeShuriken(5, { enemies: [shield] })

    expect(resolve(skill, throwAt(shield, 0), shield, true)).toBe(true)
    nextFrame(skill)

    expect(shots).toHaveLength(0)
  })

  it("a full projectile pool skips the split without failing", () => {
    const hit = makeTarget(0, 0)
    const { skill, shots } = makeShuriken(5, { enemies: [hit], projectileCapacity: 2 })

    expect(resolve(skill, throwAt(hit, 0), hit)).toBe(true)
    nextFrame(skill)

    expect(shots).toHaveLength(2)
  })

  it("the shuriken spins: the cast sets the spin rate the projectile applies", () => {
    const { skill, shots } = makeShuriken(5, { enemies: [makeTarget(0, 300)] })

    runSkill(skill, 900)

    expect(shots.every((shot) => shot.spinRadPerS === 14)).toBe(true)
  })
})

describe("Shuriken single-target check (FR-011)", () => {
  const fanRowOf = (level: number): FanRow => {
    const config = SHURIKEN_LEVELS[level - 1]
    return {
      kind: "fan",
      cooldownMs: config.cooldownMs,
      multiplier: config.multiplier,
      count: config.count,
      spreadDeg: config.spreadDeg,
      bodyRadiusPx: SHURIKEN_BODY_RADIUS_PX,
      // A ricochet counts its first hit only
      hitsPerProjectile: 1,
    }
  }

  /** Shurikens of one cast that fly through a lone target 180 px away. */
  const shurikensReaching = (level: number): number => {
    const config = SHURIKEN_LEVELS[level - 1]
    const { skill, shots } = makeShuriken(level, { enemies: [makeTarget(REF_DISTANCE_PX, 0)] })
    runSkill(skill, config.cooldownMs)
    return shots.filter(
      (shot) =>
        shot.dirX > 0 &&
        Math.abs(shot.dirY * REF_DISTANCE_PX) < SHURIKEN_BODY_RADIUS_PX + TARGET_RADIUS_PX
    ).length
  }

  it("the table rises every level and level 5 is at least 1.3 times level 4", () => {
    const rates = [1, 2, 3, 4, 5].map((level) => singleTargetRate(fanRowOf(level)))

    for (let level = 1; level < 5; level++) expect(rates[level]).toBeGreaterThan(rates[level - 1])
    expect(rates[4]).toBeGreaterThanOrEqual(1.3 * rates[3])
  })

  it("the scripted lone-target case agrees with the helper at every level", () => {
    for (const level of [1, 2, 3, 4, 5]) {
      const config = SHURIKEN_LEVELS[level - 1]
      const scripted = (shurikensReaching(level) * config.multiplier * 1_000) / config.cooldownMs
      expect(scripted).toBeCloseTo(singleTargetRate(fanRowOf(level)), 9)
    }
  })
})

// Feature 043 T009 (FR-019, SC-007, research R7): the throw and every bounce choose only inside
// the visible view.
describe("Shuriken and the visible view (feature 043)", () => {
  it("does not throw at an enemy 300 px to the side on a phone even though it is in range", () => {
    const { skill, shots, context } = makeShuriken(1, { enemies: [makeTarget(300, 0)] })
    setStubWorldView(context.scene, PHONE_VIEW_AT_ORIGIN)

    runSkill(skill, SHURIKEN_LEVELS[0].cooldownMs * 2)

    expect(shots).toHaveLength(0)
  })

  it("does not bounce to an off-view enemy in bounce range; turns to an in-view one instead", () => {
    const hit = makeTarget(100, 0)
    const offView = makeTarget(250, 0)
    const inView = makeTarget(100, -200)
    const { skill, context } = makeShuriken(4, { enemies: [hit, offView, inView] })
    setStubWorldView(context.scene, PHONE_VIEW_AT_ORIGIN)
    const shuriken = throwAt(hit, 2)

    expect(resolve(skill, shuriken, hit)).toBe(false)

    const [dirX, dirY] = shuriken.redirect.mock.calls[0]
    expect(dirX).toBeCloseTo(0, 9)
    expect(dirY).toBeCloseTo(-1, 9)
  })

  it("releases the shuriken when the only enemy in bounce range is off the view", () => {
    const hit = makeTarget(100, 0)
    const offView = makeTarget(250, 0)
    const { skill, context } = makeShuriken(4, { enemies: [hit, offView] })
    setStubWorldView(context.scene, PHONE_VIEW_AT_ORIGIN)
    const shuriken = throwAt(hit, 2)

    expect(resolve(skill, shuriken, hit)).toBe(true)
    expect(shuriken.redirect).not.toHaveBeenCalled()
  })
})
