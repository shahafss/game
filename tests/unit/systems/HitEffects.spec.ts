import { describe, expect, it, vi } from "vitest"
import { HitEffects } from "@/game/systems/HitEffects"
import type { HitTarget } from "@/game/entities/HitListener"
import { FREEZE_DURATION_MS } from "@/game/entities/HitListener"
import { NO_RUN_EFFECTS } from "@/types/character"
import type { RunEffects } from "@/types/character"
import type { Rng } from "@/data/rng"

// Feature 011 T012 (research R4): lifesteal and freeze, applied from the hit listener of every
// Enemy and Boss. The pure rules live in itemOptions.rules.ts; this system only applies them.

const withEffects = (overrides: Partial<RunEffects>): RunEffects => ({
  ...NO_RUN_EFFECTS,
  ...overrides,
})

const scripted = (...draws: number[]): { rng: Rng; remaining: () => number } => {
  let next = 0
  return {
    rng: () => {
      if (next >= draws.length) throw new Error("unexpected draw")
      return draws[next++]
    },
    remaining: () => draws.length - next,
  }
}

const makePlayer = (hp = 50, maxHp = 100) => ({
  hp,
  maxHp,
  heal: vi.fn(function (this: { hp: number; maxHp: number }, amount: number): boolean {
    const before = this.hp
    this.hp = Math.min(this.maxHp, this.hp + amount)
    return this.hp !== before
  }),
})

/** A freezable target that mirrors Enemy.freeze(): the countdown is max(remaining, duration). */
const makeEnemy = () => {
  const target = {
    freezable: true as const,
    frozenUntil: 0,
    clock: 0,
    freeze: vi.fn(() => {
      target.frozenUntil = Math.max(target.frozenUntil, target.clock + FREEZE_DURATION_MS)
    }),
  }
  return target
}

const makeBoss = (): HitTarget => ({ freezable: false })

const build = (effects: RunEffects, rng: Rng = () => 0.5, player = makePlayer()) => {
  const onHealed = vi.fn()
  const hitEffects = new HitEffects({ player, random: rng, onHealed })
  hitEffects.setEffects(effects)
  return { hitEffects, player, onHealed }
}

describe("HitEffects lifesteal", () => {
  it("carries the fractions: hits of 30, 40 and 30 at 1% heal 1 in total", () => {
    const { hitEffects, player } = build(withEffects({ lifesteal: 0.01 }))
    const enemy = makeEnemy()

    hitEffects.onHit(enemy, 30)
    hitEffects.onHit(enemy, 40)
    expect(player.hp).toBe(50)
    hitEffects.onHit(enemy, 30)

    expect(player.hp).toBe(51)
  })

  it("never heals above maxHp", () => {
    const { hitEffects, player } = build(withEffects({ lifesteal: 0.5 }), () => 0.5, makePlayer(99))

    hitEffects.onHit(makeEnemy(), 100)

    expect(player.hp).toBe(100)
  })

  it("does nothing with no lifesteal", () => {
    const { hitEffects, player, onHealed } = build(NO_RUN_EFFECTS)

    hitEffects.onHit(makeEnemy(), 1000)

    expect(player.heal).not.toHaveBeenCalled()
    expect(onHealed).not.toHaveBeenCalled()
  })

  it("heals from a boss hit too and reports the change", () => {
    const { hitEffects, player, onHealed } = build(withEffects({ lifesteal: 0.1 }))

    hitEffects.onHit(makeBoss(), 100)

    expect(player.hp).toBe(60)
    expect(onHealed).toHaveBeenCalledTimes(1)
  })

  it("does not report a heal when the hero is already full", () => {
    const { hitEffects, onHealed } = build(
      withEffects({ lifesteal: 0.1 }),
      () => 0.5,
      makePlayer(100)
    )

    hitEffects.onHit(makeEnemy(), 100)

    expect(onHealed).not.toHaveBeenCalled()
  })
})

describe("HitEffects freeze", () => {
  it("freezes on a roll below the chance, until now + 1500", () => {
    const { rng } = scripted(0.1)
    const { hitEffects } = build(withEffects({ freezeChance: 0.15 }), rng)
    const enemy = makeEnemy()

    hitEffects.onHit(enemy, 10)

    expect(enemy.freeze).toHaveBeenCalledTimes(1)
    expect(enemy.frozenUntil).toBe(FREEZE_DURATION_MS)
  })

  it("extends a freeze from a second freezing hit, never beyond 1.5 s from the last one", () => {
    const { rng } = scripted(0.1, 0.1)
    const { hitEffects } = build(withEffects({ freezeChance: 0.15 }), rng)
    const enemy = makeEnemy()

    hitEffects.onHit(enemy, 10)
    enemy.clock = 1000
    hitEffects.onHit(enemy, 10)

    expect(enemy.frozenUntil).toBe(1000 + FREEZE_DURATION_MS)
  })

  it("does not freeze on a roll at or above the chance", () => {
    const { rng } = scripted(0.2)
    const { hitEffects } = build(withEffects({ freezeChance: 0.15 }), rng)
    const enemy = makeEnemy()

    hitEffects.onHit(enemy, 10)

    expect(enemy.freeze).not.toHaveBeenCalled()
  })

  it("never freezes a boss and draws no freeze roll for it", () => {
    const { rng, remaining } = scripted(0.0)
    const { hitEffects } = build(withEffects({ freezeChance: 0.15 }), rng)

    hitEffects.onHit(makeBoss(), 10)

    expect(remaining()).toBe(1)
  })

  it("draws nothing with no freeze chance", () => {
    const { rng, remaining } = scripted(0.0)
    const { hitEffects } = build(NO_RUN_EFFECTS, rng)

    hitEffects.onHit(makeEnemy(), 10)

    expect(remaining()).toBe(1)
  })
})
