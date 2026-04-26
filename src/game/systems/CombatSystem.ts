import type { Player } from "@/game/entities/Player";
import type { Enemy } from "@/game/entities/Enemy";
import type { EnemyPool } from "@/game/pools/EnemyPool";
import type { ProjectilePool } from "@/game/pools/ProjectilePool";
import type { WeaponLevelConfig } from "@/types/skills";
import { nearest } from "@/game/util/math";

const TARGET_RANGE = 520;
const TARGET_RANGE_SQ = TARGET_RANGE * TARGET_RANGE;

// ─── Weapon level data ────────────────────────────────────────────────────────

/**
 * Per-weapon, per-level mechanical configs.
 * baseCooldownMs is the cooldown at attackSpeed === 1.
 * The effective cooldown = baseCooldownMs / player.attackSpeed.
 */
const WEAPON_LEVELS: Readonly<Record<string, WeaponLevelConfig[]>> = {
  base_arrow: [
    {
      baseCooldownMs: 1000,
      damageMultiplier: 1.0,
      count: 1,
      spreadDeg: 0,
      speed: 520,
      scale: 1.0,
      rangeMs: 1400,
      piercesRemaining: 0,
      tint: 0xffffff,
      isMega: false,
    },
  ],

  twin_fang: [
    // Lv1 — 3-dagger fan burst
    {
      baseCooldownMs: 800,
      damageMultiplier: 0.55,
      count: 3,
      spreadDeg: 28,
      speed: 620,
      scale: 0.85,
      rangeMs: 1000,
      piercesRemaining: 0,
      tint: 0x88ff99,
      isMega: false,
    },
    // Lv2 — faster, harder
    {
      baseCooldownMs: 660,
      damageMultiplier: 0.75,
      count: 3,
      spreadDeg: 28,
      speed: 680,
      scale: 0.9,
      rangeMs: 1100,
      piercesRemaining: 0,
      tint: 0x66ff66,
      isMega: false,
    },
    // Lv3 — 4 daggers, wider arc
    {
      baseCooldownMs: 540,
      damageMultiplier: 0.95,
      count: 4,
      spreadDeg: 40,
      speed: 740,
      scale: 0.95,
      rangeMs: 1200,
      piercesRemaining: 0,
      tint: 0x44ff44,
      isMega: false,
    },
    // Lv4 MEGA — 8-dagger 360° storm
    {
      baseCooldownMs: 900,
      damageMultiplier: 1.6,
      count: 8,
      spreadDeg: 360,
      speed: 580,
      scale: 1.15,
      rangeMs: 1400,
      piercesRemaining: 0,
      tint: 0x00ffcc,
      isMega: true,
    },
  ],

  arcane_orb: [
    // Lv1 — slow, piercing, high damage
    {
      baseCooldownMs: 2200,
      damageMultiplier: 1.8,
      count: 1,
      spreadDeg: 0,
      speed: 180,
      scale: 1.8,
      rangeMs: 2800,
      piercesRemaining: -1,
      tint: 0xcc88ff,
      isMega: false,
    },
    // Lv2 — bigger, more damage
    {
      baseCooldownMs: 2000,
      damageMultiplier: 2.4,
      count: 1,
      spreadDeg: 0,
      speed: 200,
      scale: 2.1,
      rangeMs: 3000,
      piercesRemaining: -1,
      tint: 0xaa66ff,
      isMega: false,
    },
    // Lv3 — dual orbs
    {
      baseCooldownMs: 1800,
      damageMultiplier: 2.9,
      count: 2,
      spreadDeg: 22,
      speed: 220,
      scale: 2.1,
      rangeMs: 3200,
      piercesRemaining: -1,
      tint: 0x8844ff,
      isMega: false,
    },
    // Lv4 MEGA — triple massive orbs
    {
      baseCooldownMs: 2400,
      damageMultiplier: 5.2,
      count: 3,
      spreadDeg: 45,
      speed: 280,
      scale: 2.9,
      rangeMs: 4000,
      piercesRemaining: -1,
      tint: 0xff44ff,
      isMega: true,
    },
  ],

  shuriken: [
    // Lv1 — single bouncing blade (1 pierce)
    {
      baseCooldownMs: 1200,
      damageMultiplier: 0.9,
      count: 1,
      spreadDeg: 0,
      speed: 460,
      scale: 1.1,
      rangeMs: 1600,
      piercesRemaining: 1,
      tint: 0xffd700,
      isMega: false,
    },
    // Lv2 — 2 pierces, faster
    {
      baseCooldownMs: 1050,
      damageMultiplier: 1.1,
      count: 1,
      spreadDeg: 0,
      speed: 500,
      scale: 1.15,
      rangeMs: 1800,
      piercesRemaining: 2,
      tint: 0xffb800,
      isMega: false,
    },
    // Lv3 — two shurikens
    {
      baseCooldownMs: 900,
      damageMultiplier: 1.3,
      count: 2,
      spreadDeg: 18,
      speed: 530,
      scale: 1.15,
      rangeMs: 1900,
      piercesRemaining: 2,
      tint: 0xff8c00,
      isMega: false,
    },
    // Lv4 MEGA — cardinal cross burst (4 blades, each pierces infinitely)
    {
      baseCooldownMs: 1600,
      damageMultiplier: 2.2,
      count: 4,
      spreadDeg: 360,
      speed: 560,
      scale: 1.4,
      rangeMs: 2200,
      piercesRemaining: -1,
      tint: 0xff4400,
      isMega: true,
    },
  ],
};

// ─── Interfaces ───────────────────────────────────────────────────────────────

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

/**
 * Run-time state per registered weapon.
 */
interface ActiveWeaponState {
  level: number;
  cooldownAccMs: number;
}

/**
 * Public interface exposed to LevelUpDirector.
 */
export interface WeaponRegistry {
  registerWeapon(weaponId: string): void;
  upgradeWeapon(weaponId: string): void;
  getActiveWeapons(): ReadonlyMap<string, number>;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const isAlive = (e: Targetable): boolean => e.alive;
const positionOf = (e: Targetable): { x: number; y: number } => e.sprite;
const isEnemyAlive = (e: Enemy): boolean => e.alive;
const enemyPosition = (e: Enemy): { x: number; y: number } => e.sprite;

// ─── CombatSystem ─────────────────────────────────────────────────────────────

/**
 * Multi-weapon auto-fire system.
 *
 * The base arrow is registered on construction and is always active.
 * Additional weapons are registered via registerWeapon() when the player
 * picks a `new-weapon` skill card. Each weapon ticks its own cooldown
 * independently and fires at the nearest prioritised target.
 *
 * Cooldown scaling: effectiveCooldownMs = baseCooldownMs / player.attackSpeed
 * so higher attack speed uniformly accelerates every weapon.
 *
 * Implements WeaponRegistry so LevelUpDirector can register / upgrade
 * weapons without importing Phaser types.
 */
export class CombatSystem implements WeaponRegistry {
  private readonly ctx: CombatContext;
  private readonly weapons = new Map<string, ActiveWeaponState>();

  constructor(ctx: CombatContext) {
    this.ctx = ctx;
    // Base arrow is always active from the start
    this.weapons.set("base_arrow", { level: 1, cooldownAccMs: 0 });
  }

  // ─── WeaponRegistry ─────────────────────────────────────────────────────

  registerWeapon(weaponId: string): void {
    if (this.weapons.has(weaponId)) return;
    this.weapons.set(weaponId, { level: 1, cooldownAccMs: 0 });
  }

  upgradeWeapon(weaponId: string): void {
    const state = this.weapons.get(weaponId);
    if (!state) return;
    const configs = WEAPON_LEVELS[weaponId];
    if (!configs) return;
    const nextLevel = Math.min(state.level + 1, configs.length);
    state.level = nextLevel;
  }

  getActiveWeapons(): ReadonlyMap<string, number> {
    const out = new Map<string, number>();
    for (const [id, state] of this.weapons) {
      out.set(id, state.level);
    }
    return out;
  }

  // ─── Frame update ────────────────────────────────────────────────────────

  update(deltaMs: number): void {
    const { player, enemies, projectiles, bosses } = this.ctx;
    const origin = player.getWorldPosition();

    // Resolve target once — all weapons aim at the same target this frame.
    const target = this.findTarget(origin, enemies, bosses);

    for (const [weaponId, state] of this.weapons) {
      const configs = WEAPON_LEVELS[weaponId];
      if (!configs) continue;
      const cfg = configs[state.level - 1];
      if (!cfg) continue;

      state.cooldownAccMs += deltaMs;
      const effectiveCooldownMs = cfg.baseCooldownMs / Math.max(0.1, player.attackSpeed);
      if (state.cooldownAccMs < effectiveCooldownMs) continue;

      state.cooldownAccMs -= effectiveCooldownMs;
      // Cap accumulated cooldown at one period to prevent burst-fire on lag spikes
      if (state.cooldownAccMs > effectiveCooldownMs) {
        state.cooldownAccMs = effectiveCooldownMs;
      }

      if (!target) continue;

      this.fireWeapon(cfg, origin, target, player, projectiles);

      if (weaponId === "base_arrow") {
        const dx = target.sprite.x - origin.x;
        player.playAttack(dx >= 0 ? 1 : -1);
      }
    }
  }

  reset(): void {
    for (const state of this.weapons.values()) {
      state.cooldownAccMs = 0;
    }
  }

  // ─── Private ─────────────────────────────────────────────────────────────

  private findTarget(
    origin: { x: number; y: number },
    enemies: EnemyPool,
    bosses?: { allBosses: readonly Targetable[] },
  ): Targetable | null {
    const bossAll = bosses?.allBosses ?? [];
    const nearestBoss =
      bossAll.length > 0
        ? nearest(origin, bossAll, isAlive, positionOf, TARGET_RANGE_SQ)
        : null;
    const nearestEnemy = nearestBoss
      ? null
      : nearest(origin, enemies.all, isEnemyAlive, enemyPosition, TARGET_RANGE_SQ);
    return nearestBoss ?? nearestEnemy;
  }

  private fireWeapon(
    cfg: WeaponLevelConfig,
    origin: { x: number; y: number },
    target: Targetable,
    player: Player,
    projectiles: ProjectilePool,
  ): void {
    const dx = target.sprite.x - origin.x;
    const dy = target.sprite.y - origin.y;
    const invLen = 1 / Math.max(1, Math.sqrt(dx * dx + dy * dy));
    const baseDirX = dx * invLen;
    const baseDirY = dy * invLen;

    const baseAngle = Math.atan2(baseDirY, baseDirX);
    const crit = Math.random() < player.critChance;
    const damage = Math.round(
      player.atk * cfg.damageMultiplier * (crit ? player.critDmg : 1),
    );

    const { count, spreadDeg } = cfg;
    const spreadRad = (spreadDeg * Math.PI) / 180;

    for (let i = 0; i < count; i++) {
      let angle: number;
      if (count === 1) {
        angle = baseAngle;
      } else if (spreadDeg >= 360) {
        // Full 360° burst — evenly distribute ignoring target direction
        angle = (i / count) * Math.PI * 2;
      } else {
        // Fan spread centred on target
        const step = spreadRad / (count - 1);
        angle = baseAngle - spreadRad / 2 + step * i;
      }

      const dirX = Math.cos(angle);
      const dirY = Math.sin(angle);

      const p = projectiles.acquire();
      if (!p) continue;

      p.fire({
        x: origin.x + dirX * 18,
        y: origin.y + dirY * 18,
        dirX,
        dirY,
        speed: cfg.speed,
        damage,
        crit,
        rangeMs: cfg.rangeMs,
        scale: cfg.scale,
        tint: cfg.tint !== 0xffffff ? cfg.tint : undefined,
        piercesRemaining: cfg.piercesRemaining,
      });
    }
  }
}
