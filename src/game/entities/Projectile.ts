import * as Phaser from "phaser";
import type { Poolable } from "@/game/pools/ObjectPool";

export const PROJECTILE_TEXTURE_KEY = "proj_bolt";
const PROJECTILE_SIZE = 10;
const PROJECTILE_RADIUS = PROJECTILE_SIZE / 2;

/**
 * Build a soft glowing bolt texture once per scene. We keep this cheap
 * because projectiles exist in large numbers — a small solid core with a
 * rim highlight reads clearly at gameplay scale without shaders.
 */
export const ensureProjectileTexture = (scene: Phaser.Scene): void => {
  if (scene.textures.exists(PROJECTILE_TEXTURE_KEY)) return;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  g.fillStyle(0xfff1a8, 1);
  g.fillCircle(PROJECTILE_RADIUS, PROJECTILE_RADIUS, PROJECTILE_RADIUS);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(PROJECTILE_RADIUS, PROJECTILE_RADIUS, PROJECTILE_RADIUS * 0.5);
  g.lineStyle(1, 0xc78b24, 0.9);
  g.strokeCircle(PROJECTILE_RADIUS, PROJECTILE_RADIUS, PROJECTILE_RADIUS - 0.5);
  g.generateTexture(PROJECTILE_TEXTURE_KEY, PROJECTILE_SIZE, PROJECTILE_SIZE);
  g.destroy();
};

export interface ProjectileFireOptions {
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  speed: number;
  damage: number;
  crit: boolean;
  rangeMs: number;
  /** Visual scale override. Defaults to crit ? 1.35 : 1 when omitted. */
  scale?: number;
  /** Phaser tint colour (0xRRGGBB). Omit for the default golden bolt. */
  tint?: number;
  /**
   * How many additional enemies this projectile can pierce after the first hit.
   *  0 = no pierce (default — releases on first hit).
   * -1 = unlimited pierce (e.g. Arcane Orb — expires by lifetime only).
   */
  piercesRemaining?: number;
}

/**
 * A pooled projectile. Phaser arcade body drives motion; the entity
 * tracks its own lifetime and damage so RunScene can resolve overlaps
 * without reaching into physics internals.
 *
 * Piercing projectiles track which sprites they have already hit so
 * the physics overlap (which fires every frame while overlapping) cannot
 * deal damage repeatedly to the same target.
 */
export class Projectile implements Poolable {
  readonly sprite: Phaser.Physics.Arcade.Sprite;
  alive = false;
  damage = 0;
  crit = false;
  /**
   * Remaining pierce budget.
   *  0  = standard (releases on first hit)
   * -1  = infinite (Arcane Orb; never released by hits, only by lifetime)
   *  N  = bounces N more times after first contact
   */
  piercesRemaining = 0;
  /**
   * Set of sprites already hit this flight. Prevents re-hitting the same
   * physics body while overlapping (Phaser fires overlap every frame).
   * Cleared on reset().
   */
  readonly hitSprites = new Set<Phaser.Physics.Arcade.Sprite>();

  private remainingMs = 0;

  constructor(scene: Phaser.Scene) {
    ensureProjectileTexture(scene);
    const sprite = scene.physics.add.sprite(0, 0, PROJECTILE_TEXTURE_KEY);
    sprite.setDepth(8);
    sprite.setActive(false);
    sprite.setVisible(false);
    const body = sprite.body as Phaser.Physics.Arcade.Body;
    body.setCircle(PROJECTILE_RADIUS);
    body.setAllowGravity(false);
    body.enable = false;
    sprite.setDataEnabled();
    sprite.setData("entity", this);
    this.sprite = sprite;
  }

  /**
   * Activate and configure this projectile for firing. Owns the complete
   * initialization contract — callers can trust the entity is fully alive.
   */
  fire(opts: ProjectileFireOptions): void {
    this.alive = true;
    this.damage = opts.damage;
    this.crit = opts.crit;
    this.remainingMs = opts.rangeMs;
    this.piercesRemaining = opts.piercesRemaining ?? 0;
    this.hitSprites.clear();

    const sprite = this.sprite;
    sprite.setPosition(opts.x, opts.y);
    sprite.setActive(true);
    sprite.setVisible(true);
    sprite.setRotation(Math.atan2(opts.dirY, opts.dirX));
    sprite.setScale(opts.scale ?? (opts.crit ? 1.35 : 1));

    if (opts.tint !== undefined) {
      sprite.setTint(opts.tint);
    } else {
      sprite.clearTint();
    }

    const body = sprite.body as Phaser.Physics.Arcade.Body;
    body.enable = true;
    body.setVelocity(opts.dirX * opts.speed, opts.dirY * opts.speed);
  }

  /**
   * Called by ProjectilePool every frame. Returns false when the lifetime
   * has expired — the pool then calls reset().
   */
  update(deltaMs: number): boolean {
    if (!this.alive) return false;
    this.remainingMs -= deltaMs;
    return this.remainingMs > 0;
  }

  reset(): void {
    this.alive = false;
    this.piercesRemaining = 0;
    this.hitSprites.clear();
    const sprite = this.sprite;
    sprite.setActive(false);
    sprite.setVisible(false);
    sprite.clearTint();
    const body = sprite.body as Phaser.Physics.Arcade.Body | undefined;
    if (body) {
      body.enable = false;
      body.setVelocity(0, 0);
    }
    this.remainingMs = 0;
    this.damage = 0;
    this.crit = false;
  }
}
