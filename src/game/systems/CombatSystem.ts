import type { Player } from "@/game/entities/Player";
import type { Enemy } from "@/game/entities/Enemy";
import type { EnemyPool } from "@/game/pools/EnemyPool";
import type { ProjectilePool } from "@/game/pools/ProjectilePool";
import { nearest } from "@/game/util/math";

const PROJECTILE_SPEED = 520;
const PROJECTILE_LIFETIME_MS = 1400;
const TARGET_RANGE = 520;
const TARGET_RANGE_SQ = TARGET_RANGE * TARGET_RANGE;

export interface CombatContext {
  player: Player;
  enemies: EnemyPool;
  projectiles: ProjectilePool;
}

const isEnemyAlive = (e: Enemy): boolean => e.alive;
const enemyPosition = (e: Enemy): { x: number; y: number } => e.sprite;

/**
 * Auto-fire combat loop.
 *
 * Cooldown derives from `player.attackSpeed` — in the base stat model
 * `attackSpeed` is shots-per-second, so cooldownMs = 1000 / attackSpeed.
 * Every tick past cooldown we scan the alive enemy list, pick the
 * nearest within TARGET_RANGE, and launch a projectile from the pool.
 *
 * Damage formula (M5 brief):
 *   TotalDmg = PlayerAtk × CriticalMultiplier
 * where CriticalMultiplier = critDmg on crit, otherwise 1.
 */
export class CombatSystem {
  private readonly ctx: CombatContext;
  private cooldownAccMs = 0;

  constructor(ctx: CombatContext) {
    this.ctx = ctx;
  }

  update(deltaMs: number): void {
    const { player, enemies, projectiles } = this.ctx;
    this.cooldownAccMs += deltaMs;

    const cooldownMs = 1000 / Math.max(0.1, player.attackSpeed);
    if (this.cooldownAccMs < cooldownMs) return;

    const origin = player.getWorldPosition();
    const target = nearest(
      origin,
      enemies.all,
      isEnemyAlive,
      enemyPosition,
      TARGET_RANGE_SQ,
    );
    if (!target) return;

    this.cooldownAccMs -= cooldownMs;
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
