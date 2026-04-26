import * as Phaser from "phaser";
import type { Poolable } from "@/game/pools/ObjectPool";

export const CHEST_TEXTURE = "chest_golden";
const CHEST_W = 32;
const CHEST_H = 28;

/**
 * Procedural golden chest texture — baked once, shared by all pool instances.
 * Brown body + gold band + padlock centre + corner rivets.
 */
export const ensureChestTexture = (scene: Phaser.Scene): void => {
  if (scene.textures.exists(CHEST_TEXTURE)) return;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  const cx = CHEST_W / 2;

  // Lid
  g.fillStyle(0x8b5e25, 1);
  g.fillRoundedRect(2, 4, CHEST_W - 4, 11, { tl: 5, tr: 5, bl: 0, br: 0 });

  // Body
  g.fillStyle(0x7a4e1a, 1);
  g.fillRect(2, 14, CHEST_W - 4, CHEST_H - 16);

  // Hinge band
  g.fillStyle(0xd4a028, 1);
  g.fillRect(2, 13, CHEST_W - 4, 3);

  // Side straps
  g.fillStyle(0xc49020, 0.7);
  g.fillRect(7, 4, 3, CHEST_H - 6);
  g.fillRect(CHEST_W - 10, 4, 3, CHEST_H - 6);

  // Lock body
  g.fillStyle(0xd4a028, 1);
  g.fillRoundedRect(cx - 4, 15, 8, 7, 2);

  // Lock shackle
  g.lineStyle(2, 0xf0c040, 1);
  g.beginPath();
  g.arc(cx, 15, 3, Math.PI, 0);
  g.strokePath();

  // Lock keyhole
  g.fillStyle(0x3a2008, 1);
  g.fillCircle(cx, 17.5, 1.5);
  g.fillRect(cx - 0.75, 17.5, 1.5, 3);

  // Corner rivets
  g.fillStyle(0xf0c040, 1);
  g.fillCircle(4, 16, 1.8);
  g.fillCircle(CHEST_W - 4, 16, 1.8);
  g.fillCircle(4, CHEST_H - 4, 1.8);
  g.fillCircle(CHEST_W - 4, CHEST_H - 4, 1.8);

  // Outline
  g.lineStyle(1.5, 0x3a2008, 0.9);
  g.strokeRoundedRect(2, 4, CHEST_W - 4, 11, { tl: 5, tr: 5, bl: 0, br: 0 });
  g.strokeRect(2, 14, CHEST_W - 4, CHEST_H - 16);

  g.generateTexture(CHEST_TEXTURE, CHEST_W, CHEST_H);
  g.destroy();
};

/**
 * A pooled Chest that sits at its spawn position until the player walks
 * into it. On `open()` a brief scale-flash-fade tween plays, then the
 * completion callback fires so the caller can roll loot and release
 * the entity back to the pool.
 *
 * Physics body is immovable and immediately disabled in `open()` so the
 * overlap fires at most once.
 */
export class Chest implements Poolable {
  readonly sprite: Phaser.Physics.Arcade.Sprite;
  alive = false;
  isOpen = false;

  constructor(scene: Phaser.Scene) {
    ensureChestTexture(scene);

    const sprite = scene.physics.add.sprite(0, 0, CHEST_TEXTURE);
    sprite.setDepth(5);
    sprite.setActive(false);
    sprite.setVisible(false);

    const body = sprite.body as Phaser.Physics.Arcade.Body;
    body.setSize(CHEST_W - 4, CHEST_H - 4);
    body.setAllowGravity(false);
    body.setImmovable(true);
    body.enable = false;

    sprite.setDataEnabled();
    sprite.setData("entity", this);
    this.sprite = sprite;
  }

  spawn(x: number, y: number): void {
    this.alive = true;
    this.isOpen = false;
    const sprite = this.sprite;
    sprite.setPosition(x, y);
    sprite.setActive(true);
    sprite.setVisible(true);
    sprite.setAlpha(1);
    sprite.setScale(1);
    sprite.clearTint();

    const body = sprite.body as Phaser.Physics.Arcade.Body;
    body.enable = true;
  }

  /**
   * Plays the open animation, disables the physics body so the overlap
   * can't fire again, then calls `onComplete` after the tween finishes.
   * Callers should roll loot and release the chest inside `onComplete`.
   */
  open(onComplete: () => void): void {
    if (this.isOpen) return;
    this.isOpen = true;

    const body = this.sprite.body as Phaser.Physics.Arcade.Body;
    body.enable = false;

    this.sprite.scene.tweens.add({
      targets: this.sprite,
      scaleX: 1.6,
      scaleY: 1.6,
      alpha: 0,
      duration: 380,
      ease: "Cubic.Out",
      onComplete: () => onComplete(),
    });
  }

  reset(): void {
    this.alive = false;
    this.isOpen = false;
    const sprite = this.sprite;
    sprite.setActive(false);
    sprite.setVisible(false);
    sprite.setAlpha(1);
    sprite.setScale(1);
    sprite.clearTint();
    const body = sprite.body as Phaser.Physics.Arcade.Body | undefined;
    if (body) body.enable = false;
  }
}
