import { describe, it, expect, vi } from "vitest"
import { SkillHits } from "@/game/systems/skills/skillHits"
import type { AreaHit } from "@/game/systems/skills/skillHits"
import { skillHitDamage } from "@/data/specialSkills.rules"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { Rng } from "@/data/rng"

// Feature 027 T005 (research R8, contracts/special-skills.md "Area hit"): the shared area hit of
// the Cleave and the Blink.

type SpyFn = ReturnType<typeof vi.fn>

interface TargetStub {
  alive: boolean
  sprite: { x: number; y: number; body: { velocity: { x: number; y: number }; setVelocity: SpyFn } }
  applyDamage: SpyFn
}

const makeTarget = (x: number, y: number, killedByHit = false, alive = true): TargetStub => ({
  alive,
  sprite: { x, y, body: { velocity: { x: 0, y: 0 }, setVelocity: vi.fn() } },
  applyDamage: vi.fn(() => killedByHit),
})

const makeHit = (overrides: Partial<AreaHit> = {}): AreaHit => ({
  centreX: 0,
  centreY: 0,
  radius: 100,
  multiplier: 12,
  knockback: 0,
  ...overrides,
})

const ATK = 40
const CRIT_CHANCE = 0.5
const CRIT_DMG = 2

const build = (
  enemies: TargetStub[],
  bosses: TargetStub[],
  rolls: number[] = [0.99],
  playerStats: { critChance: number; critRollChance: number } = {
    critChance: CRIT_CHANCE,
    critRollChance: CRIT_CHANCE,
  }
) => {
  const queue = [...rolls]
  const random: Rng = () => queue.shift() ?? 0.99
  const callbacks = {
    onEnemyKilled: vi.fn(),
    onBossKilled: vi.fn(),
    onDamageDealt: vi.fn(),
  }
  const player = { atk: ATK, ...playerStats, critDmg: CRIT_DMG }
  const hits = new SkillHits(
    player as unknown as Player,
    { all: enemies } as unknown as EnemyPool,
    { allBosses: bosses } as unknown as ConstructorParameters<typeof SkillHits>[2],
    callbacks,
    random
  )
  return { hits, callbacks }
}

describe("SkillHits.hitArea targets", () => {
  it("hits enemies and bosses inside the radius, the edge included", () => {
    const inside = makeTarget(60, 0)
    const edge = makeTarget(0, 100)
    const boss = makeTarget(-30, 40)
    const { hits } = build([inside, edge], [boss])

    hits.hitArea(makeHit())

    expect(inside.applyDamage).toHaveBeenCalledTimes(1)
    expect(edge.applyDamage).toHaveBeenCalledTimes(1)
    expect(boss.applyDamage).toHaveBeenCalledTimes(1)
  })

  it("skips dead targets and targets outside the radius", () => {
    const outside = makeTarget(101, 0)
    const dead = makeTarget(10, 0, false, false)
    const deadBoss = makeTarget(10, 10, false, false)
    const farBoss = makeTarget(300, 0)
    const { hits, callbacks } = build([outside, dead], [deadBoss, farBoss])

    hits.hitArea(makeHit())

    for (const target of [outside, dead, deadBoss, farBoss]) {
      expect(target.applyDamage).not.toHaveBeenCalled()
    }
    expect(callbacks.onDamageDealt).not.toHaveBeenCalled()
  })

  it("measures from the given centre, not from the hero", () => {
    const nearCentre = makeTarget(500, 500)
    const { hits } = build([nearCentre], [])

    hits.hitArea(makeHit({ centreX: 480, centreY: 520 }))

    expect(nearCentre.applyDamage).toHaveBeenCalledTimes(1)
  })
})

describe("SkillHits.hitArea yScale (flat ellipse)", () => {
  it("with yScale 0.42 hits beside the centre but not above it, enemies and bosses alike", () => {
    const beside = makeTarget(90, 0)
    const above = makeTarget(0, -90)
    const bossBeside = makeTarget(-90, 10)
    const bossAbove = makeTarget(10, 90)
    const { hits } = build([beside, above], [bossBeside, bossAbove])

    hits.hitArea(makeHit({ yScale: 0.42 }))

    expect(beside.applyDamage).toHaveBeenCalledTimes(1)
    expect(above.applyDamage).not.toHaveBeenCalled()
    expect(bossBeside.applyDamage).toHaveBeenCalledTimes(1)
    expect(bossAbove.applyDamage).not.toHaveBeenCalled()
  })

  it("without yScale (or with 1) the area stays a circle, as for Cleave and Fireball", () => {
    const rolls = [0.99, 0.99, 0.99, 0.99, 0.99, 0.99]
    for (const overrides of [{}, { yScale: 1 }]) {
      const above = makeTarget(0, -90)
      const diagonal = makeTarget(70, 70)
      const outside = makeTarget(0, 101)
      const boss = makeTarget(0, 99)
      const { hits } = build([above, diagonal, outside], [boss], rolls)

      hits.hitArea(makeHit(overrides))

      expect(above.applyDamage).toHaveBeenCalledTimes(1)
      expect(diagonal.applyDamage).toHaveBeenCalledTimes(1)
      expect(outside.applyDamage).not.toHaveBeenCalled()
      expect(boss.applyDamage).toHaveBeenCalledTimes(1)
    }
  })
})

describe("SkillHits.hitArea damage and crits", () => {
  it("deals skillHitDamage(atk, multiplier, crit, critDmg)", () => {
    const plain = makeTarget(10, 0)
    const { hits } = build([plain], [], [0.99])
    hits.hitArea(makeHit({ multiplier: 10 }))
    expect(plain.applyDamage).toHaveBeenCalledWith(skillHitDamage(ATK, 10, false, CRIT_DMG))

    const critted = makeTarget(10, 0)
    const second = build([critted], [], [0.1])
    second.hits.hitArea(makeHit({ multiplier: 10 }))
    expect(critted.applyDamage).toHaveBeenCalledWith(skillHitDamage(ATK, 10, true, CRIT_DMG))
  })

  it("rolls the crit once per target, so two targets of one call can differ", () => {
    const first = makeTarget(10, 0)
    const second = makeTarget(20, 0)
    const boss = makeTarget(30, 0)
    // random() < 0.5 crits: first yes, second no, boss yes.
    const { hits, callbacks } = build([first, second], [boss], [0.1, 0.9, 0.2])

    hits.hitArea(makeHit())

    const plain = skillHitDamage(ATK, 12, false, CRIT_DMG)
    const crit = skillHitDamage(ATK, 12, true, CRIT_DMG)
    expect(first.applyDamage).toHaveBeenCalledWith(crit)
    expect(second.applyDamage).toHaveBeenCalledWith(plain)
    expect(boss.applyDamage).toHaveBeenCalledWith(crit)
    expect(callbacks.onDamageDealt.mock.calls.map((call) => call[3])).toEqual([true, false, true])
  })
})

// Feature 036 T010 (FR-011): the roll uses critRollChance, the capped chance, not critChance.
describe("SkillHits.hitArea crit roll chance (feature 036)", () => {
  const apart = { critChance: 0.9, critRollChance: 0.3 }

  it("crits by critRollChance, once per target, for three enemies and a boss", () => {
    const enemies = [makeTarget(10, 0), makeTarget(20, 0), makeTarget(30, 0)]
    const boss = makeTarget(40, 0)
    // 0.4 would crit at critChance 0.9 but not at the roll chance 0.3
    const { hits, callbacks } = build(enemies, [boss], [0.2, 0.4, 0.29, 0.31], apart)

    hits.hitArea(makeHit())

    const plain = skillHitDamage(ATK, 12, false, CRIT_DMG)
    const crit = skillHitDamage(ATK, 12, true, CRIT_DMG)
    expect(enemies[0].applyDamage).toHaveBeenCalledWith(crit)
    expect(enemies[1].applyDamage).toHaveBeenCalledWith(plain)
    expect(enemies[2].applyDamage).toHaveBeenCalledWith(crit)
    expect(boss.applyDamage).toHaveBeenCalledWith(plain)
    expect(callbacks.onDamageDealt.mock.calls.map((call) => call[3])).toEqual([
      true,
      false,
      true,
      false,
    ])
  })

  it("keeps the crit damage as the player's critDmg", () => {
    const target = makeTarget(10, 0)
    const { hits } = build([target], [], [0.1], apart)

    hits.hitArea(makeHit({ multiplier: 10 }))

    expect(target.applyDamage).toHaveBeenCalledWith(skillHitDamage(ATK, 10, true, CRIT_DMG))
  })
})

describe("SkillHits.hitArea damage numbers", () => {
  it("calls onDamageDealt once per hit target, at its sprite centre, with the full damage", () => {
    const enemy = makeTarget(12, 34, true)
    const boss = makeTarget(-20, 5)
    const { hits, callbacks } = build([enemy], [boss])

    hits.hitArea(makeHit())

    const damage = skillHitDamage(ATK, 12, false, CRIT_DMG)
    expect(callbacks.onDamageDealt).toHaveBeenCalledTimes(2)
    // The overkill enemy still shows the whole number.
    expect(callbacks.onDamageDealt).toHaveBeenNthCalledWith(1, 12, 34, damage, false)
    expect(callbacks.onDamageDealt).toHaveBeenNthCalledWith(2, -20, 5, damage, false)
  })
})

describe("SkillHits.hitArea knockback", () => {
  it("pushes enemies away from the centre when knockback > 0, and never bosses", () => {
    const enemy = makeTarget(50, 0)
    const boss = makeTarget(0, 50)
    const { hits } = build([enemy], [boss])

    hits.hitArea(makeHit({ knockback: 500 }))

    expect(enemy.sprite.body.setVelocity).toHaveBeenCalledWith(500, 0)
    expect(boss.sprite.body.setVelocity).not.toHaveBeenCalled()
  })

  it("does not push when knockback is 0", () => {
    const enemy = makeTarget(50, 0)
    const { hits } = build([enemy], [])

    hits.hitArea(makeHit({ knockback: 0 }))

    expect(enemy.sprite.body.setVelocity).not.toHaveBeenCalled()
  })

  it("pushes an enemy on the centre without a NaN velocity", () => {
    const enemy = makeTarget(0, 0)
    const { hits } = build([enemy], [])

    hits.hitArea(makeHit({ knockback: 500 }))

    const [vx, vy] = enemy.sprite.body.setVelocity.mock.calls[0] as [number, number]
    expect(Number.isFinite(vx)).toBe(true)
    expect(Number.isFinite(vy)).toBe(true)
  })
})

describe("SkillHits.hitArea kills", () => {
  it("hands kills to onEnemyKilled and onBossKilled after both loops", () => {
    const enemy = makeTarget(10, 0, true)
    const boss = makeTarget(20, 0, true)
    const seenAtKill: boolean[] = []
    const { hits, callbacks } = build([enemy], [boss])
    callbacks.onEnemyKilled.mockImplementation(() => {
      seenAtKill.push(boss.applyDamage.mock.calls.length === 1)
    })

    hits.hitArea(makeHit())

    expect(callbacks.onEnemyKilled).toHaveBeenCalledWith(enemy)
    expect(callbacks.onBossKilled).toHaveBeenCalledWith(boss)
    // The boss was already hit when the enemy's kill was handled.
    expect(seenAtKill).toEqual([true])
  })

  it("does not report a survivor as killed", () => {
    const { hits, callbacks } = build([makeTarget(10, 0, false)], [makeTarget(10, 10, false)])
    hits.hitArea(makeHit())
    expect(callbacks.onEnemyKilled).not.toHaveBeenCalled()
    expect(callbacks.onBossKilled).not.toHaveBeenCalled()
  })
})

describe("SkillHits.hitArea allocation", () => {
  it("reuses the same scratch arrays on every call and leaves them empty", () => {
    type Scratch = { killedEnemies: unknown[]; killedBosses: unknown[] }
    const { hits } = build([makeTarget(10, 0, true)], [makeTarget(20, 0, true)])
    const scratch = hits as unknown as Scratch
    const enemyArray = scratch.killedEnemies
    const bossArray = scratch.killedBosses

    hits.hitArea(makeHit())
    hits.hitArea(makeHit())

    expect(scratch.killedEnemies).toBe(enemyArray)
    expect(scratch.killedBosses).toBe(bossArray)
    expect(enemyArray).toHaveLength(0)
    expect(bossArray).toHaveLength(0)
  })
})

// Play-test 2026-11-05 (FR-021a): the thrown bow hits each target at most once per orbit. Its
// AreaHit carries two member sets that the hit skips and fills.
describe("SkillHits.hitArea once-per-set seam", () => {
  it("skips a target already in the set, and adds each target it hits", () => {
    const enemy = makeTarget(10, 0)
    const boss = makeTarget(-10, 0)
    const { hits, callbacks } = build([enemy], [boss])
    const hit = makeHit({
      hitEnemies: new Set<unknown>() as AreaHit["hitEnemies"],
      hitBosses: new Set<unknown>() as AreaHit["hitBosses"],
    })

    hits.hitArea(hit)
    hits.hitArea(hit)

    expect(enemy.applyDamage).toHaveBeenCalledTimes(1)
    expect(boss.applyDamage).toHaveBeenCalledTimes(1)
    expect(callbacks.onDamageDealt).toHaveBeenCalledTimes(2)
    expect(hit.hitEnemies?.has(enemy as never)).toBe(true)
    expect(hit.hitBosses?.has(boss as never)).toBe(true)

    hit.hitEnemies?.clear()
    hit.hitBosses?.clear()
    hits.hitArea(hit)
    expect(enemy.applyDamage).toHaveBeenCalledTimes(2)
    expect(boss.applyDamage).toHaveBeenCalledTimes(2)
  })

  it("does not add a target outside the radius", () => {
    const far = makeTarget(500, 0)
    const { hits } = build([far], [])
    const hit = makeHit({ hitEnemies: new Set() as AreaHit["hitEnemies"] })

    hits.hitArea(hit)

    expect(hit.hitEnemies?.size).toBe(0)
  })

  it("hits every target every time when no set is given (Cleave and Blink)", () => {
    const enemy = makeTarget(10, 0)
    const { hits } = build([enemy], [])

    hits.hitArea(makeHit())
    hits.hitArea(makeHit())

    expect(enemy.applyDamage).toHaveBeenCalledTimes(2)
  })
})
