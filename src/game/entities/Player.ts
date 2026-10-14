import * as Phaser from "phaser"
import type { CharacterStats, StatBlock } from "@/types/character"
import type { EquipSlot, Item, WeaponType } from "@/types/item"
import type { ItemId } from "@/types/ids"
import {
  buildPlayerLayers,
  tintForRarity,
  type BuiltLayers,
  type PlayerLayer,
} from "@/game/entities/player/PlayerLayers"
import { PlayerAnimator } from "@/game/entities/player/PlayerAnimator"
import { getGlowConfig, getGlowTierKey, type GlowTierKey } from "@/styles/tokens"

/**
 * Slot whose enhancement level participates in the glow system.
 * Jewelry (ring, amulet) is intentionally excluded — see `updateAppearance`.
 * Weapon slot was removed along with the procedural weapon layer; the PNG
 * sprite handles its own visual, so only armor participates here.
 */
type GlowSlot = "armor"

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
const GLOW_PULSE: Record<
  GlowTierKey,
  { scaleMul: number; alphaMin: number; alphaMax: number; duration: number } | null
> = {
  none: null,
  tier1: { scaleMul: 1.1, alphaMin: 0.5, alphaMax: 0.7, duration: 1100 },
  tier2: { scaleMul: 1.15, alphaMin: 0.55, alphaMax: 0.78, duration: 850 },
  tier3: { scaleMul: 1.2, alphaMin: 0.6, alphaMax: 0.86, duration: 650 },
  tier4: { scaleMul: 1.3, alphaMin: 0.65, alphaMax: 0.95, duration: 480 },
}

const GLOW_TEXTURE_KEY = "glow_mask"

// Tight torso-only hitbox — the player should not take damage from enemies
// grazing their visual "edge".  13 px ≈ the warrior's chest/belt region.
const BODY_RADIUS = 13

/**
 * Maps the WeaponType discriminator to the Phaser texture key loaded in
 * RunScene.preload. Unmapped types ("none") render no sprite — the slot is
 * either empty or a fallback fist attack.
 */
const WEAPON_TYPE_TEXTURE: Partial<Record<WeaponType, string>> = {
  sword: "wpn_sword",
  bow: "wpn_bow",
  staff: "wpn_staff",
}

/** Local-container offset placing the weapon at the warrior's right-hand grip. */
const WEAPON_HAND_X = 16
const WEAPON_HAND_Y = -6
/**
 * PNGs are 256×256 icon assets. 0.3 → ~77px which is ~1.75× the player body
 * height (44px), giving a clearly visible held-weapon silhouette without
 * dwarfing the character. Tune downward if it feels too large in practice.
 */
const WEAPON_SPRITE_SCALE = 0.3
/** Subtle breathing range — keeps the weapon "alive" without distracting from combat. */
const WEAPON_SWAY_Y_DELTA = 1.6
const WEAPON_SWAY_ROT = 0.07
const WEAPON_SWAY_DURATION_MS = 1400

export interface EquippedSnapshot {
  inventory: readonly Item[]
  equipped: Partial<Record<EquipSlot, ItemId>>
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
  readonly container: Phaser.GameObjects.Container
  /** Hero archetype ("warrior" | "mage" | "archer"). Used for synergy lookups. */
  readonly heroId: string
  hp: number
  maxHp: number
  def: number
  moveSpeed: number
  atk: number
  attackSpeed: number
  critChance: number
  critDmg: number
  pickupRadius: number

  private readonly layers: BuiltLayers
  private readonly animator: PlayerAnimator
  private facingX = 1
  private currentWeaponType: WeaponType | undefined = undefined
  private hurtFlashMs = 0
  private readonly scene: Phaser.Scene

  // ── Hit flash ────────────────────────────────────────────────────────────
  // Snapshot of each shape's fillColor taken at flash-start so we can
  // restore it precisely.  Only populated while a flash is in progress.
  private readonly hitFlashSnapshot = new Map<Phaser.GameObjects.GameObject, number>()
  private hitFlashTimer: Phaser.Time.TimerEvent | null = null

  /**
   * The actual paper-doll weapon visual (sword/bow/staff PNG). Sits on top of
   * the rarity-tinted weapon primitives so the player can immediately read
   * which weapon archetype they're holding. Hidden when no weapon is equipped.
   */
  readonly weaponSprite: Phaser.GameObjects.Sprite
  private weaponSwayTween: Phaser.Tweens.Tween | null = null
  /** Cached to avoid redundant setTexture calls when state pings without a real change. */
  private currentWeaponTextureKey: string | null = null

  /**
   * Dirty-check key: encodes equipped weapon + armor IDs and their levels.
   * `updateAppearance` early-exits when the key is unchanged so the glow
   * sprite/tween churn is never triggered by no-op equipment refreshes.
   *
   * Format: `w:<id>:<level>|a:<id>:<level>` (or `w:-` / `a:-` when empty).
   */
  private lastGlowKey = ""
  /** Active additive aura sprite per slot. Destroyed before each re-application. */
  private readonly glowSprites = new Map<GlowSlot, Phaser.GameObjects.Sprite>()
  /** Active pulse tween per slot. Stopped + removed before each re-application. */
  private readonly glowTweens = new Map<GlowSlot, Phaser.Tweens.Tween>()

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    stats: CharacterStats,
    heroId = "warrior"
  ) {
    this.scene = scene
    this.heroId = heroId
    this.maxHp = Math.round(stats.hp)
    this.hp = this.maxHp
    this.def = stats.def
    this.moveSpeed = stats.moveSpeed
    this.atk = stats.atk
    this.attackSpeed = stats.attackSpeed
    this.critChance = stats.critChance
    this.critDmg = stats.critDmg
    this.pickupRadius = stats.pickupRadius

    this.layers = buildPlayerLayers(scene, heroId)
    this.animator = new PlayerAnimator(scene, this.layers)

    this.container = scene.add.container(
      x,
      y,
      this.layers.all.flatMap(
        (layer) => layer.children
      ) as unknown as Phaser.GameObjects.GameObject[]
    )
    this.container.setDepth(10)
    this.container.setSize(BODY_RADIUS * 2, BODY_RADIUS * 2)
    scene.physics.add.existing(this.container)
    const body = this.container.body as Phaser.Physics.Arcade.Body
    body.setCircle(BODY_RADIUS, -BODY_RADIUS, -BODY_RADIUS)
    body.setAllowGravity(false)
    body.setImmovable(true)

    // Equipped-weapon paper-doll sprite. Appended LAST so it renders above
    // the body/armor/head primitives but below any HUD (HUD lives outside
    // this container). Container.scaleX flips it for free when facing left.
    this.weaponSprite = scene.add.sprite(WEAPON_HAND_X, WEAPON_HAND_Y, "wpn_sword")
    this.weaponSprite.setScale(WEAPON_SPRITE_SCALE)
    this.weaponSprite.setVisible(false)
    this.container.add(this.weaponSprite)

    // Subtle perpetual sway/breathing — sells the weapon as a held object
    // rather than a static decal. Tween targets the sprite's local x/y/rot
    // so it composes with container.scaleX flip without extra work.
    this.weaponSwayTween = scene.tweens.add({
      targets: this.weaponSprite,
      y: { from: WEAPON_HAND_Y, to: WEAPON_HAND_Y - WEAPON_SWAY_Y_DELTA },
      rotation: { from: -WEAPON_SWAY_ROT * 0.5, to: WEAPON_SWAY_ROT },
      duration: WEAPON_SWAY_DURATION_MS,
      ease: "Sine.InOut",
      yoyo: true,
      repeat: -1,
    })

    this.animator.initWeaponSprite(
      this.weaponSprite,
      this.weaponSwayTween,
      WEAPON_HAND_X,
      WEAPON_HAND_Y,
      WEAPON_SPRITE_SCALE
    )

    this.animator.update(0, false)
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
    worldMax: number
  ): void {
    const moving = vector.x !== 0 || vector.y !== 0

    if (vector.x !== 0) {
      this.facingX = vector.x >= 0 ? 1 : -1
      this.container.scaleX = this.facingX
    }

    if (moving) {
      const seconds = deltaMs / 1000
      const candidateX = this.container.x + vector.x * this.moveSpeed * seconds
      const candidateY = this.container.y + vector.y * this.moveSpeed * seconds
      const minBound = worldMin + BODY_RADIUS
      const maxBound = worldMax - BODY_RADIUS
      this.container.x = Phaser.Math.Clamp(candidateX, minBound, maxBound)
      this.container.y = Phaser.Math.Clamp(candidateY, minBound, maxBound)
    }

    this.animator.update(deltaMs, moving)

    if (this.hurtFlashMs > 0) {
      this.hurtFlashMs -= deltaMs
      if (this.hurtFlashMs <= 0) {
        this.container.alpha = 1
      }
    }
  }

  /** Trigger the one-shot attack clip with weapon-type-specific animation. */
  playAttack(): void {
    this.animator.triggerAttack(this.currentWeaponType)
  }

  takeDamage(amount: number): void {
    this.hp = Math.max(0, this.hp - amount)
    this.hurtFlashMs = 90
    this.container.alpha = 0.55
    this.scene.cameras.main.shake(60, 0.002)
    this.triggerHitFlash()
  }

  /**
   * Re-apply stats from the composable. Preserves current HP ratio when
   * max HP shifts so gear upgrades mid-run feel natural.
   */
  applyStats(stats: CharacterStats): void {
    this.def = stats.def
    this.moveSpeed = stats.moveSpeed
    this.atk = stats.atk
    this.attackSpeed = stats.attackSpeed
    this.critChance = stats.critChance
    this.critDmg = stats.critDmg
    this.pickupRadius = stats.pickupRadius
    const nextMax = Math.round(stats.hp)
    if (nextMax !== this.maxHp) {
      const ratio = this.maxHp > 0 ? this.hp / this.maxHp : 1
      this.maxHp = nextMax
      this.hp = Math.min(this.maxHp, Math.round(nextMax * ratio))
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
    const inv = snapshot.inventory

    const weaponItem = lookupEquipped(inv, snapshot.equipped.weapon)
    const armorItem = lookupEquipped(inv, snapshot.equipped.armor)
    const amuletItem = lookupEquipped(inv, snapshot.equipped.amulet)
    const ringItem = lookupEquipped(inv, snapshot.equipped.ring)

    // ── Visibility + tint (cheap property writes — always run) ───────────
    this.applyLayer(armorItem, this.layers.armor)
    this.applyLayer(amuletItem, this.layers.boots)
    this.applyLayer(ringItem, this.layers.head)

    // Resolve equipped weapon → PNG sprite. Weapon layer is gone; the sprite
    // is the sole weapon visual. Body/armor/head primitives are unaffected.
    this.applyWeaponSprite(weaponItem)

    // ── Dirty check — only armor participates in the glow system now ─────
    const glowKey = buildGlowKey(armorItem)
    if (glowKey === this.lastGlowKey) return
    this.lastGlowKey = glowKey

    this.applyGlowWithPulse("armor", this.layers.armor, armorItem)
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
  private applyGlowWithPulse(slot: GlowSlot, layer: PlayerLayer, item: Item | null): void {
    this.tearDownGlow(slot, layer)

    if (!item || item.level <= 0) return

    const anchor = layer.glowAnchor
    if (!anchor) return

    const tierKey = getGlowTierKey(item.level)
    if (tierKey === "none") return

    const cfg = getGlowConfig(item.level)

    // ── Build the additive aura sprite ───────────────────────────────────
    const sprite = this.scene.add.sprite(anchor.x, anchor.y, GLOW_TEXTURE_KEY)
    sprite.setBlendMode(Phaser.BlendModes.ADD)
    sprite.setTint(cfg.phaserColor)
    sprite.setScale(anchor.baseScale)
    sprite.setAlpha(GLOW_PULSE[tierKey]?.alphaMin ?? 0.6)

    // Insert into the player container immediately BEFORE the layer's first
    // child so the aura renders behind the equipment silhouette (Phaser
    // containers render in insertion order).
    const firstChild = layer.children[0]
    const insertIdx = firstChild ? this.container.getIndex(firstChild) : -1
    if (insertIdx >= 0) {
      this.container.addAt(sprite, insertIdx)
    } else {
      this.container.add(sprite)
    }

    // Hand the sprite to the layer so applyTransform keeps it glued during
    // walk-bob and weapon-attack swings.
    layer.attachGlowSprite(sprite)
    this.glowSprites.set(slot, sprite)

    // ── Pulse: single tween animates scale + alpha together ──────────────
    const pulse = GLOW_PULSE[tierKey]
    if (!pulse) return

    const tween = this.scene.tweens.add({
      targets: sprite,
      scale: anchor.baseScale * pulse.scaleMul,
      alpha: pulse.alphaMax,
      duration: pulse.duration,
      ease: "Sine.InOut",
      yoyo: true,
      repeat: -1,
    })
    this.glowTweens.set(slot, tween)
  }

  /**
   * Stops the slot's pulse tween, destroys its aura sprite, and detaches it
   * from the layer. Safe to call when nothing is currently active.
   */
  private tearDownGlow(slot: GlowSlot, layer: PlayerLayer): void {
    const prevTween = this.glowTweens.get(slot)
    if (prevTween) {
      prevTween.stop()
      prevTween.remove()
      this.glowTweens.delete(slot)
    }

    const prevSprite = this.glowSprites.get(slot)
    if (prevSprite) {
      layer.attachGlowSprite(null)
      prevSprite.destroy()
      this.glowSprites.delete(slot)
    }
  }

  /**
   * Resolves the equipped weapon's WeaponType → texture key and shows/hides
   * the PNG sprite. Weapon primitives no longer exist — this sprite is the
   * only weapon visual.
   */
  private applyWeaponSprite(item: Item | null): void {
    const textureKey = item?.weaponType ? (WEAPON_TYPE_TEXTURE[item.weaponType] ?? null) : null

    if (textureKey === null) {
      this.weaponSprite.setVisible(false)
      this.currentWeaponTextureKey = null
      this.currentWeaponType = undefined
      return
    }

    if (this.currentWeaponTextureKey !== textureKey) {
      this.weaponSprite.setTexture(textureKey)
      this.currentWeaponTextureKey = textureKey
      this.currentWeaponType = item?.weaponType
      console.log(`[PaperDoll] hero=${this.heroId} texture=${textureKey}`)
    }
    this.weaponSprite.setAlpha(1).setVisible(true)
  }

  private applyLayer(
    item: Item | null,
    layer: { setVisible(v: boolean): void; setTint(c: number): void }
  ): void {
    if (!item) {
      layer.setVisible(false)
      return
    }
    layer.setVisible(true)
    layer.setTint(tintForRarity(item.rarity))
  }

  /**
   * Apply flat in-run stat bonuses (from skill cards). HP bonus also
   * raises current HP so the player isn't immediately damaged by their
   * own level-up.
   */
  addRunBonus(bonuses: StatBlock): void {
    if (bonuses.atk !== undefined) this.atk += bonuses.atk
    if (bonuses.def !== undefined) this.def += bonuses.def
    if (bonuses.moveSpeed !== undefined) this.moveSpeed += bonuses.moveSpeed
    if (bonuses.attackSpeed !== undefined) this.attackSpeed += bonuses.attackSpeed
    if (bonuses.critChance !== undefined) this.critChance += bonuses.critChance
    if (bonuses.critDmg !== undefined) this.critDmg += bonuses.critDmg
    if (bonuses.pickupRadius !== undefined) this.pickupRadius += bonuses.pickupRadius
    if (bonuses.hp !== undefined) {
      this.maxHp += bonuses.hp
      this.hp += bonuses.hp
    }
  }

  /**
   * Apply multiplicative in-run stat bonuses (e.g. +20% attack speed).
   * Each multiplier value is the fractional increase: 0.2 → ×1.2.
   */
  addRunMultiplier(multipliers: StatBlock): void {
    if (multipliers.atk !== undefined) this.atk *= 1 + multipliers.atk
    if (multipliers.def !== undefined) this.def *= 1 + multipliers.def
    if (multipliers.moveSpeed !== undefined) this.moveSpeed *= 1 + multipliers.moveSpeed
    if (multipliers.attackSpeed !== undefined) this.attackSpeed *= 1 + multipliers.attackSpeed
    if (multipliers.critChance !== undefined) this.critChance *= 1 + multipliers.critChance
    if (multipliers.critDmg !== undefined) this.critDmg *= 1 + multipliers.critDmg
    if (multipliers.pickupRadius !== undefined) this.pickupRadius *= 1 + multipliers.pickupRadius
    if (multipliers.hp !== undefined) {
      const bonus = Math.round(this.maxHp * multipliers.hp)
      this.maxHp += bonus
      this.hp += bonus
    }
  }

  getWorldPosition(): { x: number; y: number } {
    return { x: this.container.x, y: this.container.y }
  }

  // ── Hit flash ──────────────────────────────────────────────────────────────

  /**
   * Flashes the entire player solid white for `duration` ms to signal
   * incoming damage.  Overlapping hits reset the timer so the flash always
   * stays up for the full duration of the most recent hit.
   *
   * Strategy:
   *   - Layer children are Phaser shape objects (Rectangle / Circle / Polygon).
   *     Their color lives in `fillColor`, NOT in Phaser's tint pipeline.
   *     We snapshot each shape's `fillColor`, overwrite with white, then
   *     restore precisely from the snapshot on clear.
   *   - weaponSprite is a true Phaser.GameObjects.Sprite and supports the
   *     native setTintFill / clearTint API directly.
   */
  private triggerHitFlash(duration = 100): void {
    if (this.hitFlashTimer === null) {
      // Not currently flashing — capture current fill colors and go white.
      for (const layer of this.layers.all) {
        for (const child of layer.children) {
          const shape = child as unknown as { fillColor?: number }
          if (typeof shape.fillColor === "number") {
            this.hitFlashSnapshot.set(child, shape.fillColor)
            shape.fillColor = 0xffffff
          }
        }
      }
      this.weaponSprite.setTint(0xffffff).setTintFill()
    }
    // Already white — just extend the timer below; no re-snapshot needed.

    this.hitFlashTimer?.remove()
    this.hitFlashTimer = this.scene.time.delayedCall(duration, () => {
      this.clearHitFlash()
    })
  }

  /** Restores all layer shapes and the weapon sprite to their pre-flash colours. */
  private clearHitFlash(): void {
    for (const [child, color] of this.hitFlashSnapshot) {
      const shape = child as unknown as { fillColor: number }
      shape.fillColor = color
    }
    this.hitFlashSnapshot.clear()
    this.weaponSprite.clearTint()
    this.hitFlashTimer = null
  }

  destroy(): void {
    // Cancel any pending flash timer and restore colours before teardown so
    // pooled/restarted scenes never inherit a white-tinted player.
    if (this.hitFlashTimer) {
      this.hitFlashTimer.remove()
      this.clearHitFlash()
    }
    this.animator.destroy()

    // Stop the weapon sway tween before the container destroys the sprite —
    // a live tween targeting a released GameObject keeps ticking and throws.
    if (this.weaponSwayTween) {
      this.weaponSwayTween.stop()
      this.weaponSwayTween.remove()
      this.weaponSwayTween = null
    }

    // Stop all glow tweens + destroy aura sprites before container teardown
    // to prevent dangling tween updates against released GameObjects.
    for (const tw of this.glowTweens.values()) {
      tw.stop()
      tw.remove()
    }
    this.glowTweens.clear()

    for (const sprite of this.glowSprites.values()) {
      sprite.destroy()
    }
    this.glowSprites.clear()

    this.container.destroy()
  }
}

const lookupEquipped = (inventory: readonly Item[], id: ItemId | undefined): Item | null => {
  if (!id) return null
  for (let i = 0; i < inventory.length; i++) {
    if (inventory[i].id === id) return inventory[i]
  }
  return null
}

/**
 * Builds a compact string key for the armor glow dirty-check.
 * Weapon glow was removed along with the procedural weapon layer.
 */
const buildGlowKey = (armor: Item | null): string =>
  armor ? `a:${armor.id}:${armor.level}` : "a:-"
