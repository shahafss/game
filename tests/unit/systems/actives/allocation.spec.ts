import { afterEach, describe, expect, it, vi } from "vitest"
import { SkillHits } from "@/game/systems/skills/skillHits"
import { createActiveSkill } from "@/game/systems/ActiveSkillSystem"
import type { ActiveSkill } from "@/game/systems/ActiveSkillSystem"
import { MAX_SKILL_LEVEL } from "@/data/skills.catalog"
import {
  BLOOM_MIN_INTERVAL_MS,
  SHURIKEN_TAG_THROW,
  STORM_STAR_SPLIT,
  TYPHOON,
  VENOM_BLOOM,
} from "@/data/activeSkills.config"
import type { ActiveSkillId } from "@/types/skills"
import type { Enemy } from "@/game/entities/Enemy"
import type { Projectile } from "@/game/entities/Projectile"
import { countSceneCreations, createSceneStub } from "../../../helpers/phaserStub"
import { makeActiveContext, makeTarget } from "../../../helpers/activeSkillHarness"
import type { TargetStub } from "../../../helpers/activeSkillHarness"

// Feature 028 T026 (FR-012, SC-007; Principle V): the six actives build their sprites once, with
// the skill. After the first cast, 100 casts of each (and 50 Venom Bloom kills, 20 Storm Star
// splits) make no creating call on the scene (add.*, make.*, tweens.add, time.delayedCall,
// time.addEvent, texture creation), with the counting scene stub of feature 027.
// The RunScene teardown (activeSkills.clear and skillChests.clear at death, victory, quit and
// shutdown) is probed in runSceneDeath.spec.ts and RunSceneCapture.spec.ts.

afterEach(() => {
  vi.restoreAllMocks()
})

const CAST_COUNT = 100
const STEP_MS = 50
/** More than the longest cooldown at level 5 (2.2 s) plus the longest art. */
const CAST_WINDOW_MS = 6_000
/** Golden Ward hits every WARD_REHIT_MS, so its "cast" is one re-hit window (over a hundred sprites per update). */
const WARD_CAST_WINDOW_MS = 250

const ACTIVE_IDS: readonly ActiveSkillId[] = [
  "twin_fang",
  "fireball",
  "shuriken",
  "toxic_pool",
  "wind_boomerang",
  "golden_ward",
]

/** Targets spread around the hero, in every skill's range, all still alive after any hit. */
const makeCrowd = (skillId: ActiveSkillId): TargetStub[] => [
  makeTarget(120, 0),
  makeTarget(-140, 60),
  makeTarget(0, 160),
  makeTarget(90, -130),
  // Golden Ward only reaches the ring around the hero
  ...(skillId === "golden_ward" ? [makeTarget(0, 60)] : []),
]

const buildSkill = (skillId: ActiveSkillId, level: number = MAX_SKILL_LEVEL) => {
  const scene = createSceneStub()
  const harness = makeActiveContext({ scene, enemies: makeCrowd(skillId) })
  const skill = createActiveSkill(skillId, harness.context) as ActiveSkill
  skill.setLevel(level)
  let elapsedMs = 0
  /** Steps the skill for `totalMs` of play. */
  const play = (totalMs: number): void => {
    for (let passed = 0; passed < totalMs; passed += STEP_MS) {
      elapsedMs += STEP_MS
      skill.update(STEP_MS, 1, elapsedMs)
    }
  }
  return { scene, skill, play, ...harness }
}

describe("the actives allocate nothing per cast (SC-007)", () => {
  it.each(ACTIVE_IDS)(
    "%s at level 5: 100 casts create no object, timer, tween or texture",
    (id) => {
      const { scene, play, shots, callbacks } = buildSkill(id)
      const windowMs = id === "golden_ward" ? WARD_CAST_WINDOW_MS : CAST_WINDOW_MS
      // The first cast, with everything it needs built
      play(windowMs)
      const creationsAfterFirstCast = countSceneCreations(scene)
      const shotsAfterFirstCast = shots.length
      const damageAfterFirstCast = callbacks.onDamageDealt.mock.calls.length
      expect(shotsAfterFirstCast + damageAfterFirstCast).toBeGreaterThan(0)

      for (let cast = 0; cast < CAST_COUNT; cast++) play(windowMs)

      // The skills really cast (a projectile skill fires, a pool or the ward deals damage)
      const casts =
        shots.length - shotsAfterFirstCast ||
        callbacks.onDamageDealt.mock.calls.length - damageAfterFirstCast
      expect(casts).toBeGreaterThanOrEqual(CAST_COUNT)
      expect(countSceneCreations(scene)).toBe(creationsAfterFirstCast)
    }
  )

  it("Golden Ward at level 1 (its 70 spark sprites built with the skill): no object after the first update", () => {
    const { scene, play, callbacks } = buildSkill("golden_ward", 1)
    play(WARD_CAST_WINDOW_MS)
    const creationsAfterFirstUpdate = countSceneCreations(scene)

    for (let cast = 0; cast < CAST_COUNT; cast++) play(WARD_CAST_WINDOW_MS * 4)

    expect(callbacks.onDamageDealt.mock.calls.length).toBeGreaterThan(0)
    expect(countSceneCreations(scene)).toBe(creationsAfterFirstUpdate)
  })

  it("Venom Bloom: 50 poisoned kills queue and run their blooms with no creating call", () => {
    const bloomTicks: number[] = []
    const realHitArea = SkillHits.prototype.hitArea
    vi.spyOn(SkillHits.prototype, "hitArea").mockImplementation(function (this: SkillHits, hit) {
      if (hit.radius === VENOM_BLOOM.radius) bloomTicks.push(hit.radius)
      realHitArea.call(this, hit)
    })
    const { scene, skill, play } = buildSkill("toxic_pool")
    play(CAST_WINDOW_MS)
    const creationsAfterFirstCast = countSceneCreations(scene)

    for (let kill = 0; kill < 50; kill++) {
      const dying = makeTarget(40 + kill, 30, true)
      dying.poisonedUntilMs = Number.POSITIVE_INFINITY
      skill.onEnemyKilled?.(dying as unknown as Enemy)
      play(BLOOM_MIN_INTERVAL_MS)
    }
    play(CAST_WINDOW_MS)

    // Blooms really started and ticked (at least one tick each for a good share of the kills)
    expect(bloomTicks.length).toBeGreaterThanOrEqual(50)
    expect(countSceneCreations(scene)).toBe(creationsAfterFirstCast)
  })

  it("Typhoon: 100 sends create no object, timer, tween or texture after the first", () => {
    // The spawn tick of a typhoon is centred on the hero, who stands at (0, 0) here
    let sends = 0
    const realHitArea = SkillHits.prototype.hitArea
    vi.spyOn(SkillHits.prototype, "hitArea").mockImplementation(function (this: SkillHits, hit) {
      if (hit.centreX === 0 && hit.centreY === 0) sends += 1
      realHitArea.call(this, hit)
    })
    const { scene, play } = buildSkill("wind_boomerang")
    play(CAST_WINDOW_MS)
    const creationsAfterFirstSend = countSceneCreations(scene)
    const sendsAfterFirst = sends

    play(100 * TYPHOON.intervalMs)

    expect(sends - sendsAfterFirst).toBeGreaterThanOrEqual(99)
    expect(countSceneCreations(scene)).toBe(creationsAfterFirstSend)
  })

  it("Storm Star: 20 splits fire from the pool of projectiles with no creating call", () => {
    const { scene, skill, play, shots } = buildSkill("shuriken")
    play(CAST_WINDOW_MS)
    const creationsAfterFirstCast = countSceneCreations(scene)
    const shotsBefore = shots.length

    for (let split = 0; split < 20; split++) {
      const target = makeTarget(100, 50)
      const thrown = {
        sprite: { x: 100, y: 50 },
        hitSprites: new Set<unknown>([target.sprite]),
        damageMultiplier: 1,
        bouncesLeft: 0,
        skillTag: SHURIKEN_TAG_THROW,
      }
      skill.resolveHit?.(thrown as unknown as Projectile, target as unknown as Enemy, false, false)
      play(STEP_MS)
    }

    expect(shots.length - shotsBefore).toBeGreaterThanOrEqual(20 * STORM_STAR_SPLIT.count)
    expect(countSceneCreations(scene)).toBe(creationsAfterFirstCast)
  })

  it("counts what it should: a stray sprite from a skill would be seen", () => {
    const { scene } = buildSkill("golden_ward")
    const before = countSceneCreations(scene)

    const addSprite = scene.add.sprite as unknown as (...args: unknown[]) => unknown
    addSprite(0, 0, "x")

    expect(countSceneCreations(scene)).toBe(before + 1)
  })
})
