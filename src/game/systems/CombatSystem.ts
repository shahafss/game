import type { Player } from "@/game/entities/Player";
import type { Enemy } from "@/game/entities/Enemy";
import type { EnemyPool } from "@/game/pools/EnemyPool";
import type { ProjectilePool } from "@/game/pools/ProjectilePool";
import { nearest } from "@/game/util/math";

const PROJECTILE_SPEED = 520;
const PROJECTILE_LIFETIME_MS = 1400;
const TARGET_RANGE = 520;
const TARGET_RANGE_SQ = TARGET_RANGE * TARGET_RANGE;

/**
 * Minimal duck-typed interface satisfied by both Enemy and Boss.
 * Keeps CombatSystem decoupled from concrete entity types.
 */
export interface Targetable {
  alive: boolean;
  readonly sprite: { x: number; y: number };
}

export interface CombatContext {
  player: Player;
  enemies: EnemyPool;
  projectiles: ProjectilePool;
  /**
   * Optional boss source. When provided, bosses are prioritised over
   * regular enemies — if any boss is alive within TARGET_RANGE the
   * player fires at the nearest boss, otherwise falls back to enemies.
   */
  bosses?: { allBosses: readonly Targetable[] };
}

const isAlive = (e: Targetable): boolean => e.alive;
const positionOf = (e: Targetable): { x: number; y: number } => e.sprite;

// Enemy satisfies Targetable — the pool stores Enemy[] so we need a typed cast helper
const isEnemyAlive = (e: Enemy): boolean => e.alive;
const enemyPosition = (e: Enemy): { x: number; y: number } => e.sprite;

/**
 * Auto-fire combat loop.
 *
 * Target priority (M7):
 *   1. Nearest Boss within TARGET_RANGE (bosses are high-value targets).
 *   2. Nearest regular Enemy within TARGET_RANGE (fallback).
 *
 * Cooldown derives from `player.attackSpeed` (shots/second).
 * Damage formula: TotalDmg = PlayerAtk × CritMultiplier
 *   where CritMultiplier = critDmg on crit, 1 otherwise.
 */
export class CombatSystem {
  private readonly ctx: CombatContext;
  private cooldownAccMs = 0;

  constructor(ctx: CombatContext) {
    this.ctx = ctx;
  }

  update(deltaMs: number): void {
    const { player, enemies, projectiles, bosses } = this.ctx;
    this.cooldownAccMs += deltaMs;

    const cooldownMs = 1000 / Math.max(0.1, player.attackSpeed);
    if (this.cooldownAccMs < cooldownMs) return;

    const origin = player.getWorldPosition();

    // Boss priority: fire at nearest boss first when one is in range.
    const bossAll = bosses?.allBosses ?? [];
    const nearestBoss =
      bossAll.length > 0
        ? nearest(origin, bossAll, isAlive, positionOf, TARGET_RANGE_SQ)
        : null;

    // Fallback: nearest regular enemy.
    const nearestEnemy = nearestBoss
      ? null
      : nearest(origin, enemies.all, isEnemyAlive, enemyPosition, TARGET_RANGE_SQ);

    const target: Targetable | null = nearestBoss ?? nearestEnemy;
    if (!target) return;

    this.cooldownAccMs -= cooldownMs;
    // Cap accumulated cooldown to one period so burst-fire can't happen
    if (this.cooldownAccMs > cooldownMs) {
      this.cooldownAccMs = cooldownMs;
    }

    const dx = target.sprite.x - origin.x;
    const dy = target.sprite.y - origin.y;
    const invLen = 1 / Math.max(1, Math.sqrt(dx * dx + dy * dy));
    const dirX = dx * invLen;
    const dirY = dy * invLen;

    const crit = Math.random() < player.critChance;
    const damage = Math.round(
      player.atk * (crit ? player.critDmg : 1),
    );

    const projectile = projectiles.acquire();
    if (!projectile) return;

    projectile.fire({
      x: origin.x + dirX * 18,
      y: origin.y + dirY * 18,
      dirX,
      dirY,
      speed: PROJECTILE_SPEED,
      damage,
      crit,
      rangeMs: PROJECTILE_LIFETIME_MS,
    });

    player.playAttack(dirX);
  }

  reset(): void {
    this.cooldownAccMs = 0;
  }
}
