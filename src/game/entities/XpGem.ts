import * as Phaser from "phaser";
import type { Poolable } from "@/game/pools/ObjectPool";

export const XP_GEM_TEXTURE = "xp_gem";
const GEM_SIZE = 10;

/**
 * Procedural cyan gem texture — baked once, shared by all pool instances.
 * 10×10 px: outer glow ring → solid core → inner highlight → sparkle dot.
 */
export const ensureGemTexture = (scene: Phaser.Scene): void => {
  if (scene.textures.exists(XP_GEM_TEXTURE)) return;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  const cx = GEM_SIZE / 2;
  const cy = GEM_SIZE / 2;
  const r = GEM_SIZE / 2 - 0.5;

  g.fillStyle(0x00c8e8, 0.3);
  g.fillCircle(cx, cy, r);

  g.fillStyle(0x00e5ff, 1);
  g.fillCircle(cx, cy, r - 1.5);

  g.fillStyle(0x80f8ff, 0.85);
  g.fillCircle(cx - 1, cy - 1, r - 3.5);

  g.fillStyle(0xffffff, 1);
  g.fillRect(cx - 0.5, cy - 0.5, 1.5, 1.5);

  g.generateTexture(XP_GEM_TEXTURE, GEM_SIZE, GEM_SIZE);
  g.destroy();
};

/**
 * A pooled XP gem. Uses a plain Sprite (no arcade physics body) to keep
 * physics world overhead near-zero for up to 1 000 simultaneous gems.
 * Position is updated manually by XpSystem each frame.
 *
 * XP collection is global — every gem immediately flies toward the player
 * the moment it spawns, regardless of distance. No pickup radius applies.
 */
export class XpGem implements Poolable {
  readonly sprite: Phaser.GameObjects.Sprite;
  alive = false;
  value = 0;

  constructor(scene: Phaser.Scene) {
    ensureGemTexture(scene);
    this.sprite = scene.add.sprite(0, 0, XP_GEM_TEXTURE);
    this.sprite.setDepth(4);
    this.sprite.setActive(false);
    this.sprite.setVisible(false);
  }

  spawn(x: number, y: number, value: number): void {
    this.alive = true;
    this.value = value;
    this.sprite.setPosition(x, y);
    this.sprite.setActive(true);
    this.sprite.setVisible(true);
  }

  reset(): void {
    this.alive = false;
    this.value = 0;
    this.sprite.setActive(false);
    this.sprite.setVisible(false);
  }
}
