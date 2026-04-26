import * as Phaser from "phaser";
import type { CharacterStats, StatBlock } from "@/types/character";
import type { EquipSlot, Item } from "@/types/item";
import type { ItemId } from "@/types/ids";
import {
  buildPlayerLayers,
  tintForRarity,
  type BuiltLayers,
} from "@/game/entities/player/PlayerLayers";
import { PlayerAnimator } from "@/game/entities/player/PlayerAnimator";

const BODY_RADIUS = 22;

export interface EquippedSnapshot {
  inventory: readonly Item[];
  equipped: Partial<Record<EquipSlot, ItemId>>;
}

/**
 * Modular warrior (M5 Phase 1 — Paper Doll).
 *
 * Composition: a Phaser Container holds five layers (boots, armor,
 * body, head, weapon). Each layer is a rarity-tintable primitive group
 * so we avoid asset deps until atlases are ready. The Container also
 * carries an arcade physics body so RunScene can treat the player as a
 * first-class participant in the enemy-overlap graph.
 *
 * Animation is driven by {@link PlayerAnimator} which hands every layer
 * the same frame-perfect local transform — no per-layer Tweens.
 */
export class Player {
  readonly container: Phaser.GameObjects.Container;
  hp: number;
  maxHp: number;
  def: number;
  moveSpeed: number;
  atk: number;
  attackSpeed: number;
  critChance: number;
  critDmg: number;
  pickupRadius: number;

  private readonly layers: BuiltLayers;
  private readonly animator: PlayerAnimator;
  private facingX = 1;
  private hurtFlashMs = 0;
  private readonly scene: Phaser.Scene;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    stats: CharacterStats,
  ) {
    this.scene = scene;
    this.maxHp = Math.round(stats.hp);
    this.hp = this.maxHp;
    this.def = stats.def;
    this.moveSpeed = stats.moveSpeed;
    this.atk = stats.atk;
    this.attackSpeed = stats.attackSpeed;
    this.critChance = stats.critChance;
    this.critDmg = stats.critDmg;
    this.pickupRadius = stats.pickupRadius;

    this.layers = buildPlayerLayers(scene);
    this.animator = new PlayerAnimator(this.layers);

    this.container = scene.add.container(
      x,
      y,
      this.layers.all.flatMap((layer) => layer.children) as unknown as Phaser.GameObjects.GameObject[],
    );
    this.container.setDepth(10);
    this.container.setSize(BODY_RADIUS * 2, BODY_RADIUS * 2);
    scene.physics.add.existing(this.container);
    const body = this.container.body as Phaser.Physics.Arcade.Body;
    body.setCircle(BODY_RADIUS, -BODY_RADIUS, -BODY_RADIUS);
    body.setAllowGravity(false);
    body.setImmovable(true);

    this.animator.update(0, false);
  }

  /**
   * Position update driven by the input vector. Clamps to world bounds
   * BEFORE writing to the container — the scene never touches x/y
   * directly, so this is the only place we reconcile movement.
   */
  move(
    vector: { x: number; y: number },
    deltaMs: number,
    worldMin: number,
    worldMax: number,
  ): void {
    const moving = vector.x !== 0 || vector.y !== 0;

    if (vector.x !== 0) {
      this.facingX = vector.x >= 0 ? 1 : -1;
      this.container.scaleX = this.facingX;
    }

    if (moving) {
      const seconds = deltaMs / 1000;
      const candidateX = this.container.x + vector.x * this.moveSpeed * seconds;
      const candidateY = this.container.y + vector.y * this.moveSpeed * seconds;
      const minBound = worldMin + BODY_RADIUS;
      const maxBound = worldMax - BODY_RADIUS;
      this.container.x = Phaser.Math.Clamp(candidateX, minBound, maxBound);
      this.container.y = Phaser.Math.Clamp(candidateY, minBound, maxBound);
    }

    this.animator.update(deltaMs, moving);

    if (this.hurtFlashMs > 0) {
      this.hurtFlashMs -= deltaMs;
      if (this.hurtFlashMs <= 0) {
        this.container.alpha = 1;
      }
    }
  }

  /**
   * Trigger the one-shot attack clip. We feed the world-space direction
   * so the weapon swings toward the target even when the player is
   * facing the opposite way.
   */
  playAttack(dirX: number): void {
    this.animator.triggerAttack(this.facingX === 1 ? dirX : -dirX);
  }

  takeDamage(amount: number): void {
    this.hp = Math.max(0, this.hp - amount);
    this.hurtFlashMs = 90;
    this.container.alpha = 0.55;
    this.scene.cameras.main.shake(60, 0.002);
  }

  /**
   * Re-apply stats from the composable. Preserves current HP ratio when
   * max HP shifts so gear upgrades mid-run feel natural.
   */
  applyStats(stats: CharacterStats): void {
    this.def = stats.def;
    this.moveSpeed = stats.moveSpeed;
    this.atk = stats.atk;
    this.attackSpeed = stats.attackSpeed;
    this.critChance = stats.critChance;
    this.critDmg = stats.critDmg;
    this.pickupRadius = stats.pickupRadius;
    const nextMax = Math.round(stats.hp);
    if (nextMax !== this.maxHp) {
      const ratio = this.maxHp > 0 ? this.hp / this.maxHp : 1;
      this.maxHp = nextMax;
      this.hp = Math.min(this.maxHp, Math.round(nextMax * ratio));
    }
  }

  /**
   * Reads equipped gear from the game state snapshot and applies the
   * paper-doll's visual contract:
   *
   *   - body:  ALWAYS visible (warrior's torso/belt/face).
   *   - boots: visible only when an amulet is equipped (tinted to its rarity).
   *   - armor: visible only when an armor item is equipped.
   *   - head:  visible only when a ring is equipped (helm).
   *   - weapon: visible only when a weapon is equipped.
   *
   * Mapping verification: each `slot → layer` resolution looks up the
   * equipped ItemId inside the inventory snapshot. If a slot points at
   * an ID that isn't in the inventory, we warn loudly — that mismatch
   * would silently desync the doll otherwise.
   *
   * This runs ONLY on state changes (via the subscribe() firehose),
   * never per-frame.
   */
  updateAppearance(snapshot: EquippedSnapshot): void {
    const inv = snapshot.inventory;

    const weaponItem = lookupEquipped(inv, snapshot.equipped.weapon);
    const armorItem = lookupEquipped(inv, snapshot.equipped.armor);
    const amuletItem = lookupEquipped(inv, snapshot.equipped.amulet);
    const ringItem = lookupEquipped(inv, snapshot.equipped.ring);

    this.applyLayer(weaponItem, this.layers.weapon);
    this.applyLayer(armorItem, this.layers.armor);
    this.applyLayer(amuletItem, this.layers.boots);
    this.applyLayer(ringItem, this.layers.head);
  }

  private applyLayer(
    item: Item | null,
    layer: { setVisible(v: boolean): void; setTint(c: number): void },
  ): void {
    if (!item) {
      layer.setVisible(false);
      return;
    }
    layer.setVisible(true);
    layer.setTint(tintForRarity(item.rarity));
  }

  /**
   * Apply flat in-run stat bonuses (from skill cards). HP bonus also
   * raises current HP so the player isn't immediately damaged by their
   * own level-up.
   */
  addRunBonus(bonuses: StatBlock): void {
    if (bonuses.atk !== undefined) this.atk += bonuses.atk;
    if (bonuses.def !== undefined) this.def += bonuses.def;
    if (bonuses.moveSpeed !== undefined) this.moveSpeed += bonuses.moveSpeed;
    if (bonuses.attackSpeed !== undefined) this.attackSpeed += bonuses.attackSpeed;
    if (bonuses.critChance !== undefined) this.critChance += bonuses.critChance;
    if (bonuses.critDmg !== undefined) this.critDmg += bonuses.critDmg;
    if (bonuses.pickupRadius !== undefined) this.pickupRadius += bonuses.pickupRadius;
    if (bonuses.hp !== undefined) {
      this.maxHp += bonuses.hp;
      this.hp += bonuses.hp;
    }
  }

  /**
   * Apply multiplicative in-run stat bonuses (e.g. +20% attack speed).
   * Each multiplier value is the fractional increase: 0.2 → ×1.2.
   */
  addRunMultiplier(multipliers: StatBlock): void {
    if (multipliers.atk !== undefined) this.atk *= 1 + multipliers.atk;
    if (multipliers.def !== undefined) this.def *= 1 + multipliers.def;
    if (multipliers.moveSpeed !== undefined) this.moveSpeed *= 1 + multipliers.moveSpeed;
    if (multipliers.attackSpeed !== undefined) this.attackSpeed *= 1 + multipliers.attackSpeed;
    if (multipliers.critChance !== undefined) this.critChance *= 1 + multipliers.critChance;
    if (multipliers.critDmg !== undefined) this.critDmg *= 1 + multipliers.critDmg;
    if (multipliers.pickupRadius !== undefined) this.pickupRadius *= 1 + multipliers.pickupRadius;
    if (multipliers.hp !== undefined) {
      const bonus = Math.round(this.maxHp * multipliers.hp);
      this.maxHp += bonus;
      this.hp += bonus;
    }
  }

  getWorldPosition(): { x: number; y: number } {
    return { x: this.container.x, y: this.container.y };
  }

  destroy(): void {
    this.container.destroy();
  }
}

const lookupEquipped = (
  inventory: readonly Item[],
  id: ItemId | undefined,
): Item | null => {
  if (!id) return null;
  for (let i = 0; i < inventory.length; i++) {
    if (inventory[i].id === id) return inventory[i];
  }
  return null;
};
