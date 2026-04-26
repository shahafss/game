import * as Phaser from "phaser";
import type { Poolable } from "@/game/pools/ObjectPool";
import type { Item, Rarity } from "@/types/item";

export const GEAR_DROP_TEXTURE = "gear_drop_gem";
const GEM_SIZE = 14;

/**
 * White diamond gem texture — baked once and tinted per-instance with the
 * item's rarity colour so a single draw call serves all rarity tiers.
 */
export const ensureGearDropTexture = (scene: Phaser.Scene): void => {
  if (scene.textures.exists(GEAR_DROP_TEXTURE)) return;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  const cx = GEM_SIZE / 2;
  const cy = GEM_SIZE / 2;

  // Outer diamond — mid-grey so tint colour reads clearly
  g.fillStyle(0xcccccc, 1);
  g.fillTriangle(cx, 1, GEM_SIZE - 1, cy, cx, GEM_SIZE - 1); // right
  g.fillTriangle(1, cy, cx, 1, cx, GEM_SIZE - 1);            // left

  // Inner bright highlight
  g.fillStyle(0xffffff, 0.85);
  g.fillTriangle(cx, 3, GEM_SIZE - 3, cy, cx, cy + 1);

  // Subtle outline
  g.lineStyle(1, 0x888888, 0.4);
  g.beginPath();
  g.moveTo(cx, 1);
  g.lineTo(GEM_SIZE - 1, cy);
  g.lineTo(cx, GEM_SIZE - 1);
  g.lineTo(1, cy);
  g.closePath();
  g.strokePath();

  g.generateTexture(GEAR_DROP_TEXTURE, GEM_SIZE, GEM_SIZE);
  g.destroy();
};

/** Tint colour applied to the drop sprite based on the item's rarity. */
export const RARITY_TINT: Record<Rarity, number> = {
  common: 0xb5a992,
  uncommon: 0x6ea74a,
  rare: 0x5b92c4,
  epic: 0xa876d8,
  legendary: 0xe8a23a,
};

/**
 * A ground-placed gear item pickup. Uses an arcade physics body so the
 * player-overlap collider can detect it cheaply.
 *
 * Lifecycle:
 *   spawn(x, y, item)  →  player walks over  →  collect(onComplete)  →  pool.release()
 */
export class GearDrop implements Poolable {
  readonly sprite: Phaser.Physics.Arcade.Sprite;
  alive = false;
  isCollected = false;
  item: Item | null = null;

  constructor(scene: Phaser.Scene) {
    ensureGearDropTexture(scene);

    const sprite = scene.physics.add.sprite(0, 0, GEAR_DROP_TEXTURE);
    sprite.setDepth(4);
    sprite.setActive(false);
    sprite.setVisible(false);

    const body = sprite.body as Phaser.Physics.Arcade.Body;
    body.setSize(GEM_SIZE, GEM_SIZE);
    body.setAllowGravity(false);
    body.setImmovable(true);
    body.enable = false;

    sprite.setDataEnabled();
    sprite.setData("entity", this);
    this.sprite = sprite;
  }

  spawn(x: number, y: number, item: Item): void {
    this.alive = true;
    this.isCollected = false;
    this.item = item;

    const sprite = this.sprite;
    sprite.setPosition(x, y);
    sprite.setActive(true);
    sprite.setVisible(true);
    sprite.setAlpha(1);
    sprite.setScale(1);
    sprite.setTint(RARITY_TINT[item.rarity]);

    const body = sprite.body as Phaser.Physics.Arcade.Body;
    body.enable = true;

    // Float/bob tween loop
    sprite.scene.tweens.add({
      targets: sprite,
      y: y - 5,
      duration: 900,
      ease: "Sine.InOut",
      yoyo: true,
      repeat: -1,
    });
  }

  /**
   * Plays a collect flash, disables the body, then calls `onComplete` when
   * the tween finishes. The caller should emit loot and release the entity.
   */
  collect(onComplete: () => void): void {
    if (this.isCollected) return;
    this.isCollected = true;

    const body = this.sprite.body as Phaser.Physics.Arcade.Body;
    body.enable = false;

    this.sprite.scene.tweens.killTweensOf(this.sprite);
    this.sprite.scene.tweens.add({
      targets: this.sprite,
      scaleX: 1.8,
      scaleY: 1.8,
      alpha: 0,
      duration: 220,
      ease: "Cubic.Out",
      onComplete: () => onComplete(),
    });
  }

  reset(): void {
    this.alive = false;
    this.isCollected = false;
    this.item = null;

    const sprite = this.sprite;
    sprite.scene?.tweens?.killTweensOf(sprite);
    sprite.setActive(false);
    sprite.setVisible(false);
    sprite.setAlpha(1);
    sprite.setScale(1);
    sprite.clearTint();

    const body = sprite.body as Phaser.Physics.Arcade.Body | undefined;
    if (body) body.enable = false;
  }
}
