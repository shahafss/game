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
}

/**
 * A pooled projectile. Phaser arcade body drives motion; the entity
 * tracks its own lifetime and damage so RunScene can resolve overlaps
 * without reaching into physics internals.
 *
 * Render pipeline: Sprite at world coords, depth above ground but
 * below the player container so the fired bolts appear to leave the
 * weapon naturally.
 */
export class Projectile implements Poolable {
  readonly sprite: Phaser.Physics.Arcade.Sprite;
  alive = false;
  damage = 0;
  crit = false;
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
   * Activate and configure this projectile for firing. This method owns
   * the complete initialization contract — any code calling fire() can
   * trust that the entity is fully alive and ready, without depending on
   * ObjectPool internals.
   */
  fire(opts: ProjectileFireOptions): void {
    this.alive = true;
    this.damage = opts.damage;
    this.crit = opts.crit;
    this.remainingMs = opts.rangeMs;

    const sprite = this.sprite;
    sprite.setPosition(opts.x, opts.y);
    sprite.setActive(true);
    sprite.setVisible(true);
    sprite.setRotation(Math.atan2(opts.dirY, opts.dirX));
    sprite.setScale(opts.crit ? 1.35 : 1);

    const body = sprite.body as Phaser.Physics.Arcade.Body;
    body.enable = true;
    body.setVelocity(opts.dirX * opts.speed, opts.dirY * opts.speed);
  }

  update(deltaMs: number): boolean {
    if (!this.alive) return false;
    this.remainingMs -= deltaMs;
    return this.remainingMs > 0;
  }

  reset(): void {
    this.alive = false;
    const sprite = this.sprite;
    sprite.setActive(false);
    sprite.setVisible(false);
    const body = sprite.body as Phaser.Physics.Arcade.Body;
    body.enable = false;
    body.setVelocity(0, 0);
    this.remainingMs = 0;
    this.damage = 0;
    this.crit = false;
  }
}
