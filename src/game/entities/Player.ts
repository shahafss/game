import * as Phaser from "phaser";
import type { CharacterStats, StatBlock } from "@/types/character";
import type { EquipSlot, Item } from "@/types/item";
import type { ItemId } from "@/types/ids";
import {
  buildPlayerLayers,
  tintForRarity,
  type BuiltLayers,
  type PlayerLayer,
} from "@/game/entities/player/PlayerLayers";
import { PlayerAnimator } from "@/game/entities/player/PlayerAnimator";
import { getGlowConfig, getGlowTierKey, type GlowTierKey } from "@/styles/tokens";

/**
 * Slot whose enhancement level participates in the glow system.
 * Jewelry (ring, amulet) is intentionally excluded — see `updateAppearance`.
 */
type GlowSlot = "weapon" | "armor";

/**
 * Per-tier pulse ranges for the additive aura sprite.
 *  - `scaleMul`  → end-of-pulse multiplier on the layer's `baseScale`.
 *  - `alphaMin`  → starting alpha (also the trough of the pulse).
 *  - `alphaMax`  → end-of-pulse alpha.
 *  - `duration`  → ms for one half of the yoyo (lower = faster pulse).
 *
 * Pulse intensity and frequency both ramp up with tier so a +10 weapon feels
 * dramatically more "alive" than a +1 one.
 */
const GLOW_PULSE: Record<GlowTierKey, { scaleMul: number; alphaMin: number; alphaMax: number; duration: number } | null> = {
  none:  null,
  tier1: { scaleMul: 1.10, alphaMin: 0.50, alphaMax: 0.70, duration: 1100 },
  tier2: { scaleMul: 1.15, alphaMin: 0.55, alphaMax: 0.78, duration: 850  },
  tier3: { scaleMul: 1.20, alphaMin: 0.60, alphaMax: 0.86, duration: 650  },
  tier4: { scaleMul: 1.30, alphaMin: 0.65, alphaMax: 0.95, duration: 480  },
};

const GLOW_TEXTURE_KEY = "glow_mask";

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

  /**
   * Dirty-check key: encodes equipped weapon + armor IDs and their levels.
   * `updateAppearance` early-exits when the key is unchanged so the glow
   * sprite/tween churn is never triggered by no-op equipment refreshes.
   *
   * Format: `w:<id>:<level>|a:<id>:<level>` (or `w:-` / `a:-` when empty).
   */
  private lastGlowKey = "";
  /** Active additive aura sprite per slot. Destroyed before each re-application. */
  private readonly glowSprites = new Map<GlowSlot, Phaser.GameObjects.Sprite>();
  /** Active pulse tween per slot. Stopped + removed before each re-application. */
  private readonly glowTweens = new Map<GlowSlot, Phaser.Tweens.Tween>();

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
   *   - body:   ALWAYS visible (warrior's torso/belt/face).
   *   - boots:  visible only when an amulet is equipped (tinted to its rarity).
   *   - armor:  visible only when an armor item is equipped.
   *   - head:   visible only when a ring is equipped (helm).
   *   - weapon: visible only when a weapon is equipped.
   *
   * Glow rules (M14):
   *   - Only `weapon` and `armor` slots receive enhancement glows.
   *   - Ring and amulet are **jewelry** — explicitly excluded from glow.
   *   - Dirty-check via `lastGlowKey` prevents redundant sprite/tween churn;
   *     visibility / tint writes are always performed (they are cheap).
   *
   * This runs ONLY on state changes (via the subscribe() firehose),
   * never per-frame.
   */
  updateAppearance(snapshot: EquippedSnapshot): void {
    const inv = snapshot.inventory;

    const weaponItem = lookupEquipped(inv, snapshot.equipped.weapon);
    const armorItem  = lookupEquipped(inv, snapshot.equipped.armor);
    const amuletItem = lookupEquipped(inv, snapshot.equipped.amulet);
    const ringItem   = lookupEquipped(inv, snapshot.equipped.ring);

    // ── Visibility + tint (cheap property writes — always run) ───────────
    this.applyLayer(weaponItem, this.layers.weapon);
    this.applyLayer(armorItem,  this.layers.armor);
    this.applyLayer(amuletItem, this.layers.boots);
    this.applyLayer(ringItem,   this.layers.head);

    // ── Dirty check (sprite/tween churn — only when equipment/levels change) ─
    // Key encodes weapon + armor IDs and levels; ring/amulet are excluded
    // because jewelry never receives a glow regardless of their enhancement level.
    const glowKey = buildGlowKey(weaponItem, armorItem);
    if (glowKey === this.lastGlowKey) return;
    this.lastGlowKey = glowKey;

    // ── Apply pulsing additive aura to weapon + armor only ───────────────
    this.applyGlowWithPulse("weapon", this.layers.weapon, weaponItem);
    this.applyGlowWithPulse("armor",  this.layers.armor,  armorItem);
  }

  /**
   * Mounts a single additive aura sprite (pre-baked `glow_mask` texture) into
   * the player container, positioned behind the layer's equipment children,
   * tinted by the level's tier color, and pulsed by a single yoyo tween whose
   * scale + alpha range scale with the enhancement tier.
   *
   * Replaces the prior `postFX.addGlow` shader path which cost ~1ms/object/frame
   * and dropped FPS from 120 → 30 in heavy combat. The pre-baked sprite is
   * essentially free on the GPU (one tinted, additively-blended quad).
   *
   * Lifecycle: any previously active sprite + tween for the slot is stopped and
   * destroyed before a new one is created — prevents tween/object leaks across
   * gear swaps or enhancement level-ups.
   *
   * Ring and amulet are **never** passed here (see `updateAppearance`).
   */
  private applyGlowWithPulse(
    slot: GlowSlot,
    layer: PlayerLayer,
    item: Item | null,
  ): void {
    this.tearDownGlow(slot, layer);

    if (!item || item.level <= 0) return;

    const anchor = layer.glowAnchor;
    if (!anchor) return;

    const tierKey = getGlowTierKey(item.level);
    if (tierKey === "none") return;

    const cfg = getGlowConfig(item.level);

    // ── Build the additive aura sprite ───────────────────────────────────
    const sprite = this.scene.add.sprite(anchor.x, anchor.y, GLOW_TEXTURE_KEY);
    sprite.setBlendMode(Phaser.BlendModes.ADD);
    sprite.setTint(cfg.phaserColor);
    sprite.setScale(anchor.baseScale);
    sprite.setAlpha(GLOW_PULSE[tierKey]?.alphaMin ?? 0.6);

    // Insert into the player container immediately BEFORE the layer's first
    // child so the aura renders behind the equipment silhouette (Phaser
    // containers render in insertion order).
    const firstChild = layer.children[0];
    const insertIdx = firstChild ? this.container.getIndex(firstChild) : -1;
    if (insertIdx >= 0) {
      this.container.addAt(sprite, insertIdx);
    } else {
      this.container.add(sprite);
    }

    // Hand the sprite to the layer so applyTransform keeps it glued during
    // walk-bob and weapon-attack swings.
    layer.attachGlowSprite(sprite);
    this.glowSprites.set(slot, sprite);

    // ── Pulse: single tween animates scale + alpha together ──────────────
    const pulse = GLOW_PULSE[tierKey];
    if (!pulse) return;

    const tween = this.scene.tweens.add({
      targets:  sprite,
      scale:    anchor.baseScale * pulse.scaleMul,
      alpha:    pulse.alphaMax,
      duration: pulse.duration,
      ease:     "Sine.InOut",
      yoyo:     true,
      repeat:   -1,
    });
    this.glowTweens.set(slot, tween);
  }

  /**
   * Stops the slot's pulse tween, destroys its aura sprite, and detaches it
   * from the layer. Safe to call when nothing is currently active.
   */
  private tearDownGlow(slot: GlowSlot, layer: PlayerLayer): void {
    const prevTween = this.glowTweens.get(slot);
    if (prevTween) {
      prevTween.stop();
      prevTween.remove();
      this.glowTweens.delete(slot);
    }

    const prevSprite = this.glowSprites.get(slot);
    if (prevSprite) {
      layer.attachGlowSprite(null);
      prevSprite.destroy();
      this.glowSprites.delete(slot);
    }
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
    // Stop all glow tweens + destroy aura sprites before container teardown
    // to prevent dangling tween updates against released GameObjects.
    for (const tw of this.glowTweens.values()) {
      tw.stop();
      tw.remove();
    }
    this.glowTweens.clear();

    for (const sprite of this.glowSprites.values()) {
      sprite.destroy();
    }
    this.glowSprites.clear();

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

/**
 * Builds a compact string key that uniquely encodes the weapon + armor
 * equipment state (IDs + levels). Used by the dirty-check in
 * `updateAppearance` to skip redundant sprite/tween churn.
 * Ring and amulet are intentionally excluded — they never contribute glows.
 *
 * Format: `w:<id>:<level>|a:<id>:<level>` (e.g. `w:sword_1:10|a:plate_1:8`).
 */
const buildGlowKey = (weapon: Item | null, armor: Item | null): string => {
  const w = weapon ? `w:${weapon.id}:${weapon.level}` : "w:-";
  const a = armor  ? `a:${armor.id}:${armor.level}`   : "a:-";
  return `${w}|${a}`;
};
