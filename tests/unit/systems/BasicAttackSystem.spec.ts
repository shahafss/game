import { describe, it, expect, vi } from "vitest"
import { BasicAttackSystem } from "@/game/systems/BasicAttackSystem"
import {
  createSceneStub,
  createPlayerStub,
  createEnemyPoolStub,
  createProjectilePoolStub,
  createEnemyStub,
  createWeaponInfo,
} from "tests/helpers/phaserStub"
import type { WeaponType } from "@/types/item"
import { WEAPON_TYPES } from "@/types/item"
import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import { makeTestRng } from "../../helpers/runRandomFixture"

// ─── Helpers ──────────────────────────────────────────────────────────────────

const makeSystem = (
  weaponType: WeaponType = "bow",
  playerOverrides = {},
  enemies = [createEnemyStub(200, 0)]
) => {
  const scene = createSceneStub()
  const player = {
    ...createPlayerStub(playerOverrides),
    container: { scaleX: 1 }, // MeleeCleave reads this for facing direction
    addRunBonus: vi.fn(),
    def: 0,
    moveSpeed: 200,
    maxHp: 100,
    pickupRadius: 80,
  }
  const enemyPool = createEnemyPoolStub(enemies)
  const projectilePool = createProjectilePoolStub()
  const onEnemyKilled = vi.fn()
  const onBossKilled = vi.fn()
  const onDamageDealt = vi.fn()

  const system = new BasicAttackSystem(createWeaponInfo(weaponType), {
    scene: scene as unknown as Phaser.Scene,
    player: player as unknown as Player,
    enemies: enemyPool as unknown as EnemyPool,
    projectiles: projectilePool as unknown as ProjectilePool,
    random: makeTestRng("combat"),
    onEnemyKilled,
    onBossKilled,
    onDamageDealt,
  })

  return { system, scene, player, enemyPool, projectilePool, onEnemyKilled, onBossKilled }
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("BasicAttackSystem — cooldown", () => {
  it("does not fire before the cooldown elapses", () => {
    const { system, projectilePool } = makeSystem("bow")
    system.update(500) // half of 1000ms cooldown
    expect(projectilePool.acquire).not.toHaveBeenCalled()
  })

  it("fires exactly when the cooldown elapses", () => {
    const { system, projectilePool } = makeSystem("bow")
    system.update(1000) // exactly one cooldown window
    expect(projectilePool.acquire).toHaveBeenCalledTimes(1)
  })

  it("scales effective cooldown by player.attackSpeed", () => {
    // attackSpeed = 2 means effective cooldown = 1000 / 2 = 500ms
    const { system, projectilePool } = makeSystem("bow", { attackSpeed: 2 })
    system.update(500) // only 500ms but should fire because effective = 500ms
    expect(projectilePool.acquire).toHaveBeenCalledTimes(1)
  })

  it("fires multiple times when delta exceeds two cooldown windows", () => {
    const { system, projectilePool } = makeSystem("bow")
    system.update(2000) // two full windows, but carry-over is capped to one effective
    // Fires once, then carry-over is capped — so exactly 1, not 2
    expect(projectilePool.acquire).toHaveBeenCalledTimes(1)
  })

  it("reset() clears the accumulated cooldown", () => {
    const { system, projectilePool } = makeSystem("bow")
    system.update(900) // nearly charged
    system.reset()
    system.update(200) // would have fired if not reset
    expect(projectilePool.acquire).not.toHaveBeenCalled()
  })
})

describe("BasicAttackSystem — strategy selection", () => {
  it.each([
    ["bow", "bow"] as const,
    ["staff", "staff"] as const,
    ["sword", "sword"] as const,
    ["none", "none"] as const,
  ])("weaponType %s is reported correctly by getWeaponType()", (input: WeaponType, expected: WeaponType) => {
    const { system } = makeSystem(input)
    expect(system.getWeaponType()).toBe(expected)
  })
})

describe("BasicAttackSystem — no-target guard", () => {
  it("does not call onEnemyKilled when enemy pool is empty", () => {
    const { system, onEnemyKilled } = makeSystem("bow", {}, [])
    system.update(2000)
    expect(onEnemyKilled).not.toHaveBeenCalled()
  })

  it("does not call acquire when no enemies are alive", () => {
    const deadEnemy = createEnemyStub(100, 0, false)
    const { system, projectilePool } = makeSystem("bow", {}, [deadEnemy])
    system.update(2000)
    expect(projectilePool.acquire).not.toHaveBeenCalled()
  })
})

describe("BasicAttackSystem — all WeaponTypes have strategies", () => {
  it.each(WEAPON_TYPES)("weaponType '%s' constructs without throwing", (wt: WeaponType) => {
    expect(() => makeSystem(wt)).not.toThrow()
  })
})
