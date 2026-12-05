import { describe, expect, it } from "vitest"
import { TwinFang } from "@/game/systems/actives/TwinFang"
import { ACTIVE_SPAWN_OFFSET_PX, TWIN_FANG_LEVELS } from "@/data/activeSkills.config"
import { fanAngle } from "@/data/activeSkills.rules"
import { skillHitDamage } from "@/data/specialSkills.rules"
import { DAGGER_BODY_RADIUS_PX, DAGGER_MEGA_BODY_RADIUS_PX } from "@/data/skillArt.config"
import {
  asBoss,
  asEnemy,
  asProjectile,
  makeActiveContext,
  makeFakeProjectile,
  makeTarget,
  runSkill,
} from "../../../helpers/activeSkillHarness"
import { PHONE_VIEW_AT_ORIGIN, setStubWorldView, WIDE_STUB_VIEW } from "../../../helpers/phaserStub"
import {
  REF_DISTANCE_PX,
  TARGET_RADIUS_PX,
  singleTargetRate,
} from "../../data/helpers/singleTargetRate"
import type { FanRow } from "../../data/helpers/singleTargetRate"

// Feature 028 T017 (FR-008, FR-009, FR-011; research R5; data-model §5): Twin Fang -> Blade Fury.

const makeFang = (level: number, options: Parameters<typeof makeActiveContext>[0] = {}) => {
  const harness = makeActiveContext(options)
  const skill = new TwinFang(harness.context)
  skill.setLevel(level)
  return { ...harness, skill }
}

const fanRowOf = (level: number): FanRow => {
  const config = TWIN_FANG_LEVELS[level - 1]
  return {
    kind: "fan",
    cooldownMs: config.cooldownMs,
    multiplier: config.multiplier,
    count: config.count,
    spreadDeg: config.spreadDeg,
    bodyRadiusPx: config.look === "daggerMega" ? DAGGER_MEGA_BODY_RADIUS_PX : DAGGER_BODY_RADIUS_PX,
    hitsPerProjectile: 1,
  }
}

describe("Twin Fang revision 1 sizes (data-model section 5)", () => {
  it("draws the daggers 1.5 times longer than before and hits with bigger bodies", () => {
    expect(TWIN_FANG_LEVELS.map((level) => level.lengthPx)).toEqual([45, 45, 48, 48, 57])
    expect(DAGGER_BODY_RADIUS_PX).toBe(12)
    expect(DAGGER_MEGA_BODY_RADIUS_PX).toBe(13.5)
  })
})

describe("Twin Fang cast", () => {
  it("does not fire before the cooldown has passed", () => {
    const { skill, shots } = makeFang(1, { enemies: [makeTarget(200, 0)] })

    runSkill(skill, 890)

    expect(shots).toHaveLength(0)
  })

  it.each([1, 2, 3, 4, 5])(
    "level %i fires its count of daggers on the fan at the target",
    (level) => {
      const config = TWIN_FANG_LEVELS[level - 1]
      const { skill, shots } = makeFang(level, { enemies: [makeTarget(0, 300)] })

      runSkill(skill, config.cooldownMs)

      expect(shots).toHaveLength(config.count)
      const baseAngle = Math.PI / 2
      shots.forEach((shot, index) => {
        const angle = fanAngle(index, config.count, config.spreadDeg, baseAngle)
        expect(shot.dirX).toBeCloseTo(Math.cos(angle), 9)
        expect(shot.dirY).toBeCloseTo(Math.sin(angle), 9)
        expect(shot.x).toBeCloseTo(Math.cos(angle) * ACTIVE_SPAWN_OFFSET_PX, 9)
        expect(shot.y).toBeCloseTo(Math.sin(angle) * ACTIVE_SPAWN_OFFSET_PX, 9)
        expect(shot.mode).toBe("pierce")
        expect(shot.look).toBe(level === 5 ? "daggerMega" : "dagger")
        expect(shot.piercesRemaining).toBe(config.pierces)
        expect(shot.speed).toBe(config.speed)
        expect(shot.rangeMs).toBe(config.rangeMs)
        expect(shot.damageMultiplier).toBe(config.multiplier)
        expect(shot.sizePx).toBe(config.lengthPx)
        expect(shot.activeSkill).toBe(skill)
      })
      // The middle dagger flies along the aiming line
      const middle = shots[(config.count - 1) / 2]
      expect(middle.dirX).toBeCloseTo(0, 9)
      expect(middle.dirY).toBeCloseTo(1, 9)
    }
  )

  it("aims from the hero's container position", () => {
    const { skill, shots, player } = makeFang(1, { enemies: [makeTarget(100, 50)] })
    Object.assign(player.container, { x: 100, y: -50 })

    runSkill(skill, 900)

    // The target is straight below the hero
    expect(shots[1].dirX).toBeCloseTo(0, 9)
    expect(shots[1].dirY).toBeCloseTo(1, 9)
    expect(shots[1].x).toBeCloseTo(100, 9)
    expect(shots[1].y).toBeCloseTo(-50 + ACTIVE_SPAWN_OFFSET_PX, 9)
  })

  it("does not aim at a target beyond 520 px", () => {
    const { skill, shots, context } = makeFang(1, { enemies: [makeTarget(521, 0)] })
    // Feature 043, research R7: targets are chosen only inside the visible view, so the stub view is
    // widened to hold the target and the range alone decides, as the test intends
    setStubWorldView(context.scene, WIDE_STUB_VIEW)

    runSkill(skill, 1_000)

    expect(shots).toHaveLength(0)
  })

  it("fires at a closer enemy instead of a farther boss", () => {
    const { skill, shots } = makeFang(1, {
      enemies: [makeTarget(0, 100)],
      bosses: [makeTarget(300, 0)],
    })

    runSkill(skill, 900)

    expect(shots).toHaveLength(3)
    expect(shots[1].dirX).toBeCloseTo(0, 1)
    expect(shots[1].dirY).toBeCloseTo(1, 1)
  })

  it("a cooldownFactor of 0.7 shortens the period by 30%", () => {
    const { skill, shots } = makeFang(1, { enemies: [makeTarget(200, 0)] })

    runSkill(skill, 620, { cooldownFactor: 0.7 })
    expect(shots).toHaveLength(0)
    runSkill(skill, 20, { cooldownFactor: 0.7 })

    expect(shots).toHaveLength(3)
  })

  it("with no target it does not fire, keeps the cooldown, and fires at once when one appears", () => {
    const { skill, shots, enemies } = makeFang(1)

    runSkill(skill, 3_000)
    expect(shots).toHaveLength(0)

    enemies.push(makeTarget(200, 0))
    runSkill(skill, 10)

    expect(shots).toHaveLength(3)
  })

  it("banks at most one period after a lag spike (today's cap), not a burst of casts", () => {
    const { skill, shots } = makeFang(1, { enemies: [makeTarget(200, 0)] })

    skill.update(5_000, 1)
    expect(shots).toHaveLength(3)
    // One period was banked, so the next cast comes at once; then a full period is needed again
    skill.update(10, 1)
    expect(shots).toHaveLength(6)
    skill.update(800, 1)
    expect(shots).toHaveLength(6)
    skill.update(100, 1)
    expect(shots).toHaveLength(9)
  })

  it("a full projectile pool skips the daggers without failing", () => {
    const { skill, shots } = makeFang(3, {
      enemies: [makeTarget(200, 0)],
      projectileCapacity: 2,
    })

    runSkill(skill, 700)

    expect(shots).toHaveLength(2)
  })

  it("never reads the hero's attack speed (FR-010)", () => {
    const { skill, shots, player } = makeFang(1, { enemies: [makeTarget(200, 0)] })
    player.attackSpeed = 5

    runSkill(skill, 890)

    expect(shots).toHaveLength(0)
  })

  it("uses the new level's table after setLevel", () => {
    const { skill, shots } = makeFang(1, { enemies: [makeTarget(200, 0)] })
    skill.setLevel(5)

    runSkill(skill, 500)

    expect(shots).toHaveLength(7)
    expect(shots[0].look).toBe("daggerMega")
  })
})

describe("Twin Fang hits", () => {
  it("deals skillHitDamage with one crit roll per hit and reports damage and kills", () => {
    const enemy = makeTarget(50, 0, true)
    const boss = makeTarget(60, 0, false)
    const { skill, callbacks } = makeFang(1, {
      rolls: [0.1, 0.9],
      atk: 40,
      critChance: 0.5,
      critRollChance: 0.5, // feature 036: the roll uses critRollChance, not critChance
      critDmg: 2,
    })
    const dagger = makeFakeProjectile()
    dagger.damageMultiplier = 0.6

    const releasedOnEnemy = skill.resolveHit(asProjectile(dagger), asEnemy(enemy), false, false)
    const releasedOnBoss = skill.resolveHit(asProjectile(dagger), asBoss(boss), true, false)

    expect(enemy.applyDamage).toHaveBeenCalledWith(skillHitDamage(40, 0.6, true, 2))
    expect(boss.applyDamage).toHaveBeenCalledWith(skillHitDamage(40, 0.6, false, 2))
    expect(callbacks.onDamageDealt).toHaveBeenNthCalledWith(1, 50, 0, 48, true)
    expect(callbacks.onDamageDealt).toHaveBeenNthCalledWith(2, 60, 0, 24, false)
    expect(callbacks.onEnemyKilled).toHaveBeenCalledWith(enemy)
    expect(callbacks.onBossKilled).not.toHaveBeenCalled()
    expect(releasedOnEnemy).toBe(true)
    expect(releasedOnBoss).toBe(true)
  })

  it("rolls the crit at critRollChance, not at critChance (feature 036)", () => {
    const enemy = makeTarget(50, 0)
    const { skill, callbacks } = makeFang(1, {
      rolls: [0.4, 0.2],
      atk: 40,
      critChance: 0.9,
      critRollChance: 0.3,
      critDmg: 2,
    })
    const dagger = makeFakeProjectile()
    dagger.damageMultiplier = 1

    skill.resolveHit(asProjectile(dagger), asEnemy(enemy), false, false)
    skill.resolveHit(asProjectile(dagger), asEnemy(enemy), false, false)

    expect(enemy.applyDamage).toHaveBeenNthCalledWith(1, skillHitDamage(40, 1, false, 2))
    expect(enemy.applyDamage).toHaveBeenNthCalledWith(2, skillHitDamage(40, 1, true, 2))
    expect(callbacks.onDamageDealt.mock.calls.map((call) => call[3])).toEqual([false, true])
  })

  it("reports a boss kill through onBossKilled", () => {
    const boss = makeTarget(60, 0, true)
    const { skill, callbacks } = makeFang(1)
    const dagger = makeFakeProjectile()
    dagger.damageMultiplier = 1

    skill.resolveHit(asProjectile(dagger), asBoss(boss), true, false)

    expect(callbacks.onBossKilled).toHaveBeenCalledWith(boss)
    expect(callbacks.onEnemyKilled).not.toHaveBeenCalled()
  })

  it("pays one pierce per hit and releases on the hit after the last one", () => {
    const { skill } = makeFang(5)
    const dagger = makeFakeProjectile()
    dagger.damageMultiplier = 1.2
    dagger.piercesRemaining = 2
    const target = makeTarget(10, 0)

    const results = [0, 1, 2].map(() =>
      skill.resolveHit(asProjectile(dagger), asEnemy(target), false, false)
    )

    expect(results).toEqual([false, false, true])
    expect(dagger.piercesRemaining).toBe(0)
  })

  it("a shield block deals no damage and releases the dagger", () => {
    const { skill, callbacks } = makeFang(5)
    const dagger = makeFakeProjectile()
    dagger.piercesRemaining = 2
    const target = makeTarget(10, 0)

    const released = skill.resolveHit(asProjectile(dagger), asEnemy(target), false, true)

    expect(released).toBe(true)
    expect(target.applyDamage).not.toHaveBeenCalled()
    expect(callbacks.onDamageDealt).not.toHaveBeenCalled()
  })
})

describe("Twin Fang single-target check (FR-011)", () => {
  /** Daggers of one cast at a lone target 180 px away that pass within body + target radius. */
  const daggersReaching = (level: number): number => {
    const config = TWIN_FANG_LEVELS[level - 1]
    const { skill, shots } = makeFang(level, { enemies: [makeTarget(REF_DISTANCE_PX, 0)] })
    runSkill(skill, config.cooldownMs)
    const bodyRadius = fanRowOf(level).bodyRadiusPx
    return shots.filter((shot) => {
      // Distance of the target from the dagger's line (the dagger starts at the hero's centre)
      const crossTrack = Math.abs(shot.dirX * 0 - shot.dirY * REF_DISTANCE_PX)
      return shot.dirX > 0 && crossTrack < bodyRadius + TARGET_RADIUS_PX
    }).length
  }

  it("the table rises every level and level 5 is at least 1.3 times level 4", () => {
    const rates = [1, 2, 3, 4, 5].map((level) => singleTargetRate(fanRowOf(level)))

    for (let level = 1; level < 5; level++) expect(rates[level]).toBeGreaterThan(rates[level - 1])
    expect(rates[4]).toBeGreaterThanOrEqual(1.3 * rates[3])
  })

  it("level 5 hits one target more often than level 4 in a scripted single-target case", () => {
    // 7 daggers 4 degrees apart: 0, 4 and 8 degrees on each side pass within 12 + 14 px
    expect(daggersReaching(5)).toBe(5)
    expect(daggersReaching(4)).toBe(1)
    expect(daggersReaching(5)).toBeGreaterThan(daggersReaching(4))
  })

  it("the scripted case agrees with the helper's rate at every level", () => {
    for (const level of [1, 2, 3, 4, 5]) {
      const config = TWIN_FANG_LEVELS[level - 1]
      const scripted = (daggersReaching(level) * config.multiplier * 1_000) / config.cooldownMs
      expect(scripted).toBeCloseTo(singleTargetRate(fanRowOf(level)), 9)
    }
  })
})

// Feature 043 T009 (FR-019, SC-007, research R7): Twin Fang aims only inside the visible view.
describe("Twin Fang and the visible view (feature 043)", () => {
  it("does not throw at an enemy 300 px to the side on a phone even though it is in range", () => {
    const { skill, shots, context } = makeFang(1, { enemies: [makeTarget(300, 0)] })
    setStubWorldView(context.scene, PHONE_VIEW_AT_ORIGIN)

    runSkill(skill, TWIN_FANG_LEVELS[0].cooldownMs * 2)

    expect(shots).toHaveLength(0)
  })

  it("throws at it once it is 20 px inside the view", () => {
    const { skill, shots, context } = makeFang(1, { enemies: [makeTarget(175, 0)] })
    setStubWorldView(context.scene, PHONE_VIEW_AT_ORIGIN)

    runSkill(skill, TWIN_FANG_LEVELS[0].cooldownMs)

    expect(shots).toHaveLength(TWIN_FANG_LEVELS[0].count)
  })
})
