import { afterEach, describe, expect, it, vi } from "vitest"
import { ToxicPool } from "@/game/systems/actives/ToxicPool"
import { SkillHits } from "@/game/systems/skills/skillHits"
import type { AreaHit } from "@/game/systems/skills/skillHits"
import { SKILLS_ATLAS_KEY, TOXIC_FRAME, TOXIC_MEGA_FRAME } from "@/game/effects/skillAssets"
import {
  BLOOM_MIN_INTERVAL_MS,
  POISON_MEMORY_MS,
  POOL_FALLBACK_DISTANCE_PX,
  POOL_STACK_OFFSET_PX,
  TOXIC_POOL_LEVELS,
  TOXIC_POOL_SIZE,
  VENOM_BLOOM,
} from "@/data/activeSkills.config"
import { fanAngle, ticksDue } from "@/data/activeSkills.rules"
import {
  TOXIC_ALPHA,
  TOXIC_FADE_MS,
  TOXIC_MEGA_BODY_WIDTH_SHARE,
  TOXIC_PULSE_AMPLITUDE,
  TOXIC_PULSE_MS,
  TOXIC_WIDTH_PER_RADIUS,
  TOXIC_Y_SCALE,
} from "@/data/skillArt.config"
import {
  createSceneStub,
  PHONE_VIEW_AT_ORIGIN,
  setStubWorldView,
  WIDE_STUB_VIEW,
} from "../../../helpers/phaserStub"
import {
  asEnemy,
  makeActiveContext,
  makeTarget,
  runSkill,
} from "../../../helpers/activeSkillHarness"
import type { TargetStub } from "../../../helpers/activeSkillHarness"
import { singleTargetRate } from "../../data/helpers/singleTargetRate"
import type { PoolRow } from "../../data/helpers/singleTargetRate"

// Feature 028 T020 (FR-008; research R5; data-model §5): Toxic Pool -> Venom Bloom.

afterEach(() => {
  vi.restoreAllMocks()
})

const REAL_HIT_AREA = SkillHits.prototype.hitArea

interface SpriteView {
  visible: boolean
  alpha: number
  x: number
  y: number
  scaleX: number
  frameName?: string
}

const makeToxic = (level: number, options: Parameters<typeof makeActiveContext>[0] = {}) => {
  const scene = createSceneStub()
  const harness = makeActiveContext({ ...options, scene })
  // Every area hit, recorded as a copy (the skill refills one member), and still carried out.
  const areaHits: AreaHit[] = []
  vi.spyOn(SkillHits.prototype, "hitArea").mockImplementation(function (this: SkillHits, hit) {
    areaHits.push({ ...hit })
    REAL_HIT_AREA.call(this, hit)
  })
  const skill = new ToxicPool(harness.context)
  skill.setLevel(level)
  const sprites = (): SpriteView[] =>
    vi.mocked(scene.add.sprite).mock.results.map((result) => result.value as SpriteView)
  return { ...harness, skill, scene, areaHits, sprites }
}

/** Runs the skill one frame at a time; returns the elapsed time reached. */
const stepTo = (
  skill: ToxicPool,
  fromMs: number,
  toMs: number,
  stepMs = 10,
  cooldownFactor = 1
): number => {
  let elapsedMs = fromMs
  while (elapsedMs < toMs) {
    elapsedMs += stepMs
    skill.update(stepMs, cooldownFactor, elapsedMs)
  }
  return elapsedMs
}

describe("Toxic Pool placement", () => {
  it("places the k-th pool on the k-th nearest enemy", () => {
    const near = makeTarget(100, 0)
    const mid = makeTarget(0, 200)
    const far = makeTarget(-400, 0)
    const { skill, areaHits } = makeToxic(3, { enemies: [far, near, mid] })

    runSkill(skill, TOXIC_POOL_LEVELS[2].cooldownMs)
    stepTo(skill, TOXIC_POOL_LEVELS[2].cooldownMs, TOXIC_POOL_LEVELS[2].cooldownMs + 500, 10)

    const centres = areaHits.slice(0, 2).map((hit) => [hit.centreX, hit.centreY])
    expect(centres).toEqual([
      [100, 0],
      [0, 200],
    ])
  })

  it("with fewer enemies than pools the extra pool sits on the nearest one, shifted on a ring", () => {
    const lone = makeTarget(150, 40)
    const { skill, areaHits } = makeToxic(3, { enemies: [lone] })

    const castAt = runSkill(skill, TOXIC_POOL_LEVELS[2].cooldownMs)
    stepTo(skill, castAt, castAt + 500)

    expect(areaHits).toHaveLength(2)
    expect([areaHits[0].centreX, areaHits[0].centreY]).toEqual([150, 40])
    const angle = fanAngle(1, 2, 360, 0)
    expect(areaHits[1].centreX).toBeCloseTo(150 + Math.cos(angle) * POOL_STACK_OFFSET_PX, 9)
    expect(areaHits[1].centreY).toBeCloseTo(40 + Math.sin(angle) * POOL_STACK_OFFSET_PX, 9)
    // The lone enemy sits in both pools
    expect(lone.applyDamage).toHaveBeenCalledTimes(2)
  })

  it("with no enemy in range a pool lands on a seeded point around the hero", () => {
    const outOfRange = makeTarget(900, 0)
    const { skill, areaHits, scene } = makeToxic(1, { enemies: [outOfRange], rolls: [0.25] })
    // Feature 043, research R7: targets are chosen only inside the visible view, so the stub view is
    // widened to hold the target and the range alone decides, as the test intends
    setStubWorldView(scene, WIDE_STUB_VIEW)

    const castAt = runSkill(skill, TOXIC_POOL_LEVELS[0].cooldownMs)
    stepTo(skill, castAt, castAt + 500)

    const angle = 0.25 * Math.PI * 2
    expect(areaHits[0].centreX).toBeCloseTo(Math.cos(angle) * POOL_FALLBACK_DISTANCE_PX, 9)
    expect(areaHits[0].centreY).toBeCloseTo(Math.sin(angle) * POOL_FALLBACK_DISTANCE_PX, 9)
  })

  it("rolls the pool's crit at critRollChance, not critChance (feature 036)", () => {
    const noCrit = makeToxic(1, {
      enemies: [makeTarget(150, 0)],
      rolls: [0.4],
      critChance: 0.9,
      critRollChance: 0.3,
    })
    const crit = makeToxic(1, {
      enemies: [makeTarget(150, 0)],
      rolls: [0.2],
      critChance: 0.9,
      critRollChance: 0.3,
    })

    for (const { skill } of [noCrit, crit]) {
      const castAt = runSkill(skill, TOXIC_POOL_LEVELS[0].cooldownMs)
      stepTo(skill, castAt, castAt + 500)
    }

    expect(noCrit.callbacks.onDamageDealt.mock.calls[0][3]).toBe(false)
    expect(crit.callbacks.onDamageDealt.mock.calls[0][3]).toBe(true)
  })

  it("a boss is a target like an enemy", () => {
    const boss = makeTarget(200, 0)
    const { skill, areaHits } = makeToxic(1, { bosses: [boss] })

    const castAt = runSkill(skill, TOXIC_POOL_LEVELS[0].cooldownMs)
    stepTo(skill, castAt, castAt + 500)

    expect([areaHits[0].centreX, areaHits[0].centreY]).toEqual([200, 0])
    expect(boss.applyDamage).toHaveBeenCalled()
  })

  it("ignores dead enemies and a cooldownFactor shortens the period", () => {
    const dead = makeTarget(50, 0, false, false)
    const alive = makeTarget(300, 0)
    const { skill, areaHits } = makeToxic(1, { enemies: [dead, alive] })

    const castAt = runSkill(skill, 2_090, { cooldownFactor: 0.7 })
    expect(areaHits).toHaveLength(0)
    stepTo(skill, castAt, castAt + 520, 10, 0.7)

    expect([areaHits[0].centreX, areaHits[0].centreY]).toEqual([300, 0])
  })
})

describe("Toxic Pool revision 1 and 2 sizes (data-model section 5)", () => {
  it("has halved radii for levels 1-4, a 2x Mega (radius 90) and a 2x bloom (55)", () => {
    expect(TOXIC_POOL_LEVELS.map((level) => level.radius)).toEqual([30, 32.5, 35, 40, 90])
    expect(VENOM_BLOOM.radius).toBe(55)
    expect(POOL_STACK_OFFSET_PX).toBe(15)
    expect(TOXIC_Y_SCALE).toBeCloseTo(71 / 169, 2)
  })
})

describe("Toxic Pool ticks", () => {
  it.each([1, 2, 3, 4, 5])(
    "level %i ticks every tickMs for durationMs, then frees its sprite",
    (level) => {
      const config = TOXIC_POOL_LEVELS[level - 1]
      const enemy = makeTarget(100, 0)
      const { skill, areaHits, sprites } = makeToxic(level, { enemies: [enemy] })

      const castAt = runSkill(skill, config.cooldownMs)
      // Stop before the next cast
      const endMs = castAt + config.durationMs + 100
      const ticksBefore = areaHits.length
      stepTo(skill, castAt, endMs, 10, 10)

      // The pools of a cast tick Math.floor(duration / tick) times each
      const ticksPerPool = Math.floor(config.durationMs / config.tickMs)
      expect(areaHits.length - ticksBefore).toBe(ticksPerPool * config.poolsPerCast)
      expect(areaHits[0]).toMatchObject({
        radius: config.radius,
        multiplier: config.tickMultiplier,
        knockback: 0,
      })
      skill.clear()
      expect(sprites().filter((sprite) => sprite.visible)).toHaveLength(0)
    }
  )

  it("one pool ticks exactly ticksDue times in its lifetime, never after, with no knockback", () => {
    const config = TOXIC_POOL_LEVELS[0]
    const enemy = makeTarget(100, 0)
    const { skill, areaHits, sprites } = makeToxic(1, { enemies: [enemy] })

    const castAt = runSkill(skill, config.cooldownMs)
    // Frames of 7 ms, so ticks fall inside frames
    const stepMs = 7
    // A huge cooldown stops a second cast
    stepTo(skill, castAt, castAt + config.durationMs + 50, stepMs, 100)

    expect(areaHits).toHaveLength(6)
    expect(areaHits.every((hit) => hit.knockback === 0)).toBe(true)
    expect(sprites().some((sprite) => sprite.visible)).toBe(false)
    expect(enemy.sprite.body.setVelocity).not.toHaveBeenCalled()
  })

  it("a long frame still delivers every tick that fell in it", () => {
    const config = TOXIC_POOL_LEVELS[0]
    const { skill, areaHits } = makeToxic(1, { enemies: [makeTarget(100, 0)] })

    const castAt = runSkill(skill, config.cooldownMs)
    skill.update(1_600, 100, castAt + 1_600)

    expect(areaHits).toHaveLength(ticksDue(1_600, 1_600, config.tickMs))
    expect(areaHits).toHaveLength(3)
  })

  it("marks every enemy a tick hit as poisoned for POISON_MEMORY_MS", () => {
    const inside = makeTarget(100, 0)
    const outside = makeTarget(100 + 500, 0)
    const { skill } = makeToxic(1, { enemies: [inside, outside] })
    // Pool lands on the nearest (inside); the other is 500 px away from it

    const castAt = runSkill(skill, TOXIC_POOL_LEVELS[0].cooldownMs)
    const elapsedMs = stepTo(skill, castAt, castAt + 500)

    expect(inside.poisonedUntilMs).toBe(elapsedMs + POISON_MEMORY_MS)
    expect(outside.poisonedUntilMs).toBe(0)
  })

  it("a pool damages a boss every tick (bosses are not in the per-tick enemy set)", () => {
    const boss = makeTarget(100, 0)
    const { skill } = makeToxic(1, { bosses: [boss] })

    const castAt = runSkill(skill, TOXIC_POOL_LEVELS[0].cooldownMs)
    stepTo(skill, castAt, castAt + 1_050, 10, 100)

    expect(boss.applyDamage).toHaveBeenCalledTimes(2)
  })

  it("an enemy is hit once per tick even when two pools overlap", () => {
    const lone = makeTarget(150, 0)
    const { skill, areaHits } = makeToxic(3, { enemies: [lone] })

    const castAt = runSkill(skill, TOXIC_POOL_LEVELS[2].cooldownMs)
    stepTo(skill, castAt, castAt + 500, 10, 100)

    // Two pools, one tick each: the hit set is cleared between ticks, so each pool hits it
    expect(areaHits).toHaveLength(2)
    expect(lone.applyDamage).toHaveBeenCalledTimes(2)
  })

  it("a full sprite pool skips the pool without failing", () => {
    const { skill, scene, sprites } = makeToxic(5, { enemies: [makeTarget(100, 0)] })
    const built = sprites().length

    // A tiny cooldown casts every frame; sprites are fixed
    stepTo(skill, 0, 1_000, 10, 0.001)

    expect(vi.mocked(scene.add.sprite).mock.results).toHaveLength(built)
    expect(sprites().filter((sprite) => sprite.visible).length).toBeLessThanOrEqual(TOXIC_POOL_SIZE)
  })

  it("builds its sprite pool once, in the constructor", () => {
    const { sprites } = makeToxic(1)
    expect(sprites()).toHaveLength(TOXIC_POOL_SIZE)
  })
})

describe("Toxic Pool art", () => {
  const radius = TOXIC_POOL_LEVELS[0].radius

  it("shows one still puddle frame at the pool's place and never changes its frame", () => {
    const config = TOXIC_POOL_LEVELS[0]
    const { skill, sprites } = makeToxic(1, { enemies: [makeTarget(100, 0)] })
    const castAt = runSkill(skill, config.cooldownMs)
    const pool = sprites().find((sprite) => sprite.visible) as SpriteView
    expect([pool.x, pool.y]).toEqual([100, 0])
    expect(pool.alpha).toBeCloseTo(TOXIC_ALPHA, 9)

    const setFrame = (pool as unknown as { setFrame: ReturnType<typeof vi.fn> }).setFrame
    setFrame.mockClear()
    for (let age = 50; age <= 1_000; age += 50) skill.update(50, 100, castAt + age)
    expect(setFrame).not.toHaveBeenCalled()
    expect(pool.frameName).toBe(TOXIC_FRAME)
  })

  it("pulses its scale by +-4% over 1.2 s", () => {
    const config = TOXIC_POOL_LEVELS[0]
    const { skill, sprites } = makeToxic(1, { enemies: [makeTarget(100, 0)] })
    const castAt = runSkill(skill, config.cooldownMs)
    const pool = sprites().find((sprite) => sprite.visible) as SpriteView
    // The stub frame is 77 wide untrimmed but 70 visible (cutWidth); the puddle is radius * 2 wide
    const baseScale = (config.radius * TOXIC_WIDTH_PER_RADIUS) / 70

    skill.update(TOXIC_PULSE_MS / 4, 100, castAt + TOXIC_PULSE_MS / 4)
    expect(pool.scaleX).toBeCloseTo(baseScale * (1 + TOXIC_PULSE_AMPLITUDE), 9)
    skill.update(TOXIC_PULSE_MS / 2, 100, castAt + (3 * TOXIC_PULSE_MS) / 4)
    expect(pool.scaleX).toBeCloseTo(baseScale * (1 - TOXIC_PULSE_AMPLITUDE), 9)
    skill.update(TOXIC_PULSE_MS / 4, 100, castAt + TOXIC_PULSE_MS)
    expect(pool.scaleX).toBeCloseTo(baseScale, 9)
  })

  it("fades linearly over the last TOXIC_FADE_MS and then hides the sprite", () => {
    const config = TOXIC_POOL_LEVELS[0]
    const { skill, sprites } = makeToxic(1, { enemies: [makeTarget(100, 0)] })
    const castAt = runSkill(skill, config.cooldownMs)
    const pool = sprites().find((sprite) => sprite.visible) as SpriteView

    skill.update(config.durationMs - TOXIC_FADE_MS - 10, 100, castAt + config.durationMs)
    expect(pool.alpha).toBeCloseTo(TOXIC_ALPHA, 9)
    skill.update(10 + TOXIC_FADE_MS / 2, 100, castAt + config.durationMs)
    expect(pool.alpha).toBeCloseTo(TOXIC_ALPHA / 2, 9)
    skill.update(TOXIC_FADE_MS, 100, castAt + config.durationMs)
    expect(pool.visible).toBe(false)
  })

  it("draws the puddle radius * 2 wide before the pulse (its own aspect, one uniform scale)", () => {
    const { skill, sprites } = makeToxic(1, { enemies: [makeTarget(100, 0)] })
    runSkill(skill, TOXIC_POOL_LEVELS[0].cooldownMs)
    const pool = sprites().find((sprite) => sprite.visible) as SpriteView

    // The stub frame is 77 wide untrimmed but 70 visible: the puddle is sized from the visible width
    expect(pool.scaleX).toBeCloseTo((radius * TOXIC_WIDTH_PER_RADIUS) / 70, 9)
  })

  it("hits an ellipse: every area hit carries yScale TOXIC_Y_SCALE", () => {
    const { skill, areaHits } = makeToxic(1, { enemies: [makeTarget(100, 0)] })
    runSkill(skill, TOXIC_POOL_LEVELS[0].cooldownMs + 600)
    expect(areaHits.length).toBeGreaterThan(0)
    expect(areaHits.every((hit) => hit.yScale === TOXIC_Y_SCALE)).toBe(true)
  })

  it("damages an enemy beside the puddle but not one above it at the same distance", () => {
    const config = TOXIC_POOL_LEVELS[0]
    const nearest = makeTarget(100, 0)
    const beside = makeTarget(100 + config.radius * 0.9, 0)
    const above = makeTarget(100, -config.radius * 0.9)
    const { skill } = makeToxic(1, { enemies: [nearest, beside, above] })
    runSkill(skill, config.cooldownMs + config.tickMs + 20)
    expect(nearest.applyDamage).toHaveBeenCalled()
    expect(beside.applyDamage).toHaveBeenCalled()
    expect(above.applyDamage).not.toHaveBeenCalled()
  })

  it("uses the skills atlas", () => {
    const { scene } = makeToxic(1)
    expect(vi.mocked(scene.add.sprite).mock.calls[0].slice(2)).toEqual([
      SKILLS_ATLAS_KEY,
      TOXIC_FRAME,
    ])
  })
})

/** A poisoned enemy that is about to die. */
const poisoned = (x: number, y: number, untilMs: number): TargetStub => {
  const enemy = makeTarget(x, y, true)
  enemy.poisonedUntilMs = untilMs
  return enemy
}

describe("Venom Bloom (level 5)", () => {
  // The poison mark comes after the tick's hits: an enemy that dies on the very first tick was
  // never poisoned when its death is reported, so it queues no bloom.
  it("a lone enemy that dies on the first tick queues no bloom (poison is marked after the tick)", () => {
    const lone = makeTarget(100, 0, true)
    // It dies on the first tick for good: a later tick must not find it alive and poisoned
    lone.applyDamage.mockImplementation(() => {
      lone.alive = false
      return true
    })
    const { skill, areaHits, callbacks } = makeToxic(5, { enemies: [lone] })
    callbacks.onEnemyKilled.mockImplementation((enemy) => skill.onEnemyKilled(enemy))

    const castAt = runSkill(skill, TOXIC_POOL_LEVELS[4].cooldownMs)
    // Long enough for a bloom, had one been queued, to start and tick
    stepTo(skill, castAt, castAt + TOXIC_POOL_LEVELS[4].tickMs + VENOM_BLOOM.tickMs + 100, 10, 100)

    expect(lone.applyDamage).toHaveBeenCalled()
    expect(callbacks.onEnemyKilled).toHaveBeenCalled()
    expect(areaHits.some((hit) => hit.radius === VENOM_BLOOM.radius)).toBe(false)
  })

  it("a poisoned kill queues a bloom that appears and ticks on the next update, not in the kill call", () => {
    const { skill, areaHits, sprites } = makeToxic(5)
    const visibleBefore = sprites().filter((sprite) => sprite.visible).length
    const dying = poisoned(70, 80, 5_000)

    skill.onEnemyKilled(asEnemy(dying))
    expect(areaHits).toHaveLength(0)
    expect(sprites().filter((sprite) => sprite.visible)).toHaveLength(visibleBefore)

    skill.update(10, 100, 1_000)
    const shown = sprites().filter((sprite) => sprite.visible)
    expect(shown).toHaveLength(visibleBefore + 1)
    expect([shown[0].x, shown[0].y]).toEqual([70, 80])

    stepTo(skill, 1_000, 1_000 + VENOM_BLOOM.tickMs, 10, 100)
    expect(areaHits[0]).toMatchObject({
      centreX: 70,
      centreY: 80,
      radius: VENOM_BLOOM.radius,
      multiplier: VENOM_BLOOM.multiplier,
      knockback: 0,
    })
    // 4 ticks in its 2,000 ms
    stepTo(skill, 1_000 + VENOM_BLOOM.tickMs, 1_000 + 2_100, 10, 100)
    expect(areaHits).toHaveLength(Math.floor(VENOM_BLOOM.durationMs / VENOM_BLOOM.tickMs))
  })

  it("a kill that is not poisoned queues nothing", () => {
    const { skill, areaHits, sprites } = makeToxic(5)
    const visibleBefore = sprites().filter((sprite) => sprite.visible).length

    skill.onEnemyKilled(asEnemy(makeTarget(10, 10, true)))
    // Poison that ran out
    skill.update(10, 100, 3_000)
    skill.onEnemyKilled(asEnemy(poisoned(10, 10, 2_900)))
    stepTo(skill, 3_000, 4_000, 10, 100)

    expect(areaHits).toHaveLength(0)
    expect(sprites().filter((sprite) => sprite.visible)).toHaveLength(visibleBefore)
  })

  it("below level 5 nothing is queued", () => {
    const { skill, areaHits } = makeToxic(4)

    skill.onEnemyKilled(asEnemy(poisoned(10, 10, 5_000)))
    stepTo(skill, 0, 1_000, 10, 100)

    expect(areaHits).toHaveLength(0)
  })

  it("queues at most one bloom per BLOOM_MIN_INTERVAL_MS", () => {
    const { skill, areaHits } = makeToxic(5)
    skill.update(10, 100, 1_000)

    skill.onEnemyKilled(asEnemy(poisoned(10, 0, 5_000)))
    skill.update(10, 100, 1_000 + BLOOM_MIN_INTERVAL_MS - 10)
    skill.onEnemyKilled(asEnemy(poisoned(20, 0, 5_000)))
    skill.update(10, 100, 1_000 + BLOOM_MIN_INTERVAL_MS)
    skill.onEnemyKilled(asEnemy(poisoned(30, 0, 5_000)))
    stepTo(skill, 1_000 + BLOOM_MIN_INTERVAL_MS, 1_000 + 1_800, 10, 100)

    const bloomCentres = new Set(
      areaHits.filter((hit) => hit.radius === VENOM_BLOOM.radius).map((hit) => hit.centreX)
    )
    expect(bloomCentres).toEqual(new Set([10, 30]))
  })

  it("a full sprite pool skips the bloom", () => {
    const { skill, scene, sprites } = makeToxic(5)
    const built = sprites().length
    for (let index = 0; index < TOXIC_POOL_SIZE + 4; index++) {
      skill.update(10, 100, 1_000 + index * 300)
      skill.onEnemyKilled(asEnemy(poisoned(index * 300, 0, 999_000)))
    }
    skill.update(10, 100, 1_000 + (TOXIC_POOL_SIZE + 4) * 300)

    expect(vi.mocked(scene.add.sprite).mock.results).toHaveLength(built)
    expect(sprites().filter((sprite) => sprite.visible).length).toBeLessThanOrEqual(TOXIC_POOL_SIZE)
  })

  it("clear() drops the queue and every pool", () => {
    const { skill, areaHits, sprites } = makeToxic(5, { enemies: [makeTarget(100, 0)] })
    skill.onEnemyKilled(asEnemy(poisoned(10, 0, 99_000)))
    const castAt = runSkill(skill, TOXIC_POOL_LEVELS[4].cooldownMs)

    skill.clear()
    const hitsAtClear = areaHits.length
    stepTo(skill, castAt, castAt + 1_000, 10, 100)

    expect(areaHits).toHaveLength(hitsAtClear)
    expect(sprites().some((sprite) => sprite.visible)).toBe(false)
  })
})

describe("Toxic Pool single-target check (FR-011)", () => {
  const rowOf = (level: number): PoolRow => {
    const config = TOXIC_POOL_LEVELS[level - 1]
    return {
      kind: "pool",
      cooldownMs: config.cooldownMs,
      tickMultiplier: config.tickMultiplier,
      tickMs: config.tickMs,
      durationMs: config.durationMs,
      poolsPerCast: config.poolsPerCast,
    }
  }

  it("the table rises every level and level 5 is at least 1.3 times level 4", () => {
    const rates = [1, 2, 3, 4, 5].map((level) => singleTargetRate(rowOf(level)))

    for (let level = 1; level < 5; level++) expect(rates[level]).toBeGreaterThan(rates[level - 1])
    expect(rates[4]).toBeGreaterThanOrEqual(1.3 * rates[3])
  })

  it("the scripted lone-target case: whole ticks, rising every level, level 5 at least 1.3 times level 4", () => {
    const scriptedRates: number[] = []
    for (const level of [1, 2, 3, 4, 5]) {
      const config = TOXIC_POOL_LEVELS[level - 1]
      const lone = makeTarget(100, 0)
      const { skill, areaHits } = makeToxic(level, { enemies: [lone] })

      // One full cast, all its pools run to the end (a huge factor stops the next cast)
      const castAt = runSkill(skill, config.cooldownMs)
      stepTo(skill, castAt, castAt + config.durationMs + 100, 10, 1_000)

      // The lone target sits inside every pool: every tick of every pool lands on it
      expect(areaHits.every((hit) => hit.multiplier === config.tickMultiplier)).toBe(true)
      expect(lone.applyDamage).toHaveBeenCalledTimes(areaHits.length)
      const wholeTicks = Math.floor(config.durationMs / config.tickMs) * config.poolsPerCast
      expect(areaHits).toHaveLength(wholeTicks)
      const scripted = (areaHits.length * config.tickMultiplier * 1_000) / config.cooldownMs
      // The helper counts a fraction of a tick; the game only whole ones (never more)
      const modelled = singleTargetRate(rowOf(level))
      expect(scripted).toBeLessThanOrEqual(modelled + 1e-9)
      expect(scripted).toBeGreaterThan(modelled * 0.85)
      scriptedRates.push(scripted)
    }
    for (let index = 1; index < 5; index++) {
      expect(scriptedRates[index]).toBeGreaterThan(scriptedRates[index - 1])
    }
    expect(scriptedRates[4]).toBeGreaterThanOrEqual(1.3 * scriptedRates[3])
  })
})

// ─── The black-purple Mega puddle (revision 2) ───────────────────────────────────────────────────

describe("Venom Bloom art (revision 2: toxicMega)", () => {
  // The stub frame toxicMega/0 is 203 wide; the puddle body is TOXIC_MEGA_BODY_WIDTH_SHARE of it
  const megaFrameWidth = 203
  const megaScaleOf = (radius: number): number =>
    (radius * TOXIC_WIDTH_PER_RADIUS) / (megaFrameWidth * TOXIC_MEGA_BODY_WIDTH_SHARE)

  it("records the measured body share of the toxicMega frame (187 / 203)", () => {
    expect(TOXIC_MEGA_BODY_WIDTH_SHARE).toBeCloseTo(0.92, 9)
  })

  it("level 5 cast pools use the toxicMega frame, drawn so the puddle body is radius x 2 wide", () => {
    const config = TOXIC_POOL_LEVELS[4]
    const { skill, sprites } = makeToxic(5, { enemies: [makeTarget(100, 0)] })

    runSkill(skill, config.cooldownMs)

    const shown = sprites().filter((sprite) => sprite.visible)
    expect(shown).toHaveLength(config.poolsPerCast)
    for (const pool of shown) {
      expect(pool.frameName).toBe(TOXIC_MEGA_FRAME)
      expect(pool.scaleX).toBeCloseTo(megaScaleOf(90), 9)
      expect(pool.scaleX * megaFrameWidth * TOXIC_MEGA_BODY_WIDTH_SHARE).toBeCloseTo(180, 9)
    }
  })

  it("a level 5 cast pools radius 90 and hits an ellipse of that radius (TOXIC_Y_SCALE)", () => {
    const { skill, areaHits } = makeToxic(5, { enemies: [makeTarget(100, 0)] })

    const castAt = runSkill(skill, TOXIC_POOL_LEVELS[4].cooldownMs)
    stepTo(skill, castAt, castAt + 500, 10, 1_000)

    expect(areaHits[0]).toMatchObject({ radius: 90, yScale: TOXIC_Y_SCALE })
  })

  it("blooms use the toxicMega frame at radius 55, body 110 wide", () => {
    const { skill, areaHits, sprites } = makeToxic(5)

    skill.onEnemyKilled(asEnemy(poisoned(70, 80, 5_000)))
    skill.update(10, 100, 1_000)

    const bloom = sprites().find((sprite) => sprite.visible) as SpriteView
    expect(bloom.frameName).toBe(TOXIC_MEGA_FRAME)
    // 110 px wide before the gentle pulse (+-4%) that already started with the first update
    const bodyWidth = bloom.scaleX * megaFrameWidth * TOXIC_MEGA_BODY_WIDTH_SHARE
    expect(Math.abs(bodyWidth / 110 - 1)).toBeLessThanOrEqual(TOXIC_PULSE_AMPLITUDE + 1e-9)
    stepTo(skill, 1_000, 1_000 + VENOM_BLOOM.tickMs, 10, 100)
    expect(areaHits[0]).toMatchObject({ radius: 55, yScale: TOXIC_Y_SCALE })
  })

  it("levels 1-4 keep the purple toxic frame and their sizes", () => {
    for (const level of [1, 2, 3, 4]) {
      const config = TOXIC_POOL_LEVELS[level - 1]
      const { skill, sprites } = makeToxic(level, { enemies: [makeTarget(100, 0)] })

      runSkill(skill, config.cooldownMs)

      const pool = sprites().find((sprite) => sprite.visible) as SpriteView
      expect(pool.frameName).toBe(TOXIC_FRAME)
      expect(pool.scaleX).toBeCloseTo((config.radius * TOXIC_WIDTH_PER_RADIUS) / 70, 9)
    }
  })

  it("a sprite reused from a Mega pool for a lower pool gets the right frame and scale each start", () => {
    const { skill, sprites } = makeToxic(5, { enemies: [makeTarget(100, 0)] })
    const first = sprites()[0]
    let elapsedMs = runSkill(skill, TOXIC_POOL_LEVELS[4].cooldownMs)
    expect(first.frameName).toBe(TOXIC_MEGA_FRAME)
    // Let every pool end (a huge factor stops new casts), then ask for a lower level
    elapsedMs = stepTo(
      skill,
      elapsedMs,
      elapsedMs + TOXIC_POOL_LEVELS[4].durationMs + 100,
      10,
      1_000
    )
    expect(first.visible).toBe(false)

    skill.setLevel(4)
    // Step until the next cast starts a pool in the first free slot (the first sprite again)
    for (let frame = 0; frame < 1_000 && !first.visible; frame++) {
      elapsedMs += 10
      skill.update(10, 1, elapsedMs)
    }

    expect(first.visible).toBe(true)
    expect(first.frameName).toBe(TOXIC_FRAME)
    expect(first.scaleX).toBeCloseTo((TOXIC_POOL_LEVELS[3].radius * TOXIC_WIDTH_PER_RADIUS) / 70, 9)
  })
})

// Feature 043 T009 (FR-019, SC-007, research R7): the pools are placed only on enemies inside the
// visible view; with none in view the cast falls back to the seeded point around the hero.
describe("Toxic Pool and the visible view (feature 043)", () => {
  it("does not place a pool on an enemy 300 px to the side on a phone even though it is in range", () => {
    const offView = makeTarget(300, 0)
    const { skill, areaHits, scene } = makeToxic(1, { enemies: [offView], rolls: [0.25] })
    setStubWorldView(scene, PHONE_VIEW_AT_ORIGIN)

    const castAt = runSkill(skill, TOXIC_POOL_LEVELS[0].cooldownMs)
    stepTo(skill, castAt, castAt + 500)

    const angle = 0.25 * Math.PI * 2
    expect(areaHits[0].centreX).toBeCloseTo(Math.cos(angle) * POOL_FALLBACK_DISTANCE_PX, 9)
    expect(areaHits[0].centreY).toBeCloseTo(Math.sin(angle) * POOL_FALLBACK_DISTANCE_PX, 9)
    expect(offView.applyDamage).not.toHaveBeenCalled()
  })

  it("places the pools on the in-view enemies only, passing over a nearer one off the view", () => {
    const nearOffView = makeTarget(-250, 0)
    const inView = makeTarget(0, 300)
    const { skill, areaHits, scene } = makeToxic(3, { enemies: [nearOffView, inView] })
    setStubWorldView(scene, PHONE_VIEW_AT_ORIGIN)

    const castAt = runSkill(skill, TOXIC_POOL_LEVELS[2].cooldownMs)
    stepTo(skill, castAt, castAt + 500)

    // Pool 1 on the in-view enemy; pool 2 on the ring around it, as with fewer targets than pools
    expect([areaHits[0].centreX, areaHits[0].centreY]).toEqual([0, 300])
    const angle = fanAngle(1, 2, 360, 0)
    expect(areaHits[1].centreX).toBeCloseTo(Math.cos(angle) * POOL_STACK_OFFSET_PX, 9)
    expect(areaHits[1].centreY).toBeCloseTo(300 + Math.sin(angle) * POOL_STACK_OFFSET_PX, 9)
  })
})
