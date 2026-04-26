import * as Phaser from "phaser";
import type { Rarity } from "@/types/item";

/**
 * Paper-doll layer kit. Each slot owns its own scene GameObjects and
 * exposes a single `applyTransform(local)` so the Player can drive every
 * layer from one animation clock — the guarantee the M5 brief calls for:
 * "Ensure all layers play 'Walk'/'Idle'/'Attack' in perfect sync."
 *
 * We intentionally stay at placeholder primitives (rectangles/polygons)
 * and use rarity-driven tint so a swap to real atlases later means
 * replacing the texture, not the animation contract.
 */

export type LayerKind = "boots" | "armor" | "body" | "head" | "weapon";

export interface LayerLocal {
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
}

/**
 * Anchor describing where (and how big) an additive glow sprite sits relative
 * to the layer's pivot. Only equipment-bearing layers (armor, weapon) have a
 * non-null anchor — body/boots/head are either always-on or jewelry-driven and
 * therefore explicitly excluded from the enhancement glow system (M14).
 */
export interface GlowAnchor {
  x: number;
  y: number;
  /** Multiplier applied to the 64×64 `glow_mask` texture (≈ visual diameter / 64). */
  baseScale: number;
}

/**
 * Iron/leather fallback palette when a slot is empty. Rarity → color
 * mapping follows the rarity palette; unequipped uses iron grey per the
 * brief ("Grey for Iron").
 */
const RARITY_TINT: Record<Rarity, number> = {
  common: 0xb5a992,
  uncommon: 0x6ea74a,
  rare: 0x5b92c4,
  epic: 0xa876d8,
  legendary: 0xe8a23a,
};

const IRON_TINT = 0x7c7f85;
const LEATHER_TINT = 0x5a3a1e;
const FLESH_TINT = 0xd9a47a;
const TUNIC_TINT = 0x8a1c1c;

export const tintForRarity = (rarity: Rarity | null): number =>
  rarity ? RARITY_TINT[rarity] : IRON_TINT;

/**
 * A single paper-doll layer: one or more child GameObjects rendered at
 * a fixed rest-pose offset, with the entire subtree nudged by whatever
 * the animation clock hands it each frame.
 *
 * `setVisible(false)` toggles every owned child off — used by the
 * Player to dramatically *hide* an unequipped slot (e.g. no weapon →
 * empty hands), making gear changes unmistakable.
 *
 * `attachGlowSprite(sprite)` registers an externally-owned glow sprite so
 * `applyTransform` keeps it in sync with walk-bob / attack-swing motion.
 * Pass `null` to detach. The Player owns the sprite's lifecycle.
 */
export interface PlayerLayer {
  readonly kind: LayerKind;
  readonly children: Phaser.GameObjects.GameObject[];
  readonly restX: number;
  readonly restY: number;
  readonly restRotation: number;
  /** Where the additive glow sprite sits relative to the layer pivot, or `null` if this layer never glows. */
  readonly glowAnchor: GlowAnchor | null;
  applyTransform(local: LayerLocal): void;
  setTint(color: number): void;
  setVisible(visible: boolean): void;
  attachGlowSprite(sprite: Phaser.GameObjects.Sprite | null): void;
}

const asDisplayObject = (
  obj: Phaser.GameObjects.GameObject,
): Phaser.GameObjects.Components.Transform &
  Phaser.GameObjects.Components.Visible => {
  return obj as unknown as Phaser.GameObjects.Components.Transform &
    Phaser.GameObjects.Components.Visible;
};

const setFill = (
  obj: Phaser.GameObjects.GameObject,
  color: number,
): void => {
  const shape = obj as unknown as { fillColor?: number };
  if (typeof shape.fillColor === "number") {
    shape.fillColor = color;
  }
};

const makeLayer = (
  kind: LayerKind,
  restX: number,
  restY: number,
  restRotation: number,
  children: Phaser.GameObjects.GameObject[],
  tintTargets: Phaser.GameObjects.GameObject[],
  glowAnchor: GlowAnchor | null,
): PlayerLayer => {
  // Captured in the closure so applyTransform can keep the glow sprite
  // glued to the layer (matters most during the weapon-attack swing).
  let glowSprite: Phaser.GameObjects.Sprite | null = null;

  return {
    kind,
    children,
    restX,
    restY,
    restRotation,
    glowAnchor,
    applyTransform(local) {
      for (let i = 0; i < children.length; i++) {
        const child = asDisplayObject(children[i]);
        const baseX = (child as unknown as { __baseX: number }).__baseX;
        const baseY = (child as unknown as { __baseY: number }).__baseY;
        const baseRot = (child as unknown as { __baseRot: number }).__baseRot;
        child.x = baseX + restX + local.x;
        child.y = baseY + restY + local.y;
        (child as unknown as { rotation: number }).rotation =
          baseRot + restRotation + local.rotation;
      }

      if (glowSprite && glowSprite.active && glowAnchor) {
        const sprite = asDisplayObject(glowSprite);
        sprite.x = glowAnchor.x + restX + local.x;
        sprite.y = glowAnchor.y + restY + local.y;
      }
    },
    setTint(color) {
      for (const target of tintTargets) setFill(target, color);
    },
    setVisible(visible) {
      for (let i = 0; i < children.length; i++) {
        asDisplayObject(children[i]).visible = visible;
      }
    },
    attachGlowSprite(sprite) {
      glowSprite = sprite;
    },
  };
};

const pinBase = (
  obj: Phaser.GameObjects.GameObject,
  x: number,
  y: number,
  rot = 0,
): Phaser.GameObjects.GameObject => {
  (obj as unknown as { __baseX: number }).__baseX = x;
  (obj as unknown as { __baseY: number }).__baseY = y;
  (obj as unknown as { __baseRot: number }).__baseRot = rot;
  return obj;
};

export interface BuiltLayers {
  boots: PlayerLayer;
  armor: PlayerLayer;
  body: PlayerLayer;
  head: PlayerLayer;
  weapon: PlayerLayer;
  all: PlayerLayer[];
}

/**
 * Construct all five paper-doll layers and return them in render order.
 * The caller wraps `all` in a Container so camera/world transforms only
 * have to touch a single parent.
 *
 * Rest-pose coordinates are expressed in local container space: origin
 * sits at the player's pivot (ground contact midpoint).
 *
 * Glow anchors (M14): only `armor` and `weapon` get one. Anchor coords are
 * the geometric center of the equipment cluster; `baseScale` sizes the 64×64
 * glow_mask to wrap the silhouette with a soft bleed.
 */
export const buildPlayerLayers = (scene: Phaser.Scene): BuiltLayers => {
  const bootsLeft = pinBase(
    scene.add.rectangle(0, 0, 8, 6, IRON_TINT).setStrokeStyle(1, 0x2b2b2b),
    -5,
    18,
  );
  const bootsRight = pinBase(
    scene.add.rectangle(0, 0, 8, 6, IRON_TINT).setStrokeStyle(1, 0x2b2b2b),
    5,
    18,
  );
  const boots = makeLayer(
    "boots",
    0,
    0,
    0,
    [bootsLeft, bootsRight],
    [bootsLeft, bootsRight],
    null,
  );

  const bodyTorso = pinBase(
    scene.add.rectangle(0, 0, 22, 26, TUNIC_TINT).setStrokeStyle(1, 0x2b0e0e),
    0,
    2,
  );
  const bodyBelt = pinBase(
    scene.add.rectangle(0, 0, 24, 3, LEATHER_TINT),
    0,
    13,
  );
  const bodyFace = pinBase(
    scene.add.circle(0, 0, 8, FLESH_TINT).setStrokeStyle(1, 0x2b0e0e),
    0,
    -14,
  );
  const body = makeLayer(
    "body",
    0,
    0,
    0,
    [bodyTorso, bodyBelt, bodyFace],
    [bodyTorso],
    null,
  );

  const armorChest = pinBase(
    scene.add.rectangle(0, 0, 20, 14, IRON_TINT).setStrokeStyle(1, 0x1a1a1a),
    0,
    -2,
  );
  const armorPauldronL = pinBase(
    scene.add
      .polygon(0, 0, [-6, -3, 6, -3, 4, 3, -4, 3], IRON_TINT)
      .setStrokeStyle(1, 0x1a1a1a),
    -10,
    -6,
  );
  const armorPauldronR = pinBase(
    scene.add
      .polygon(0, 0, [-6, -3, 6, -3, 4, 3, -4, 3], IRON_TINT)
      .setStrokeStyle(1, 0x1a1a1a),
    10,
    -6,
  );
  const armor = makeLayer(
    "armor",
    0,
    0,
    0,
    [armorChest, armorPauldronL, armorPauldronR],
    [armorChest, armorPauldronL, armorPauldronR],
    { x: 0, y: -2, baseScale: 0.85 },
  );

  const headHelm = pinBase(
    scene.add
      .polygon(0, 0, [-8, 2, 8, 2, 6, -6, -6, -6], IRON_TINT)
      .setStrokeStyle(1, 0x1a1a1a),
    0,
    -18,
  );
  const head = makeLayer("head", 0, 0, 0, [headHelm], [headHelm], null);

  const weaponHilt = pinBase(
    scene.add.rectangle(0, 0, 3, 8, LEATHER_TINT),
    14,
    4,
  );
  const weaponGuard = pinBase(
    scene.add.rectangle(0, 0, 10, 2, 0xe8dfbc),
    14,
    0,
  );
  const weaponBlade = pinBase(
    scene.add
      .rectangle(0, 0, 3, 20, IRON_TINT)
      .setStrokeStyle(1, 0xf5f0e0),
    14,
    -10,
  );
  const weapon = makeLayer(
    "weapon",
    0,
    0,
    0,
    [weaponHilt, weaponGuard, weaponBlade],
    [weaponBlade],
    { x: 14, y: -6, baseScale: 0.75 },
  );

  const all: PlayerLayer[] = [boots, body, armor, head, weapon];
  return { boots, armor, body, head, weapon, all };
};
