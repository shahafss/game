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
    addRunBonus: vi.fn(),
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
})
