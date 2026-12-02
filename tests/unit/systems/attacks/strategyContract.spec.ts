/**
 * Strategy Registry Contract Test
 *
 * Every WeaponType enum value MUST have a registered strategy via makeStrategy.
 * This test fails the moment a new WeaponType is added without a corresponding
 * AttackStrategy implementation — the "nuclear regression" guard for new weapons.
 */
import { describe, it, expect, vi } from "vitest"
import { WEAPON_TYPES } from "@/types/item"
import type { WeaponType } from "@/types/item"
import {
  createSceneStub,
  createPlayerStub,
  createEnemyPoolStub,
  createProjectilePoolStub,
  createWeaponInfo,
} from "tests/helpers/phaserStub"
import { BasicAttackSystem } from "@/game/systems/BasicAttackSystem"
import type * as Phaser from "phaser"
import type { AttackStrategy } from "@/game/systems/attacks/AttackStrategy"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import { makeTestRng } from "../../../helpers/runRandomFixture"

// Build a minimal context that satisfies BasicAttackContext for any weapon type
const makeMinimalCtx = () => {
  const scene = createSceneStub()
  const player = {
    ...createPlayerStub(),
    container: { scaleX: 1 },
    def: 0, moveSpeed: 200, maxHp: 100, pickupRadius: 80,
  }
  const enemyPool = createEnemyPoolStub([])
  const projectilePool = createProjectilePoolStub()

  return {
    scene: scene as unknown as Phaser.Scene,
    player: player as unknown as Player,
    enemies: enemyPool as unknown as EnemyPool,
    projectiles: projectilePool as unknown as ProjectilePool,
    random: makeTestRng("combat"),
    onEnemyKilled: vi.fn(),
    onBossKilled: vi.fn(),
  }
}

describe("Attack strategy contract — every WeaponType has a strategy", () => {
  it.each(WEAPON_TYPES)("WeaponType '%s' constructs a valid BasicAttackSystem without throwing", (wt: WeaponType) => {
    const ctx = makeMinimalCtx()
    expect(() => new BasicAttackSystem(createWeaponInfo(wt), ctx)).not.toThrow()
  })

  it.each(WEAPON_TYPES)("WeaponType '%s' strategy reports the correct weaponType", (wt: WeaponType) => {
    const ctx = makeMinimalCtx()
    const system = new BasicAttackSystem(createWeaponInfo(wt), ctx)
    expect(system.getWeaponType()).toBe(wt)
  })

  it.each(WEAPON_TYPES)("WeaponType '%s' strategy can update(deltaMs) without throwing (even with empty pools)", (wt: WeaponType) => {
    const ctx = makeMinimalCtx()
    const system = new BasicAttackSystem(createWeaponInfo(wt), ctx)
    // Pass 2× cooldown to guarantee a fire attempt — should not throw even with empty pools
    expect(() => system.update(3000)).not.toThrow()
  })

  // Feature 036 T015: the return value says whether the attack was made. Only the bow and the staff
  // wait for a target; the sword and the fists always attack.
  it.each([
    ["bow", false],
    ["staff", false],
    ["sword", true],
    ["none", true],
  ] as const)("WeaponType '%s' strategy returns %s with no target in range", (wt: WeaponType, expected: boolean) => {
    const ctx = makeMinimalCtx()
    const system = new BasicAttackSystem(createWeaponInfo(wt), ctx)
    const strategy = (system as unknown as { strategy: AttackStrategy }).strategy
    const execute = vi.spyOn(strategy, "execute")

    system.update(3000)

    expect(execute).toHaveBeenCalledTimes(1)
    expect(execute.mock.results[0].value).toBe(expected)
  })
})

// Feature 040 T007 (research R7): every strategy's context carries the card level; the weapons
// see the card's level, the fists always level 1.
describe("Attack strategy contract — the card level on the context (feature 040)", () => {
  it.each([
    ["bow", 3],
    ["staff", 3],
    ["sword", 3],
    ["none", 1],
  ] as const)("WeaponType '%s' sees card level %s when the run's card is at 3", (wt: WeaponType, expected: number) => {
    const ctx = { ...makeMinimalCtx(), cardLevel: () => 3 }
    const system = new BasicAttackSystem(createWeaponInfo(wt), ctx)
    const strategy = (system as unknown as { strategy: AttackStrategy }).strategy
    const execute = vi.spyOn(strategy, "execute")

    system.update(3000)

    expect(execute).toHaveBeenCalledTimes(1)
    expect(execute.mock.calls[0][0].cardLevel()).toBe(expected)
  })
})
