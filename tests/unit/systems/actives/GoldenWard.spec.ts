import { afterEach, describe, expect, it, vi } from "vitest"
import { GoldenWard } from "@/game/systems/actives/GoldenWard"
import * as skillAssets from "@/game/effects/skillAssets"
import { HALO_ORB_FRAMES } from "@/game/effects/skillAssets"
import { wardSparkAngle } from "@/data/activeSkills.rules"
import {
  BOSS_BODY_RADIUS_PX,
  GOLDEN_WARD_LEVELS,
  HALO_BAND_HALF_PX,
  HALO_BAND_MULTIPLIER,
  HALO_BAND_SLOT,
  HALO_ORB_COUNT,
  HALO_ORB_SPIN_RAD_PER_S,
  WARD_MAX_SPARKS,
  WARD_REHIT_MS,
  WARD_SPARK_HIT_RADIUS_PX,
  WARD_SPARK_REHIT_TURN,
  WARD_SPARK_TRAIL_DOTS,
  WARD_SPARK_TRAIL_STEP_RAD,
} from "@/data/activeSkills.config"
import { skillHitDamage } from "@/data/specialSkills.rules"
import {
  HALO_ORB_FPS,
  HALO_ORB_SIZE_PX,
  HALO_SHADE_ALPHA,
  HALO_SHADE_COLOR,
  HALO_SHADE_DEPTH,
  HALO_SHADE_TEXTURE_KEY,
  HALO_SHADE_WIDTH_PX,
  WARD_DEPTH,
  WARD_SPARK_COLOR,
  WARD_SPARK_DEPTH,
  WARD_SPARK_GLOW_ALPHA,
  WARD_SPARK_GLOW_RADIUS_PX,
  WARD_SPARK_HEAD_RADIUS_PX,
  WARD_SPARK_TEXTURE_KEY,
  WARD_SPARK_TEXTURE_PX,
} from "@/data/skillArt.config"
import { createSceneStub } from "../../../helpers/phaserStub"
import { makeActiveContext, makeTarget, runSkill } from "../../../helpers/activeSkillHarness"
import { singleTargetRate } from "../../data/helpers/singleTargetRate"
import type { WardRow } from "../../data/helpers/singleTargetRate"

// Feature 028 T034 / T047 / T049 (FR-008 / US2 AC9; data-model section 5 Revisions 1 to 4): Golden
// Ward levels 1-4 are 2 to 5 magenta running sparks (the Divine Halo's spark look); level 5 is the
// Divine Halo: 36 black-purple orbs over a shade band that hits, plus 3 faster sparks that hit too.

afterEach(() => {
  vi.restoreAllMocks()
})

interface SpriteView {
  visible: boolean
  x: number
  y: number
  depth: number
  scaleX: number
  alpha: number
  tint?: number
  blendMode: number
  frameName?: string
}

const FULL_TURN = Math.PI * 2
const ORBIT = 48
const SPARK_SPRITE_COUNT = 2 + WARD_SPARK_TRAIL_DOTS
const ALL_SPARK_SPRITES = WARD_MAX_SPARKS * SPARK_SPRITE_COUNT
const BLEND_ADD = 1

/** Milliseconds one turn takes at a level's spin (cooldown factor 1). */
const turnMs = (level: number): number =>
  (FULL_TURN / GOLDEN_WARD_LEVELS[level - 1].spinRadPerS) * 1_000

const makeWard = (level: number, options: Parameters<typeof makeActiveContext>[0] = {}) => {
  const scene = createSceneStub()
  const harness = makeActiveContext({ ...options, scene })
  const skill = new GoldenWard(harness.context)
  skill.setLevel(level)
  const sprites = vi
    .mocked(scene.add.sprite)
    .mock.results.map((result) => result.value as SpriteView)
  // Built order: 5 sparks x (head, glow, trail dots 1 to 12) with the skill; on the first level 5:
  // HALO_ORB_COUNT halo orbs, then the shade band.
  const haloStart = ALL_SPARK_SPRITES
  const shadeIndex = haloStart + HALO_ORB_COUNT
  return {
    ...harness,
    skill,
    scene,
    sparkSprites: sprites.slice(0, ALL_SPARK_SPRITES),
    halos: sprites.slice(haloStart, shadeIndex),
    shade: sprites[shadeIndex] as SpriteView | undefined,
    builtCount: sprites.length,
  }
}

const visibleCount = (sprites: SpriteView[]): number =>
  sprites.filter((sprite) => sprite.visible).length

/** The sprites of the index-th spark: head, glow and the 12 trail dots. */
const spark = (sprites: SpriteView[], index: number) => {
  const base = index * SPARK_SPRITE_COUNT
  return {
    head: sprites[base],
    glow: sprites[base + 1],
    trail: sprites.slice(base + 2, base + 2 + WARD_SPARK_TRAIL_DOTS),
    all: sprites.slice(base, base + SPARK_SPRITE_COUNT),
  }
}

const headAngle = (head: SpriteView, centreX = 0, centreY = 0): number =>
  Math.atan2(head.y - centreY, head.x - centreX)

/** The angle difference folded into [0, 2 PI). */
const turnedBy = (angle: number, from: number): number =>
  (((angle - from) % FULL_TURN) + FULL_TURN) % FULL_TURN

describe("Golden Ward sprites", () => {
  it("has 36 halo orbs, a 7.2 px spark hit radius, a 9 px halo band and a band multiplier of 0.7", () => {
    expect(HALO_ORB_COUNT).toBe(36)
    expect(WARD_SPARK_HIT_RADIUS_PX).toBe(7.2)
    expect(HALO_BAND_HALF_PX).toBe(9)
    expect(HALO_BAND_MULTIPLIER).toBe(0.7)
    expect(HALO_BAND_SLOT).toBe(5)
    expect(WARD_MAX_SPARKS).toBe(5)
  })

  it("the spark hit radius is the drawn glow radius (what you see is what hits)", () => {
    expect(WARD_SPARK_HIT_RADIUS_PX).toBe(WARD_SPARK_GLOW_RADIUS_PX)
  })

  it("builds the 70 spark sprites with the skill, all from glow_mask and none from the atlas", () => {
    const { scene, sparkSprites, halos, builtCount } = makeWard(1)
    const calls = vi.mocked(scene.add.sprite).mock.calls

    expect(builtCount).toBe(70)
    expect(ALL_SPARK_SPRITES).toBe(70)
    expect(sparkSprites).toHaveLength(70)
    expect(halos).toHaveLength(0)
    expect(calls.every((call) => call[2] === WARD_SPARK_TEXTURE_KEY)).toBe(true)
    expect(WARD_SPARK_TEXTURE_KEY).toBe("glow_mask")
  })

  it("the first setLevel(5) builds HALO_ORB_COUNT halo orbs and one shade band, once", () => {
    const { skill, scene, halos, shade } = makeWard(5)
    const calls = vi.mocked(scene.add.sprite).mock.calls

    expect(halos).toHaveLength(HALO_ORB_COUNT)
    expect(shade).toBeDefined()
    expect(calls).toHaveLength(70 + HALO_ORB_COUNT + 1)
    expect(calls.slice(70, 70 + HALO_ORB_COUNT).map((call) => call[3])).toEqual(
      Array(HALO_ORB_COUNT).fill(HALO_ORB_FRAMES[0])
    )
    expect(calls[70 + HALO_ORB_COUNT][2]).toBe(HALO_SHADE_TEXTURE_KEY)

    // Levelling up again, or back to 5, builds nothing more
    skill.setLevel(5)
    skill.setLevel(5)
    runSkill(skill, 1_000)
    expect(vi.mocked(scene.add.sprite).mock.results).toHaveLength(70 + HALO_ORB_COUNT + 1)
  })

  it("never builds another sprite below level 5, whatever the level or the time", () => {
    const { skill, scene } = makeWard(1)

    for (const level of [2, 3, 4]) skill.setLevel(level)
    runSkill(skill, 3_000)

    expect(vi.mocked(scene.add.sprite).mock.results).toHaveLength(70)
  })

  it("uses no atlas frame below level 5 and has no wardOrb frame list any more", () => {
    const { skill, scene } = makeWard(1)
    for (const level of [2, 3, 4]) skill.setLevel(level)
    runSkill(skill, 500)

    const calls = vi.mocked(scene.add.sprite).mock.calls
    expect(calls.every((call) => call[3] === undefined)).toBe(true)
    expect(Object.keys(skillAssets)).not.toContain("WARD_ORB_FRAMES")
  })

  it("draws the halo orbs 18 px wide, above the hero", () => {
    const { halos } = makeWard(5)

    // The stub frame is 83 px visible
    expect(HALO_ORB_SIZE_PX).toBe(18)
    for (const halo of halos) {
      expect(halo.scaleX).toBeCloseTo(HALO_ORB_SIZE_PX / 83, 9)
      expect(halo.depth).toBe(WARD_DEPTH)
    }
  })

  it.each([
    [1, 2],
    [2, 3],
    [3, 4],
    [4, 5],
    [5, 3],
  ])("level %i shows %i sparks of 14 sprites each, the rest hidden", (level, sparkCount) => {
    const { sparkSprites } = makeWard(level)

    expect(GOLDEN_WARD_LEVELS[level - 1].sparkCount).toBe(sparkCount)
    for (let index = 0; index < WARD_MAX_SPARKS; index++) {
      const shown = spark(sparkSprites, index).all.every((sprite) => sprite.visible)
      const hidden = spark(sparkSprites, index).all.every((sprite) => !sprite.visible)
      expect(index < sparkCount ? shown : hidden, `spark ${index}`).toBe(true)
    }
    expect(visibleCount(sparkSprites)).toBe(sparkCount * SPARK_SPRITE_COUNT)
  })

  it("level 5 shows HALO_ORB_COUNT black-purple orbs, the shade band and 3 sparks", () => {
    const { halos, shade, sparkSprites } = makeWard(5)

    expect(visibleCount(halos)).toBe(HALO_ORB_COUNT)
    expect(shade?.visible).toBe(true)
    expect(visibleCount(sparkSprites)).toBe(3 * SPARK_SPRITE_COUNT)
  })

  it("going from level 5 back below it hides the halo and the shade band, and shows the level's sparks", () => {
    const { skill, halos, shade, sparkSprites } = makeWard(5)

    skill.setLevel(4)

    expect(visibleCount(halos)).toBe(0)
    expect(shade?.visible).toBe(false)
    expect(visibleCount(sparkSprites)).toBe(5 * SPARK_SPRITE_COUNT)
  })

  it.each([1, 2, 3, 4, 5])(
    "level %i sparks are evenly spaced on the orbit around the hero's drawn centre",
    (level) => {
      const { skill, sparkSprites, player } = makeWard(level)
      Object.assign(player, { visualCentreOffsetY: -15 })
      Object.assign(player.container, { x: 100, y: -50 })
      const count = GOLDEN_WARD_LEVELS[level - 1].sparkCount

      skill.update(10, 1, 10)

      const heads = Array.from(
        { length: count },
        (_unused, index) => spark(sparkSprites, index).head
      )
      for (const head of heads) {
        expect(Math.hypot(head.x - 100, head.y - -65)).toBeCloseTo(ORBIT, 6)
      }
      for (let index = 1; index < count; index++) {
        const gap = turnedBy(
          headAngle(heads[index], 100, -65),
          headAngle(heads[index - 1], 100, -65)
        )
        expect(gap).toBeCloseTo(FULL_TURN / count, 6)
      }
    }
  )

  it.each([
    [1, 1.6],
    [2, 1.9],
    [3, 2.2],
    [4, 2.5],
    [5, 3.0],
  ])("level %i sparks turn at %f rad/s", (level, spin) => {
    const { skill, sparkSprites } = makeWard(level)

    runSkill(skill, 1_000)

    expect(GOLDEN_WARD_LEVELS[level - 1].spinRadPerS).toBe(spin)
    expect(headAngle(spark(sparkSprites, 0).head)).toBeCloseTo(spin, 6)
  })

  it("the spin is divided by the cooldown factor at every level, the halo's included", () => {
    for (const level of [1, 5]) {
      const { skill, sparkSprites } = makeWard(level)
      runSkill(skill, 1_000, { cooldownFactor: 0.5 })

      const spin = GOLDEN_WARD_LEVELS[level - 1].spinRadPerS / 0.5
      expect(turnedBy(headAngle(spark(sparkSprites, 0).head), 0), `level ${level}`).toBeCloseTo(
        spin % FULL_TURN,
        6
      )
    }
  })

  it("the halo's sparks are faster than level 4's for the same factor", () => {
    for (const factor of [1, 0.7]) {
      const four = makeWard(4)
      const five = makeWard(5)
      runSkill(four.skill, 500, { cooldownFactor: factor })
      runSkill(five.skill, 500, { cooldownFactor: factor })

      // Half a second: 2.5 / factor and 3.0 / factor rad, both below one turn
      expect(headAngle(spark(five.sparkSprites, 0).head)).toBeGreaterThan(
        headAngle(spark(four.sparkSprites, 0).head)
      )
    }
  })

  it("matches wardSparkAngle(index, count, spin) for every head", () => {
    const { skill, sparkSprites } = makeWard(3)

    runSkill(skill, 700)

    for (let index = 0; index < 4; index++) {
      const angle = wardSparkAngle(index, 4, 2.2 * 0.7)
      const { head } = spark(sparkSprites, index)
      expect(head.x).toBeCloseTo(Math.cos(angle) * ORBIT, 6)
      expect(head.y).toBeCloseTo(Math.sin(angle) * ORBIT, 6)
    }
  })

  it("level 5 draws the halo orbs on the ring (radius 48) turning slowly at 0.96 rad/s, divided by the factor", () => {
    const { skill, halos } = makeWard(5)

    runSkill(skill, 1_000)

    expect(HALO_ORB_SPIN_RAD_PER_S).toBe(0.96)
    expect(halos).toHaveLength(36)
    for (const halo of halos) expect(Math.hypot(halo.x, halo.y)).toBeCloseTo(48, 6)
    expect(Math.atan2(halos[0].y, halos[0].x)).toBeCloseTo(0.96, 6)
    // Evenly spaced
    expect(Math.atan2(halos[3].y, halos[3].x)).toBeCloseTo(
      0.96 + (3 * FULL_TURN) / HALO_ORB_COUNT,
      6
    )

    const focused = makeWard(5)
    runSkill(focused.skill, 1_000, { cooldownFactor: 0.5 })
    expect(Math.atan2(focused.halos[0].y, focused.halos[0].x)).toBeCloseTo(1.92, 6)
  })

  it("at level 5 two clocks run: the halo orbs at 0.96 / factor, the sparks at 3.0 / factor", () => {
    const { skill, halos, sparkSprites } = makeWard(5)

    runSkill(skill, 500, { cooldownFactor: 0.5 })

    expect(Math.atan2(halos[0].y, halos[0].x)).toBeCloseTo(0.96 / 0.5 / 2, 6)
    expect(headAngle(spark(sparkSprites, 0).head)).toBeCloseTo(3.0 / 0.5 / 2, 6)
  })

  it("level 5 draws the halo orbs around the hero's drawn centre (container.y + visualCentreOffsetY)", () => {
    const { skill, halos, player } = makeWard(5)
    Object.assign(player, { visualCentreOffsetY: -15 })
    Object.assign(player.container, { x: 100, y: -50 })

    skill.update(10, 1, 10)

    for (const halo of halos) {
      expect(Math.hypot(halo.x - 100, halo.y - (-50 - 15))).toBeCloseTo(ORBIT, 6)
    }
  })

  it("follows the hero", () => {
    const { skill, sparkSprites, player } = makeWard(1)

    Object.assign(player.container, { x: 120, y: -40 })
    skill.update(10, 1, 10)

    expect(
      Math.hypot(spark(sparkSprites, 0).head.x - 120, spark(sparkSprites, 0).head.y + 40)
    ).toBeCloseTo(ORBIT, 6)
  })

  it("loops the 12 halo orb frames at 20 fps at level 5", () => {
    const frameMs = 1000 / HALO_ORB_FPS
    const halo = makeWard(5)

    runSkill(halo.skill, frameMs * 2, { stepMs: frameMs + 0.001 })

    expect(HALO_ORB_FPS).toBe(20)
    expect(halo.halos[0].frameName).toBe(HALO_ORB_FRAMES[2])
  })

  it("clear() hides every sprite", () => {
    for (const level of [1, 5]) {
      const { skill, sparkSprites, halos, shade } = makeWard(level)
      runSkill(skill, 100)

      skill.clear()

      expect(visibleCount(sparkSprites) + visibleCount(halos)).toBe(0)
      expect(shade?.visible ?? false).toBe(false)
    }
  })
})

describe("Golden Ward spark look", () => {
  it("draws every spark like the old halo spark: head 3.2, glow 7.2 at 0.25, trail 12 dots, pink, additive, depth 11.5", () => {
    const { sparkSprites } = makeWard(1)
    const size = WARD_SPARK_TEXTURE_PX

    expect(WARD_SPARK_TRAIL_DOTS).toBe(12)
    expect(WARD_SPARK_TRAIL_STEP_RAD).toBe(0.055)
    expect(WARD_SPARK_COLOR).toBe(0xff5adc)
    expect(WARD_SPARK_DEPTH).toBe(11.5)
    expect(WARD_SPARK_HEAD_RADIUS_PX).toBe(3.2)
    expect(WARD_SPARK_GLOW_RADIUS_PX).toBe(7.2)
    expect(WARD_SPARK_GLOW_ALPHA).toBe(0.25)
    for (const sprite of sparkSprites) {
      expect(sprite.blendMode).toBe(BLEND_ADD)
      expect(sprite.tint).toBe(WARD_SPARK_COLOR)
      expect(sprite.depth).toBe(WARD_SPARK_DEPTH)
    }
    for (let index = 0; index < WARD_MAX_SPARKS; index++) {
      const { head, glow, trail } = spark(sparkSprites, index)
      expect(head.scaleX).toBeCloseTo((3.2 * 2) / size, 9)
      expect(head.alpha).toBe(1)
      expect(glow.scaleX).toBeCloseTo((7.2 * 2) / size, 9)
      expect(glow.alpha).toBe(0.25)
      trail.forEach((dot, offset) => {
        const j = offset + 1
        expect(dot.scaleX).toBeCloseTo((Math.max(0.64, 2.56 - 0.176 * j) * 2) / size, 9)
        expect(dot.alpha).toBeCloseTo(0.95 * (1 - j / 13), 9)
      })
    }
    // The last dot is still visible
    expect(spark(sparkSprites, 0).trail[11].alpha).toBeGreaterThan(0.05)
  })

  it.each([1, 5])(
    "level %i: the glow sits on the head and the trail dots ride the ring j x 0.055 rad behind",
    (level) => {
      const { skill, sparkSprites, player } = makeWard(level)
      Object.assign(player, { visualCentreOffsetY: -15 })
      Object.assign(player.container, { x: 100, y: -50 })
      const config = GOLDEN_WARD_LEVELS[level - 1]

      skill.update(10, 1, 700)

      for (let index = 0; index < config.sparkCount; index++) {
        const { head, glow, trail } = spark(sparkSprites, index)
        const angle = wardSparkAngle(index, config.sparkCount, (config.spinRadPerS * 10) / 1_000)
        expect(head.x).toBeCloseTo(100 + Math.cos(angle) * ORBIT, 6)
        expect(head.y).toBeCloseTo(-65 + Math.sin(angle) * ORBIT, 6)
        expect([glow.x, glow.y]).toEqual([head.x, head.y])
        trail.forEach((dot, offset) => {
          const behind = angle - (offset + 1) * 0.055
          expect(dot.x).toBeCloseTo(100 + Math.cos(behind) * ORBIT, 6)
          expect(dot.y).toBeCloseTo(-65 + Math.sin(behind) * ORBIT, 6)
        })
      }
    }
  )
})

describe("Golden Ward spark hits (levels 1-4)", () => {
  it("one spark crossing a resting enemy hits it once per pass at the real spin", () => {
    // The enemy sits at 90 degrees. A spark overlaps it (reach 7.2 + 14) once it is within 0.446 rad:
    // spark 0 from 0.70 s, spark 1 from 2.67 s, spark 0 again from 4.63 s
    const enemy = makeTarget(0, ORBIT)
    const { skill } = makeWard(1, { enemies: [enemy] })

    runSkill(skill, 2_000)
    expect(enemy.applyDamage).toHaveBeenCalledTimes(1)

    runSkill(skill, 1_000, { startMs: 2_000 })
    expect(enemy.applyDamage).toHaveBeenCalledTimes(2)

    runSkill(skill, 2_500, { startMs: 3_000 })
    // 5.5 s: the third pass
    expect(enemy.applyDamage).toHaveBeenCalledTimes(3)
  })

  it("hits a target whose body overlaps the spark's 7.2 px circle and not one just outside", () => {
    // Bodies of 14: the reach is 7.2 + 14 = 21.2 around spark 0, which is at angle 0.016 after 10 ms
    const reach = WARD_SPARK_HIT_RADIUS_PX + 14
    const justInside = makeTarget(ORBIT + reach - 1, 0)
    const justOutside = makeTarget(ORBIT + reach + 1, 0)
    const innerInside = makeTarget(ORBIT - reach + 1, 0)
    const innerOutside = makeTarget(ORBIT - reach - 1, 0)
    const { skill } = makeWard(1, {
      enemies: [justInside, justOutside, innerInside, innerOutside],
    })

    runSkill(skill, 10)

    expect(justInside.applyDamage).toHaveBeenCalledTimes(1)
    expect(innerInside.applyDamage).toHaveBeenCalledTimes(1)
    expect(justOutside.applyDamage).not.toHaveBeenCalled()
    expect(innerOutside.applyDamage).not.toHaveBeenCalled()
  })

  it("a target not touched by any spark takes no damage", () => {
    const outside = makeTarget(200, 0)
    const inBandButAway = makeTarget(0, ORBIT)
    const { skill } = makeWard(1, { enemies: [outside, inBandButAway] })

    // 0.2 s: the sparks have turned 0.32 rad and are still far from 90 degrees
    runSkill(skill, 200)

    expect(outside.applyDamage).not.toHaveBeenCalled()
    expect(inBandButAway.applyDamage).not.toHaveBeenCalled()
  })

  it("does nothing to a dead target", () => {
    const dead = makeTarget(ORBIT, 0, false, false)
    const { skill } = makeWard(1, { enemies: [dead] })

    runSkill(skill, 2_000)

    expect(dead.applyDamage).not.toHaveBeenCalled()
  })

  it("a radius-50 boss on the hero takes exactly 2 hits per spark in 1.7 turns", () => {
    // Window 0.9 x turn: hits at ~0, 0.9 and 1.8 turns; 1.7 turns holds two (a full 2 turns, three)
    const boss = makeTarget(0, 0)
    const { skill } = makeWard(4, { bosses: [boss] })
    const sparkCount = GOLDEN_WARD_LEVELS[3].sparkCount

    runSkill(skill, turnMs(4) * 1.7)

    expect(BOSS_BODY_RADIUS_PX).toBe(50)
    expect(boss.applyDamage).toHaveBeenCalledTimes(2 * sparkCount)
  })

  it("a boss on the hero is hit once per spark per 0.9 turn, never faster", () => {
    const boss = makeTarget(0, 0)
    const { skill, callbacks } = makeWard(1, { bosses: [boss] })
    const windowMs = WARD_SPARK_REHIT_TURN * turnMs(1)
    const hitTimes: number[] = []
    callbacks.onDamageDealt.mockImplementation(() => hitTimes.push(elapsed))
    let elapsed = 0

    for (let passed = 0; passed < turnMs(1) * 2.5; passed += 10) {
      elapsed += 10
      skill.update(10, 1, elapsed)
    }

    // 2 sparks, a hit each in the first frame, then every window
    expect(hitTimes.slice(0, 2)).toEqual([10, 10])
    const second = hitTimes.filter((time) => time > 10)
    expect(second[0]).toBeGreaterThanOrEqual(10 + windowMs)
    expect(second[0]).toBeLessThan(10 + windowMs + 20)
  })

  it("the Divine Halo hits a boss more often than level 4 does", () => {
    const duration = turnMs(4) * 1.7
    const levelFour = makeTarget(0, 0)
    runSkill(makeWard(4, { bosses: [levelFour] }).skill, duration)
    const halo = makeTarget(0, 0)
    runSkill(makeWard(5, { bosses: [halo] }).skill, duration)

    expect(halo.applyDamage.mock.calls.length).toBeGreaterThan(
      levelFour.applyDamage.mock.calls.length
    )
  })

  it("hits an enemy and a boss with the level's multiplier, one crit roll per hit", () => {
    const enemy = makeTarget(ORBIT, 0)
    const boss = makeTarget(0, 0)
    const { skill, callbacks } = makeWard(1, {
      enemies: [enemy],
      bosses: [boss],
      rolls: [0.1, 0.9],
      atk: 40,
      critChance: 0.5,
      critRollChance: 0.5, // feature 036: the roll uses critRollChance, not critChance
    })

    // The enemy sits at angle 0: spark 0 is on it in the first frame. The boss takes its two hits then.
    runSkill(skill, 10)

    const config = GOLDEN_WARD_LEVELS[0]
    expect(config.multiplier).toBe(1.05)
    const crit = skillHitDamage(40, config.multiplier, true, 2)
    const plain = skillHitDamage(40, config.multiplier, false, 2)
    // Order: the enemy loop first (a crit), then the boss (two hits: 0.9 and the default 0.99)
    expect(enemy.applyDamage).toHaveBeenCalledWith(crit)
    expect(boss.applyDamage).toHaveBeenCalledTimes(2)
    expect(boss.applyDamage).toHaveBeenNthCalledWith(1, plain)
    expect(boss.applyDamage).toHaveBeenNthCalledWith(2, plain)
    expect(callbacks.onDamageDealt.mock.calls.map((call) => call[3])).toEqual([true, false, false])
  })

  it("rolls the crit at critRollChance, not at critChance (feature 036)", () => {
    const noCrit = makeWard(1, {
      enemies: [makeTarget(ORBIT, 0)],
      rolls: [0.4],
      atk: 40,
      critChance: 0.9,
      critRollChance: 0.3,
    })
    const crit = makeWard(1, {
      enemies: [makeTarget(ORBIT, 0)],
      rolls: [0.2],
      atk: 40,
      critChance: 0.9,
      critRollChance: 0.3,
    })

    runSkill(noCrit.skill, 10)
    runSkill(crit.skill, 10)

    expect(noCrit.callbacks.onDamageDealt.mock.calls[0][3]).toBe(false)
    expect(crit.callbacks.onDamageDealt.mock.calls[0][3]).toBe(true)
  })

  it.each([
    [1, 1.05],
    [2, 0.88],
    [3, 0.83],
    [4, 0.78],
  ])("level %i hits for %f x atk", (level, multiplier) => {
    const boss = makeTarget(0, 0)
    const { skill } = makeWard(level, { bosses: [boss], rolls: [0.99], atk: 100 })

    runSkill(skill, 10)

    expect(GOLDEN_WARD_LEVELS[level - 1].multiplier).toBe(multiplier)
    expect(boss.applyDamage).toHaveBeenCalledWith(skillHitDamage(100, multiplier, false, 2))
  })

  it("never pushes: no applyKnockback and no velocity, at any level, bosses included", () => {
    const enemy = makeTarget(ORBIT, 0)
    const boss = makeTarget(0, 0)
    for (const level of [1, 4, 5]) {
      const { skill } = makeWard(level, { enemies: [enemy], bosses: [boss] })
      runSkill(skill, 3_000)
    }

    expect(enemy.applyDamage).toHaveBeenCalled()
    expect(enemy.applyKnockback).not.toHaveBeenCalled()
    expect(enemy.sprite.body.setVelocity).not.toHaveBeenCalled()
    expect(boss.applyKnockback).not.toHaveBeenCalled()
    expect(boss.sprite.body.setVelocity).not.toHaveBeenCalled()
  })

  it("hands a kill over once, after the pass, and stops hitting a target that died", () => {
    const enemy = makeTarget(ORBIT, 0, true)
    const boss = makeTarget(0, 0, true)
    const { skill, callbacks } = makeWard(2, { enemies: [enemy], bosses: [boss] })

    runSkill(skill, 10)

    expect(callbacks.onEnemyKilled).toHaveBeenCalledTimes(1)
    expect(callbacks.onBossKilled).toHaveBeenCalledTimes(1)
    expect(enemy.applyDamage).toHaveBeenCalledTimes(1)
    // All three sparks overlap the boss in the same frame, but it died of the first hit
    expect(boss.applyDamage).toHaveBeenCalledTimes(1)
  })

  it("uses the time ActiveSkillSystem passes: hit times are stamped on the target's spark slot", () => {
    const enemy = makeTarget(ORBIT, 0)
    const { skill } = makeWard(1, { enemies: [enemy] })

    skill.update(10, 1, 5_000)

    expect(enemy.wardHitMs[0]).toBe(5_000)
    expect(enemy.wardHitMs[1]).toBe(Number.NEGATIVE_INFINITY)
    expect(enemy.wardHitMs[HALO_BAND_SLOT]).toBe(Number.NEGATIVE_INFINITY)
  })

  it("a cooldown factor of 0.7 shortens the re-hit window with the faster spin", () => {
    const boss = makeTarget(0, 0)
    const { skill } = makeWard(1, { bosses: [boss] })
    const windowMs = WARD_SPARK_REHIT_TURN * turnMs(1) * 0.7

    runSkill(skill, windowMs - 20, { cooldownFactor: 0.7 })
    expect(boss.applyDamage).toHaveBeenCalledTimes(2)
    runSkill(skill, 40, { cooldownFactor: 0.7, startMs: windowMs - 20 })

    expect(boss.applyDamage).toHaveBeenCalledTimes(4)
  })
})

describe("Divine Halo hits (level 5)", () => {
  /** The damage of one band hit and of one spark hit at atk 40 (no crit). */
  const bandDamage = skillHitDamage(40, 0.7, false, 2)
  const sparkDamage = skillHitDamage(40, 1, false, 2)
  const hitsOf = (target: ReturnType<typeof makeTarget>, damage: number): number =>
    target.applyDamage.mock.calls.filter((call) => call[0] === damage).length

  it("hits every target overlapping the band 48 +- 9 (+ its body), wherever it stands, and none outside it", () => {
    // Targets have a body of 14: they are hit from 48 - 23 = 25 to 48 + 23 = 71 px from the centre
    const left = makeTarget(-ORBIT, 0)
    const above = makeTarget(0, 40)
    const justInside = makeTarget(48 + HALO_BAND_HALF_PX + 14 - 1, 0)
    const justOutside = makeTarget(48 + HALO_BAND_HALF_PX + 14 + 1, 0)
    const innerEdge = makeTarget(0, -(48 - HALO_BAND_HALF_PX - 14 + 1))
    const inner = makeTarget(15, 0)
    const { skill } = makeWard(5, {
      enemies: [left, above, justInside, justOutside, innerEdge, inner],
    })

    runSkill(skill, 10)

    expect(hitsOf(left, bandDamage)).toBe(1)
    expect(hitsOf(above, bandDamage)).toBe(1)
    expect(hitsOf(justInside, bandDamage)).toBe(1)
    expect(hitsOf(innerEdge, bandDamage)).toBe(1)
    // 15 px from the centre: 33 from the ring, beyond the reach of 23
    expect(inner.applyDamage).not.toHaveBeenCalled()
    expect(justOutside.applyDamage).not.toHaveBeenCalled()
  })

  it("hits around the drawn centre: a stub offset of -15 moves the band", () => {
    // 65 px below the container: 65 from a centre at 0 (in the band, which reaches 71), but 80 from
    // the drawn centre (out). 85 px above: 85 from 0 (out), 70 from the drawn centre (in).
    const below = makeTarget(0, 65)
    const above = makeTarget(0, -85)
    const { skill, player } = makeWard(5, { enemies: [below, above] })
    Object.assign(player, { visualCentreOffsetY: -15 })

    runSkill(skill, 10)

    expect(below.applyDamage).not.toHaveBeenCalled()
    expect(above.applyDamage).toHaveBeenCalledTimes(1)
  })

  it("the band hits each target once per WARD_REHIT_MS, and Focus shortens that with the factor", () => {
    const enemy = makeTarget(ORBIT, 0)
    const { skill } = makeWard(5, { enemies: [enemy] })

    runSkill(skill, 1_000)
    // At 10, 260, 510, 760 ms
    expect(hitsOf(enemy, bandDamage)).toBe(4)
    expect(WARD_REHIT_MS).toBe(250)

    const focused = makeTarget(ORBIT, 0)
    const focusedWard = makeWard(5, { enemies: [focused] })
    runSkill(focusedWard.skill, 1_000, { cooldownFactor: 0.7 })
    // 175 ms window: hits at 10, 185, 360, 535, 710, 885
    expect(hitsOf(focused, bandDamage)).toBe(6)
  })

  it("the sparks hit on top of the band: a target in the band under a spark takes both in that frame", () => {
    const enemy = makeTarget(ORBIT, 0)
    const { skill } = makeWard(5, { enemies: [enemy], rolls: [0.99, 0.99] })

    runSkill(skill, 10)

    // Band first, then spark 0 (at 0.03 rad), each with its own multiplier
    expect(enemy.applyDamage).toHaveBeenCalledTimes(2)
    expect(enemy.applyDamage).toHaveBeenNthCalledWith(1, bandDamage)
    expect(enemy.applyDamage).toHaveBeenNthCalledWith(2, sparkDamage)
    expect(enemy.wardHitMs[0]).toBe(10)
    expect(enemy.wardHitMs[HALO_BAND_SLOT]).toBe(10)
  })

  it("the sparks keep their own re-hit memory: one hit per spark per 0.9 turn, whatever the band does", () => {
    const enemy = makeTarget(ORBIT, 0)
    const { skill } = makeWard(5, { enemies: [enemy] })

    // 0.5 s: spark 0 on it at the start; spark 2 (at 240 degrees) reaches 90 degrees at about 0.55 s
    runSkill(skill, 400)

    expect(hitsOf(enemy, sparkDamage)).toBe(1)
    expect(hitsOf(enemy, bandDamage)).toBe(2)
  })

  it("a kill by the band stops the pass: the spark does not hit the dead target", () => {
    const enemy = makeTarget(ORBIT, 0, true)
    const { skill, callbacks } = makeWard(5, { enemies: [enemy] })

    runSkill(skill, 10)

    expect(enemy.applyDamage).toHaveBeenCalledTimes(1)
    expect(callbacks.onEnemyKilled).toHaveBeenCalledTimes(1)
  })

  it("stores the band hit time in slot 5 (HALO_BAND_SLOT) and the spark hit in its own slot", () => {
    const enemy = makeTarget(ORBIT, 0)
    const { skill } = makeWard(5, { enemies: [enemy] })

    skill.update(10, 1, 777)

    expect(enemy.wardHitMs[HALO_BAND_SLOT]).toBe(777)
    expect(enemy.wardHitMs[0]).toBe(777)
    expect(enemy.wardHitMs[1]).toBe(Number.NEGATIVE_INFINITY)
  })

  it("hits a boss like an enemy: the band with 0.7 and each spark with 1.0", () => {
    const boss = makeTarget(0, 0)
    const { skill } = makeWard(5, { bosses: [boss], rolls: [0.99], atk: 40 })

    runSkill(skill, 10)

    expect(hitsOf(boss, bandDamage)).toBe(1)
    expect(hitsOf(boss, sparkDamage)).toBe(3)
  })

  it("the sparks hit at 3.0 / factor: Focus speeds the hits up", () => {
    const duration = 1_000
    const plain = makeTarget(ORBIT, 0)
    runSkill(makeWard(5, { enemies: [plain] }).skill, duration)
    const focused = makeTarget(ORBIT, 0)
    runSkill(makeWard(5, { enemies: [focused] }).skill, duration, { cooldownFactor: 0.5 })

    expect(hitsOf(focused, sparkDamage)).toBeGreaterThan(hitsOf(plain, sparkDamage))
  })
})

describe("Small enemies hugging the hero (orbit 48, centred on the drawn centre)", () => {
  // heroKeepOutDistance: a swarmer (body 10.8) rests at 21.8 px from the hero's body point, a
  // normal one (18) at 29. The orbit centre is 15.48 px above the body point (the warrior's).
  const OFFSET_Y = -15.48

  // Revision 3: the band is 9 px each side, so a swarmer pressed against the hero's side
  // (26.7 px from the orbit centre) is not touched by the halo. Revision 4: the sparks' 7.2 px
  // circle does not reach it either; its feet (37.3 px) and a normal enemy at the side still are
  it.each([
    [10.8, "feet", 0, 21.8, [1, 5]],
    [18, "feet", 0, 29, [1, 5]],
    [18, "side", 29, 0, [1, 5]],
  ])(
    "a body-%f enemy resting at the hero's %s (%f, %f) is hit by a spark pass and by the halo",
    (radius, _where, offsetX, offsetY, levels) => {
      for (const level of levels) {
        const enemy = makeTarget(offsetX, offsetY)
        enemy.bodyRadius = radius
        const { skill, player } = makeWard(level, { enemies: [enemy] })
        Object.assign(player, { visualCentreOffsetY: OFFSET_Y })

        runSkill(skill, 4_500)

        expect(enemy.applyDamage, `level ${level}`).toHaveBeenCalled()
      }
    }
  )

  it("a swarmer pressed against the hero's side is touched by neither the sparks nor the halo", () => {
    for (const level of [1, 5]) {
      const enemy = makeTarget(21.8, 0)
      enemy.bodyRadius = 10.8
      const { skill, player } = makeWard(level, { enemies: [enemy] })
      Object.assign(player, { visualCentreOffsetY: OFFSET_Y })

      runSkill(skill, 4_500)

      expect(enemy.applyDamage, `level ${level}`).not.toHaveBeenCalled()
    }
  })

  it("a swarmer standing on the hero's head (inside the ring, as drawn) is not hit by the halo", () => {
    const enemy = makeTarget(0, -21.8)
    enemy.bodyRadius = 10.8
    const { skill, player } = makeWard(5, { enemies: [enemy] })
    Object.assign(player, { visualCentreOffsetY: OFFSET_Y })

    runSkill(skill, 1_000)

    expect(enemy.applyDamage).not.toHaveBeenCalled()
  })
})

describe("Divine Halo shade band", () => {
  it("is one normal-blend sprite of a texture generated once, under the halo orbs", () => {
    const { shade, scene } = makeWard(5)

    expect(shade?.depth).toBe(HALO_SHADE_DEPTH)
    expect(HALO_SHADE_DEPTH).toBe(10.5)
    expect(HALO_SHADE_DEPTH).toBeLessThan(WARD_DEPTH)
    expect(shade?.alpha).toBe(HALO_SHADE_ALPHA)
    expect(HALO_SHADE_ALPHA).toBe(0.45)
    expect(shade?.blendMode).toBe(0)
    expect(HALO_SHADE_COLOR).toBe(0x23052d)
    expect(HALO_SHADE_WIDTH_PX).toBe(18)
    const graphics = vi.mocked(scene.make.graphics).mock.results[0].value as {
      lineStyle: { mock: { calls: number[][] } }
      strokeCircle: { mock: { calls: number[][] } }
      generateTexture: { mock: { calls: unknown[][] } }
    }
    expect(graphics.lineStyle.mock.calls[0].slice(0, 2)).toEqual([
      HALO_SHADE_WIDTH_PX,
      HALO_SHADE_COLOR,
    ])
    expect(graphics.strokeCircle.mock.calls[0][2]).toBe(ORBIT)
    expect(graphics.generateTexture.mock.calls[0][0]).toBe(HALO_SHADE_TEXTURE_KEY)
  })

  it("is generated once per scene: a second ward in the same scene reuses the texture", () => {
    const scene = createSceneStub()
    const first = new GoldenWard(makeActiveContext({ scene }).context)
    first.setLevel(5)
    first.setLevel(5)
    const second = new GoldenWard(makeActiveContext({ scene }).context)
    second.setLevel(5)

    expect(vi.mocked(scene.make.graphics)).toHaveBeenCalledTimes(1)
  })

  it("follows the orbit centre, the hero's drawn middle, and ignores the spin", () => {
    const { skill, shade, player } = makeWard(5)
    Object.assign(player, { visualCentreOffsetY: -15 })
    Object.assign(player.container, { x: 100, y: -50 })

    skill.update(10, 1, 10)

    expect([shade?.x, shade?.y]).toEqual([100, -65])
  })

  it("is hidden below level 5 and by clear()", () => {
    const { skill, shade } = makeWard(5)
    expect(shade?.visible).toBe(true)

    skill.clear()

    expect(shade?.visible).toBe(false)
  })
})

describe("Golden Ward single-target check (FR-011)", () => {
  const rowOf = (level: number): WardRow => ({
    kind: "ward",
    sparkCount: GOLDEN_WARD_LEVELS[level - 1].sparkCount,
    multiplier: GOLDEN_WARD_LEVELS[level - 1].multiplier,
    spinRadPerS: GOLDEN_WARD_LEVELS[level - 1].spinRadPerS,
    bandMultiplier: level === 5 ? HALO_BAND_MULTIPLIER : 0,
    bandRehitMs: WARD_REHIT_MS,
  })

  it("rates 0.535, 0.798, 1.162, 1.552 and 4.232 (the data-model values)", () => {
    const rates = [1, 2, 3, 4, 5].map((level) => singleTargetRate(rowOf(level)))

    const expected = [0.535, 0.798, 1.162, 1.552, 4.232]
    rates.forEach((rate, index) => expect(rate).toBeCloseTo(expected[index], 3))
  })

  it("the table rises every level and level 5 is at least 1.3 times level 4", () => {
    const rates = [1, 2, 3, 4, 5].map((level) => singleTargetRate(rowOf(level)))

    for (let level = 1; level < 5; level++) expect(rates[level]).toBeGreaterThan(rates[level - 1])
    expect(rates[4]).toBeGreaterThanOrEqual(1.3 * rates[3])
  })

  it("the scripted lone-target case agrees with the helper at every level", () => {
    for (const level of [1, 2, 3, 4, 5]) {
      const config = GOLDEN_WARD_LEVELS[level - 1]
      // On the orbit at 90 degrees (the halo: on the ring); a big attack keeps rounding out of it
      const lone = makeTarget(0, config.orbitRadiusPx)
      const { skill } = makeWard(level, { enemies: [lone], atk: 100_000, critChance: 0 })

      // A minute of play, frames of 10 ms
      runSkill(skill, 60_000)

      const scriptedDamage = lone.applyDamage.mock.calls.reduce(
        (sum, call) => sum + (call[0] as number),
        0
      )
      const scripted = scriptedDamage / 100_000 / 60
      expect(Math.abs(scripted - singleTargetRate(rowOf(level))), `level ${level}`).toBeLessThan(
        0.08
      )
    }
  })
})
