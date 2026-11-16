import { vi } from "vitest"
import type * as Phaser from "phaser"
import type { ActiveSkillContext } from "@/game/systems/ActiveSkillSystem"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import type { Projectile, ProjectileFireOptions } from "@/game/entities/Projectile"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { Rng } from "@/data/rng"
import { critRollChance as capCritChance } from "@/data/heroCombat.rules"
import { createSceneStub, createPlayerStub } from "./phaserStub"

// Feature 028 T017+: the stub context shared by the specs of the active skill classes in
// tests/unit/systems/actives/. Targets are stubs with a damage hook; projectiles are fakes that
// record a copy of every `fire` call.

export type SpyFn = ReturnType<typeof vi.fn>

export interface TargetStub {
  alive: boolean
  sprite: { x: number; y: number; body: { velocity: { x: number; y: number }; setVelocity: SpyFn } }
  applyDamage: SpyFn
  applyKnockback: SpyFn
  /** Set by Venom Bloom. */
  poisonedUntilMs: number
  /** Golden Ward: the last hit per spark and the band (-Infinity = never). */
  wardHitMs: Float64Array
  /** Body radius read by Golden Ward. */
  bodyRadius: number
}

export const makeTarget = (x: number, y: number, lethal = false, alive = true): TargetStub => ({
  alive,
  sprite: { x, y, body: { velocity: { x: 0, y: 0 }, setVelocity: vi.fn() } },
  applyDamage: vi.fn(() => lethal),
  applyKnockback: vi.fn(),
  poisonedUntilMs: 0,
  wardHitMs: new Float64Array(6).fill(Number.NEGATIVE_INFINITY),
  bodyRadius: 14,
})

/** A copy of the options of one `fire` call. */
export type FiredShot = ProjectileFireOptions

export interface FakeProjectile {
  fire: SpyFn
  alive: boolean
  sprite: { x: number; y: number }
  /** The flight direction (unit vector), as on Projectile. */
  dirX: number
  dirY: number
  hitSprites: Set<unknown>
  piercesRemaining: number
  damageMultiplier: number
  bouncesLeft: number
  skillTag: number
  redirect: SpyFn
}

export const makeFakeProjectile = (x = 0, y = 0): FakeProjectile => ({
  fire: vi.fn(),
  alive: true,
  sprite: { x, y },
  dirX: 0,
  dirY: 0,
  hitSprites: new Set(),
  piercesRemaining: 0,
  damageMultiplier: 0,
  bouncesLeft: 0,
  skillTag: 0,
  redirect: vi.fn(),
})

export interface HarnessOptions {
  enemies?: TargetStub[]
  bosses?: TargetStub[]
  /** The values `random()` returns in turn; then 0.99 (no crit). */
  rolls?: number[]
  atk?: number
  critChance?: number
  /** Feature 036: the chance every crit roll uses; defaults to the cap applied to `critChance`. */
  critRollChance?: number
  critDmg?: number
  cooldownFactor?: number
  /** How many projectiles `acquire` hands out before it returns null; default unlimited. */
  projectileCapacity?: number
  scene?: object
}

export const makeActiveContext = (options: HarnessOptions = {}) => {
  const enemies = options.enemies ?? []
  const bosses = options.bosses ?? []
  const queue = [...(options.rolls ?? [])]
  const random: Rng = () => queue.shift() ?? 0.99
  const player = {
    ...createPlayerStub({
      atk: options.atk ?? 40,
      critChance: options.critChance ?? 0.5,
      critRollChance: options.critRollChance ?? capCritChance(options.critChance ?? 0.5),
      critDmg: options.critDmg ?? 2,
    }),
    container: { x: 0, y: 0 },
    // The offset from the container to the hero's drawn centre (Player.visualCentreOffsetY)
    visualCentreOffsetY: 0,
  }
  const shots: FiredShot[] = []
  const fired: FakeProjectile[] = []
  let handedOut = 0
  const acquire = vi.fn((): FakeProjectile | null => {
    if (options.projectileCapacity !== undefined && handedOut >= options.projectileCapacity) {
      return null
    }
    handedOut += 1
    const projectile = makeFakeProjectile()
    projectile.fire.mockImplementation((fireOptions: FiredShot) => {
      shots.push({ ...fireOptions })
      projectile.sprite.x = fireOptions.x
      projectile.sprite.y = fireOptions.y
      projectile.piercesRemaining = fireOptions.piercesRemaining ?? 0
      projectile.damageMultiplier = fireOptions.damageMultiplier ?? 0
      projectile.bouncesLeft = fireOptions.bounces ?? 0
      projectile.skillTag = fireOptions.skillTag ?? 0
      projectile.hitSprites.clear()
    })
    fired.push(projectile)
    return projectile
  })
  const callbacks = { onEnemyKilled: vi.fn(), onBossKilled: vi.fn(), onDamageDealt: vi.fn() }
  const cooldownFactor = { value: options.cooldownFactor ?? 1 }
  const context: ActiveSkillContext = {
    scene: (options.scene ?? createSceneStub()) as unknown as Phaser.Scene,
    player: player as unknown as Player,
    enemies: { all: enemies } as unknown as EnemyPool,
    bosses: { allBosses: bosses as unknown as readonly Boss[] },
    projectiles: { acquire, release: vi.fn() } as unknown as ProjectilePool,
    random,
    callbacks,
    getCooldownFactor: () => cooldownFactor.value,
  }
  return { context, player, shots, fired, acquire, callbacks, enemies, bosses, cooldownFactor }
}

/** Advances a skill by whole frames of `stepMs` until `totalMs` has passed. */
export const runSkill = (
  skill: { update: (deltaMs: number, cooldownFactor: number, elapsedMs: number) => void },
  totalMs: number,
  options: { stepMs?: number; cooldownFactor?: number; startMs?: number } = {}
): number => {
  const stepMs = options.stepMs ?? 10
  let elapsedMs = options.startMs ?? 0
  for (let passed = 0; passed < totalMs; passed += stepMs) {
    elapsedMs += stepMs
    skill.update(stepMs, options.cooldownFactor ?? 1, elapsedMs)
  }
  return elapsedMs
}

export const asEnemy = (target: TargetStub): Enemy => target as unknown as Enemy
export const asBoss = (target: TargetStub): Boss => target as unknown as Boss
export const asProjectile = (projectile: FakeProjectile): Projectile =>
  projectile as unknown as Projectile
