import { describe, it, expect, vi, afterEach } from "vitest"
import { makeSystem, HELD_BOW_POINT } from "tests/helpers/specialSkillHarness"
import type { BlinkEnemyStub, BossHitStub, SpyFn } from "tests/helpers/specialSkillHarness"
import { skillHitDamage, stormArrowTimeMs, stormOrbitOffset } from "@/data/specialSkills.rules"
import {
  STORM_ARROW_SPEED,
  STORM_BOW_DAMAGE_MULT,
  STORM_BOW_HIT_RADIUS_PX,
  STORM_DAMAGE_MULT,
  STORM_ORBITS,
  STORM_FLY_OUT_MS,
  STORM_ORBIT_MS,
  STORM_ORBIT_MAX_PX,
  STORM_ORBIT_MIN_PX,
  STORM_PIERCE,
  STORM_RANGE_MS,
  STORM_RELEASE_MS,
  STORM_RETURN_MS,
  STORM_SPIN_RAD_PER_S,
} from "@/data/specialSkills.config"
import type { Rng } from "@/data/rng"

// Feature 027 T016 (FR-016 – FR-019, SC-005; research R9): the Storm throws the bow, which orbits
// the hero three times and fires 48 arrows outward, then comes back. It replaces the old three
// volleys of 12 arrows: the arrows now leave one by one from the orbiting bow, on the game clock.

afterEach(() => {
  vi.restoreAllMocks()
})

interface ArrowShot {
  x: number
  y: number
  dirX: number
  dirY: number
  speed: number
  damage: number
  rangeMs: number
  look: string | undefined
  piercesRemaining: number | undefined
}

const ARROW_COUNT = 48
const ORBIT_START_MS = STORM_RELEASE_MS + STORM_FLY_OUT_MS
const ORBIT_END_MS = ORBIT_START_MS + STORM_ORBIT_MS
const TOTAL_MS = ORBIT_END_MS + STORM_RETURN_MS

/** A cast on an Archer standing at (30, -5); every `fire` call is recorded as a copy. */
const castStorm = (
  random?: Rng,
  acquireResults?: Array<"free" | null>,
  enemies: BlinkEnemyStub[] = [],
  bosses: BossHitStub[] = []
) => {
  const subject = makeSystem("archer", enemies, random, 0, bosses)
  Object.assign(subject.player.container, { x: 30, y: -5 })
  Object.assign(subject.player, { atk: 40, critChance: 0.5, critRollChance: 0.5, critDmg: 2 })
  const projectile = (subject.projectilePool.acquire as () => { fire: SpyFn })()
  subject.projectilePool.acquire.mockClear()
  const shots: ArrowShot[] = []
  const optionObjects: object[] = []
  projectile.fire.mockImplementation((options: ArrowShot) => {
    optionObjects.push(options)
    shots.push({ ...options })
  })
  if (acquireResults) {
    let call = 0
    subject.projectilePool.acquire.mockImplementation(() => {
      const result = acquireResults[call++ % acquireResults.length]
      return result === null ? null : projectile
    })
  }
  subject.useSkill()
  return { ...subject, shots, optionObjects, thrown: subject.player.thrownWeapon }
}

/** Advances the skill in `stepMs` frames until `totalMs` has passed. */
const run = (system: { update: (deltaMs: number) => void }, totalMs: number, stepMs = 10): void => {
  for (let elapsed = 0; elapsed < totalMs; elapsed += stepMs) system.update(stepMs)
}

describe("Arrow Storm throw and release", () => {
  it("plays the Throwing clip at the cast and keeps the bow in the hand until the release", () => {
    const { system, player, thrown } = castStorm()

    expect(player.playSkillClip).toHaveBeenCalledWith("Throwing", null)
    system.update(STORM_RELEASE_MS - 1)

    expect(player.setWeaponHidden).not.toHaveBeenCalled()
    expect(thrown.visible).toBe(false)
    expect(system.isWeaponOut).toBe(false)
  })

  it("at 200 ms reads the hand point, then hides the held bow and shows the thrown one there", () => {
    const { system, player, thrown } = castStorm()

    system.update(STORM_RELEASE_MS)

    expect(player.writeWeaponLocalPoint).toHaveBeenCalledWith(0.5, 0.5, expect.anything())
    expect(player.setWeaponHidden).toHaveBeenCalledWith(true)
    // The point is read before the held bow hides (a hidden weapon has none).
    expect(player.writeWeaponLocalPoint.mock.invocationCallOrder[0]).toBeLessThan(
      player.setWeaponHidden.mock.invocationCallOrder[0]
    )
    expect(thrown.visible).toBe(true)
    expect(thrown.x).toBe(HELD_BOW_POINT.x)
    expect(thrown.y).toBe(HELD_BOW_POINT.y)
    expect(system.isWeaponOut).toBe(true)
  })

  it("releases the bow from the hero's centre when no weapon is equipped", () => {
    const { system, player, thrown } = castStorm()
    player.writeWeaponLocalPoint.mockReturnValue(false)

    system.update(STORM_RELEASE_MS)

    expect(thrown.x).toBe(0)
    expect(thrown.y).toBe(0)
    expect(system.isWeaponOut).toBe(true)
  })

  it("flies the bow to the orbit start (50 px) in 150 ms, on the facing's side", () => {
    const { system, thrown } = castStorm()
    system.update(STORM_RELEASE_MS)

    system.update(STORM_FLY_OUT_MS / 2)
    expect(thrown.x).toBeCloseTo((HELD_BOW_POINT.x + STORM_ORBIT_MIN_PX) / 2, 6)
    expect(thrown.y).toBeCloseTo(HELD_BOW_POINT.y / 2, 6)

    system.update(STORM_FLY_OUT_MS / 2)
    expect(thrown.x).toBeCloseTo(STORM_ORBIT_MIN_PX, 6)
    expect(thrown.y).toBeCloseTo(0, 6)
  })

  it("starts the orbit on the left when the hero faces left", () => {
    const { system, player, thrown } = castStorm()
    player.getFacing.mockReturnValue(-1)
    system.update(ORBIT_START_MS)

    expect(thrown.x).toBeCloseTo(-STORM_ORBIT_MIN_PX, 6)
    expect(thrown.y).toBeCloseTo(0, 6)
  })
})

describe("Arrow Storm orbit", () => {
  it("places the bow at stormOrbitOffset for the orbit time", () => {
    const { system, thrown } = castStorm()
    system.update(ORBIT_START_MS)
    const expected = { x: 0, y: 0 }
    let orbitMs = 0

    for (const targetMs of [400, 1200, 1900, 2399]) {
      system.update(targetMs - orbitMs)
      orbitMs = targetMs
      stormOrbitOffset(orbitMs, 0, expected)
      expect(thrown.x).toBeCloseTo(expected.x, 6)
      expect(thrown.y).toBeCloseTo(expected.y, 6)
    }
  })

  // Play-test 2026-11-05 (FR-018): the orbit no longer swells; it is a fixed 50 px.
  it("keeps the bow exactly 50 px from the hero over the whole orbit", () => {
    expect(STORM_ORBIT_MIN_PX).toBe(50)
    expect(STORM_ORBIT_MAX_PX).toBe(50)
    const { system, thrown } = castStorm()
    system.update(ORBIT_START_MS)
    for (let elapsed = 0; elapsed < STORM_ORBIT_MS - 40; elapsed += 40) {
      system.update(elapsed === 0 ? 1 : 40)
      expect(Math.hypot(thrown.x, thrown.y)).toBeCloseTo(50, 6)
    }
  })

  it("spins the bow at 4 pi rad/s", () => {
    const { system, thrown } = castStorm()
    system.update(ORBIT_START_MS + 500)
    const before = thrown.rotation

    system.update(100)

    expect(thrown.rotation - before).toBeCloseTo(STORM_SPIN_RAD_PER_S * 0.1, 6)
  })

  it("fires each arrow from the hero's current position, so the orbit follows a moving hero", () => {
    const { system, player, shots } = castStorm()
    system.update(ORBIT_START_MS + 1000)
    shots.length = 0
    Object.assign(player.container, { x: 500, y: 300 })

    system.update(100)

    expect(shots).toHaveLength(2)
    const offset = { x: 0, y: 0 }
    stormOrbitOffset(stormArrowTimeMs(21), 0, offset)
    expect(shots[0].x).toBeCloseTo(500 + offset.x, 6)
    expect(shots[0].y).toBeCloseTo(300 + offset.y, 6)
  })
})

describe("Arrow Storm arrows", () => {
  it("fires exactly 48 arrows over the orbit, at 50 ms steps", () => {
    const { system, shots } = castStorm()
    system.update(ORBIT_START_MS)
    expect(shots).toHaveLength(0) // the bow is at the orbit start; the orbit has not run yet

    system.update(1)
    expect(shots).toHaveLength(1) // arrow 0 fires on the first orbit update
    system.update(48)
    expect(shots).toHaveLength(1)
    system.update(1)
    expect(shots).toHaveLength(2)

    run(system, STORM_ORBIT_MS + STORM_RETURN_MS + 500)
    expect(shots).toHaveLength(ARROW_COUNT)
  })

  it("fires the same 48 arrows when the whole cast arrives in one long frame", () => {
    const stepped = castStorm()
    run(stepped.system, TOTAL_MS + 100, 5)
    const oneFrame = castStorm()
    oneFrame.system.update(TOTAL_MS + 100)

    expect(oneFrame.shots).toHaveLength(ARROW_COUNT)
    expect(oneFrame.shots.map((shot) => [shot.x, shot.y, shot.dirX, shot.dirY])).toEqual(
      stepped.shots.map((shot) => [shot.x, shot.y, shot.dirX, shot.dirY])
    )
  })

  it("starts arrow k at hero + offset(t_k) and sends it along the offset's unit vector (SC-005)", () => {
    const { system, shots } = castStorm()
    run(system, TOTAL_MS)

    expect(shots).toHaveLength(ARROW_COUNT)
    const offset = { x: 0, y: 0 }
    shots.forEach((shot, index) => {
      stormOrbitOffset(stormArrowTimeMs(index), 0, offset)
      const length = Math.hypot(offset.x, offset.y)
      expect(Math.abs(shot.x - (30 + offset.x))).toBeLessThan(1e-6)
      expect(Math.abs(shot.y - (-5 + offset.y))).toBeLessThan(1e-6)
      expect(Math.abs(shot.dirX - offset.x / length)).toBeLessThan(1e-6)
      expect(Math.abs(shot.dirY - offset.y / length)).toBeLessThan(1e-6)
    })
  })

  it("gives every arrow speed 400, range 1,600, pierce 2 and the arrow look, untinted", () => {
    const { system, shots, optionObjects } = castStorm()
    run(system, TOTAL_MS)

    for (const shot of shots) {
      expect(shot.speed).toBe(STORM_ARROW_SPEED)
      expect(shot.rangeMs).toBe(STORM_RANGE_MS)
      expect(shot.piercesRemaining).toBe(STORM_PIERCE)
      expect(shot.look).toBe("arrow")
    }
    expect(STORM_ARROW_SPEED).toBe(400)
    for (const options of optionObjects) expect("tint" in options).toBe(false)
  })

  // feature 027 T006 (US3 AS3): 4x atk damage. Feature 036 (FR-025, research R11): the arrows no
  // longer roll at fire (was one crit roll per arrow on the skills stream, stored in the arrow);
  // each arrow hit rolls on the combat stream in the scene, so the fire carries the damage before
  // the crit, unrounded, and no `crit`.
  it("fires every arrow with 4x atk damage before the crit, unrounded, and makes no draw", () => {
    let rollCount = 0
    const random: Rng = () => {
      rollCount++
      return 0.1
    }
    const { system, shots, optionObjects, player } = castStorm(random)
    Object.assign(player, { atk: 40.3 })
    run(system, TOTAL_MS)

    expect(STORM_DAMAGE_MULT).toBe(4)
    expect(shots).toHaveLength(ARROW_COUNT)
    expect(rollCount).toBe(0)
    for (const shot of shots) expect(shot.damage).toBe(40.3 * STORM_DAMAGE_MULT)
    for (const options of optionObjects) expect("crit" in options).toBe(false)
  })

  it("skips only the arrow that has no free projectile", () => {
    const acquireResults: Array<"free" | null> = Array.from({ length: ARROW_COUNT }, (_, index) =>
      index === 2 ? null : "free"
    )
    const { system, shots, projectilePool } = castStorm(undefined, acquireResults)
    run(system, TOTAL_MS)

    expect(projectilePool.acquire).toHaveBeenCalledTimes(ARROW_COUNT)
    expect(shots).toHaveLength(ARROW_COUNT - 1)
    const offset = { x: 0, y: 0 }
    stormOrbitOffset(stormArrowTimeMs(3), 0, offset)
    expect(shots[2].x).toBeCloseTo(30 + offset.x, 6) // arrow 3 follows arrow 1
  })

  // Principle V: one member options object, refilled per arrow.
  it("passes the same options object to every fire call", () => {
    const { system, optionObjects } = castStorm()
    run(system, TOTAL_MS)

    expect(optionObjects).toHaveLength(ARROW_COUNT)
    for (const options of optionObjects) expect(options).toBe(optionObjects[0])
  })

  it("fires no arrow before the orbit and none after it", () => {
    const { system, shots } = castStorm()
    system.update(ORBIT_START_MS - 1)
    expect(shots).toHaveLength(0)

    run(system, TOTAL_MS + 2000)
    expect(shots).toHaveLength(ARROW_COUNT)
  })
})

describe("Arrow Storm return", () => {
  it("flies the bow back to the hand in 200 ms, then shows the held bow again", () => {
    const { system, player, thrown } = castStorm()
    system.update(ORBIT_END_MS + STORM_RETURN_MS - 1)

    expect(system.isWeaponOut).toBe(true)
    expect(thrown.visible).toBe(true)
    expect(player.setWeaponHidden).not.toHaveBeenCalledWith(false)

    system.update(1)

    expect(thrown.visible).toBe(false)
    expect(player.setWeaponHidden).toHaveBeenLastCalledWith(false)
    expect(system.isWeaponOut).toBe(false)
  })

  it("moves the bow from its last orbit offset towards the hand point", () => {
    const { system, thrown } = castStorm()
    system.update(ORBIT_END_MS)
    const start = { x: 0, y: 0 }
    stormOrbitOffset(STORM_ORBIT_MS, 0, start)
    expect(thrown.x).toBeCloseTo(start.x, 6)

    system.update(STORM_RETURN_MS / 2)

    expect(thrown.x).toBeCloseTo((start.x + HELD_BOW_POINT.x) / 2, 6)
    expect(thrown.y).toBeCloseTo((start.y + HELD_BOW_POINT.y) / 2, 6)
  })
})

describe("Arrow Storm allocation (FR-027)", () => {
  it("makes no timer, tween or game object during a cast", () => {
    const { system, scene } = castStorm()
    const addCalls = (): number =>
      Object.values(scene.add as Record<string, unknown>).reduce<number>(
        (total, member) => total + ((member as SpyFn).mock?.calls.length ?? 0),
        0
      )
    const addBefore = addCalls()

    run(system, TOTAL_MS)

    expect(scene.time.delayedCall).not.toHaveBeenCalled()
    expect(scene.tweens.add).not.toHaveBeenCalled()
    expect(addCalls()).toBe(addBefore)
  })
})

// Feature 027 T017 (FR-026; US3 AS7): clear() in every phase leaves the held bow in the hand, no
// thrown bow and no arrow afterwards.
describe("Arrow Storm teardown", () => {
  const phases: Array<[string, number]> = [
    ["throw", 100],
    ["fly-out", STORM_RELEASE_MS + 100],
    ["orbit", ORBIT_START_MS + 1000],
    ["return", ORBIT_END_MS + 100],
  ]

  it.each(phases)(
    "clear() during the %s ends the clip, shows the held bow and fires nothing more",
    (_name, atMs) => {
      const { system, player, thrown, shots, projectilePool } = castStorm()
      system.update(atMs)
      const firedBefore = shots.length
      const acquiresBefore = projectilePool.acquire.mock.calls.length

      system.clear()

      expect(thrown.visible).toBe(false)
      expect(player.setWeaponHidden).toHaveBeenLastCalledWith(false)
      expect(player.endSkillClip).toHaveBeenCalledTimes(1)
      expect(system.isWeaponOut).toBe(false)

      player.setWeaponHidden.mockClear()
      run(system, 5000)
      expect(shots).toHaveLength(firedBefore)
      expect(projectilePool.acquire.mock.calls.length).toBe(acquiresBefore)
      expect(thrown.visible).toBe(false)
      expect(player.setWeaponHidden).not.toHaveBeenCalled() // the throw never releases after a clear
      expect(system.isWeaponOut).toBe(false)
    }
  )

  it("is safe to call twice and when idle", () => {
    const { system, player, thrown } = castStorm()
    system.update(ORBIT_START_MS + 500)

    system.clear()
    system.clear()

    expect(thrown.visible).toBe(false)
    expect(system.isWeaponOut).toBe(false)
    expect(player.endSkillClip).toHaveBeenCalledTimes(1)
  })

  it("destroy() clears the cast", () => {
    const { system, thrown, shots } = castStorm()
    system.update(ORBIT_START_MS + 500)
    const firedBefore = shots.length

    system.destroy()
    system.update(3000)

    expect(thrown.visible).toBe(false)
    expect(shots).toHaveLength(firedBefore)
  })
})

// Play-test 2026-11-05 (FR-021a, SC-005): the spinning bow hits what it touches during the orbit.
describe("Arrow Storm bow contact damage", () => {
  const NO_CRIT: Rng = () => 0.9
  const HERO = { x: 30, y: -5 }
  const BOW_DAMAGE = skillHitDamage(40, STORM_BOW_DAMAGE_MULT, false, 2)

  const makeEnemy = (x: number, y: number): BlinkEnemyStub => {
    const enemy: BlinkEnemyStub = {
      alive: true,
      spawnCount: 1,
      hp: 1000,
      takeDamage: vi.fn(() => false),
      sprite: { x, y, body: { velocity: { x: 0, y: 0 }, setVelocity: vi.fn() } },
      applyDamage: vi.fn(() => false),
    }
    return enemy
  }
  const makeBoss = (x: number, y: number): BossHitStub => ({
    alive: true,
    sprite: { x, y, body: { velocity: { x: 0, y: 0 }, setVelocity: vi.fn() } },
    applyDamage: vi.fn(() => false),
  })
  /** A spot on the orbit's start side, where the bow is at the orbit start. */
  const beside = { x: HERO.x + STORM_ORBIT_MIN_PX, y: HERO.y }

  it("hits the bow's multiplier (8) times atk, with the radius 35", () => {
    expect(STORM_BOW_DAMAGE_MULT).toBe(8)
    expect(STORM_BOW_HIT_RADIUS_PX).toBe(35)
    expect(BOW_DAMAGE).toBe(320)
  })

  it("hits an enemy and a boss within the radius once, with damage, number and no knockback", () => {
    const enemy = makeEnemy(beside.x + 20, beside.y)
    const boss = makeBoss(beside.x, beside.y + 25)
    const { system, onDamageDealt } = castStorm(NO_CRIT, undefined, [enemy], [boss])
    system.update(ORBIT_START_MS)
    expect(enemy.applyDamage).not.toHaveBeenCalled()

    system.update(10)

    expect(enemy.applyDamage).toHaveBeenCalledWith(BOW_DAMAGE)
    expect(boss.applyDamage).toHaveBeenCalledWith(BOW_DAMAGE)
    expect(onDamageDealt).toHaveBeenCalledWith(enemy.sprite.x, enemy.sprite.y, BOW_DAMAGE, false)
    expect(onDamageDealt).toHaveBeenCalledWith(boss.sprite.x, boss.sprite.y, BOW_DAMAGE, false)
    expect(enemy.sprite.body.setVelocity).not.toHaveBeenCalled()
    expect(boss.sprite.body.setVelocity).not.toHaveBeenCalled()
  })

  it("rolls one crit per hit and uses the crit damage on a crit", () => {
    const enemy = makeEnemy(beside.x, beside.y)
    const rolls: number[] = []
    const random: Rng = () => {
      rolls.push(0.1)
      return 0.1
    }
    const { system } = castStorm(random, undefined, [enemy])
    const arrowRolls = () => rolls.length
    system.update(ORBIT_START_MS)
    const before = arrowRolls()

    system.update(1)

    // Only the bow hit rolls here. Feature 036: arrow 0, fired in this step, no longer rolls at
    // fire (was a second roll); the arrows roll in the scene when they hit (research R11).
    expect(arrowRolls() - before).toBe(1)
    expect(enemy.applyDamage).toHaveBeenCalledWith(skillHitDamage(40, 8, true, 2))
  })

  it("hands a kill to the scene like the basic attacks do", () => {
    const enemy = makeEnemy(beside.x, beside.y)
    enemy.applyDamage.mockImplementation(() => {
      enemy.alive = false
      return true
    })
    const boss = makeBoss(beside.x, beside.y)
    boss.applyDamage.mockImplementation(() => {
      boss.alive = false
      return true
    })
    const { system, onEnemyKilled, onBossKilled } = castStorm(NO_CRIT, undefined, [enemy], [boss])

    run(system, TOTAL_MS)

    expect(onEnemyKilled).toHaveBeenCalledTimes(1)
    expect(onEnemyKilled).toHaveBeenCalledWith(enemy)
    expect(onBossKilled).toHaveBeenCalledTimes(1)
    expect(onBossKilled).toHaveBeenCalledWith(boss)
  })

  it("hits a target that stands still next to the hero once per orbit, 3 times per cast", () => {
    const enemy = makeEnemy(beside.x, beside.y)
    const boss = makeBoss(beside.x, beside.y)
    const { system } = castStorm(NO_CRIT, undefined, [enemy], [boss])

    run(system, TOTAL_MS + 1000)

    expect(STORM_ORBITS).toBe(3)
    expect(enemy.applyDamage).toHaveBeenCalledTimes(STORM_ORBITS)
    expect(boss.applyDamage).toHaveBeenCalledTimes(STORM_ORBITS)
  })

  it("hits nothing during the throw, the fly-out and the return", () => {
    // The fly-out ends on this spot; the return starts on the same spot a full turn later.
    const enemy = makeEnemy(beside.x, beside.y)
    // On the return path, at the hand: 36.6 px from the 50 px orbit, so the orbit never reaches it.
    const onReturnPath = makeEnemy(HERO.x + HELD_BOW_POINT.x, HERO.y + HELD_BOW_POINT.y)
    const { system } = castStorm(NO_CRIT, undefined, [enemy, onReturnPath])

    system.update(ORBIT_START_MS)
    expect(enemy.applyDamage).not.toHaveBeenCalled()

    system.update(STORM_ORBIT_MS)
    const hitsInOrbit = enemy.applyDamage.mock.calls.length
    run(system, STORM_RETURN_MS + 1000)

    expect(enemy.applyDamage).toHaveBeenCalledTimes(hitsInOrbit)
    expect(onReturnPath.applyDamage).not.toHaveBeenCalled()
  })

  it("starts no return when a final-boss kill clears the skill in the bow hit of the last orbit step", () => {
    const boss = makeBoss(beside.x, beside.y) // where the bow is at the orbit end
    boss.applyDamage.mockImplementation(() => {
      boss.alive = false
      return true
    })
    const { system, onBossKilled, player, thrown } = castStorm(NO_CRIT, undefined, [], [boss])
    onBossKilled.mockImplementation(() => system.clear())
    // 100 ms before the end the bow is 38 px from the boss: out of reach, so the kill comes last.
    system.update(ORBIT_START_MS + STORM_ORBIT_MS - 100)
    expect(boss.applyDamage).not.toHaveBeenCalled()

    system.update(100)

    expect(onBossKilled).toHaveBeenCalledTimes(1)
    const hiddenCalls = player.setWeaponHidden.mock.calls.length
    run(system, STORM_RETURN_MS + 1000)
    expect(player.setWeaponHidden).toHaveBeenCalledTimes(hiddenCalls)
    expect(thrown.visible).toBe(false)
    expect(system.isWeaponOut).toBe(false)
  })

  it("does not hit a target outside the radius", () => {
    const enemy = makeEnemy(HERO.x, HERO.y) // 50 px from the bow all the time
    const far = makeEnemy(HERO.x, HERO.y + 200)
    const boss = makeBoss(HERO.x - 300, HERO.y)
    const { system } = castStorm(NO_CRIT, undefined, [enemy, far], [boss])

    run(system, TOTAL_MS)

    expect(enemy.applyDamage).not.toHaveBeenCalled()
    expect(far.applyDamage).not.toHaveBeenCalled()
    expect(boss.applyDamage).not.toHaveBeenCalled()
  })

  it("follows the hero: an enemy next to the moved hero is hit", () => {
    const enemy = makeEnemy(600 + STORM_ORBIT_MIN_PX, 300)
    const { system, player } = castStorm(NO_CRIT, undefined, [enemy])
    system.update(ORBIT_START_MS)
    Object.assign(player.container, { x: 600, y: 300 })

    system.update(10)

    expect(enemy.applyDamage).toHaveBeenCalledTimes(1)
  })

  it("does nothing after clear() mid-orbit, and a new cast starts with empty hit sets", () => {
    const enemy = makeEnemy(beside.x, beside.y)
    const subject = castStorm(NO_CRIT, undefined, [enemy])
    subject.system.update(ORBIT_START_MS + 10)
    expect(enemy.applyDamage).toHaveBeenCalledTimes(1)

    subject.system.clear()
    run(subject.system, TOTAL_MS)
    expect(enemy.applyDamage).toHaveBeenCalledTimes(1)

    // A second cast (the cooldown is over by now) hits the same enemy again at once.
    run(subject.system, 60_000)
    subject.useSkill()
    subject.system.update(ORBIT_START_MS + 10)
    expect(enemy.applyDamage).toHaveBeenCalledTimes(2)
  })
})
