import type * as Phaser from "phaser"
import type { WeaponType } from "@/types/item"
import type { BuiltLayers, LayerLocal, PlayerLayer } from "./PlayerLayers"

export type AnimState = "idle" | "walk" | "attack"

const WALK_FREQ_HZ = 7
/** Largest vertical offset the walk bob gives a layer. */
export const WALK_BOB_PX = 1.8
/** Largest horizontal offset the walk sway gives a layer. */
export const WALK_SWAY_PX = 0.6
const IDLE_FREQ_HZ = 1.1
const IDLE_BOB_PX = 0.6
const ATTACK_DURATION_MS = 220

// Weapon-specific attack tween magnitudes
const SWORD_WINDUP_ROT = -0.3 // slight wind-up counter-clockwise
const SWORD_SLASH_ROT = 1.1 // ~63° forward slash
const SWORD_LUNGE_X = 6 // forward hand offset during slash

const BOW_KICK_X = -9 // backward recoil on release
const BOW_KICK_ROT = 0.2 // slight tip-up during recoil

const STAFF_THRUST_X = 10 // forward jab
const STAFF_SCALE_MUL = 1.3 // brief scale pulse for magical pop

const PUNCH_LUNGE_X = 4 // fist/no-weapon forward bump
const VERTICAL_LUNGE_PX = 6 // extra hand offset along the vertical part of the aim

/**
 * Deterministic, frame-free animation for the paper-doll. Every layer
 * is fed from the same `phaseMs` counter so "Walk"/"Idle"/"Attack" stay
 * bit-for-bit synced — we never tween individual layers independently.
 *
 * Attack is a one-shot state: the scene calls `triggerAttack()` and the
 * animator auto-returns to `Walk`/`Idle` when the attack phase expires.
 *
 * Weapon-type attack animations run as Phaser Tweens directly on the
 * `weaponSprite`. The sway tween is paused for the attack duration so the
 * two don't conflict, then resumed from its paused progress when done.
 * Container.scaleX handles directionality — no per-attack flip logic needed.
 */
export class PlayerAnimator {
  private readonly scene: Phaser.Scene
  private readonly layers: BuiltLayers
  private state: AnimState = "idle"
  private phaseMs = 0
  private attackElapsedMs = 0

  private weaponSprite: Phaser.GameObjects.Sprite | null = null
  private swayTween: Phaser.Tweens.Tween | null = null
  private attackTween: Phaser.Tweens.Tween | null = null
  private handX = 0
  private handY = 0
  private baseScale = 1

  constructor(scene: Phaser.Scene, layers: BuiltLayers) {
    this.scene = scene
    this.layers = layers
  }

  /**
   * Wire up the weapon sprite and its idle sway tween so attack animations
   * can override and restore them. Called once after both are created.
   */
  initWeaponSprite(
    sprite: Phaser.GameObjects.Sprite,
    swayTween: Phaser.Tweens.Tween,
    handX: number,
    handY: number,
    baseScale: number
  ): void {
    this.weaponSprite = sprite
    this.swayTween = swayTween
    this.handX = handX
    this.handY = handY
    this.baseScale = baseScale
  }

  setMovement(isMoving: boolean): void {
    if (this.state === "attack") return
    this.state = isMoving ? "walk" : "idle"
  }

  /** `aimY` (-1 up .. 1 down) shifts the swing vertically so up/down swings read correctly. */
  triggerAttack(weaponType: WeaponType | undefined, aimY = 0): void {
    this.state = "attack"
    this.attackElapsedMs = 0
    this.playWeaponAttack(weaponType, aimY)
  }

  private playWeaponAttack(weaponType: WeaponType | undefined, aimY: number): void {
    if (!this.weaponSprite) return

    this.swayTween?.pause()
    this.stopAttackTween()

    // Snap to a clean rest pose so every attack starts from a known position
    this.weaponSprite.setPosition(this.handX, this.handY)
    this.weaponSprite.setRotation(0)
    this.weaponSprite.setScale(this.baseScale)

    const halfMs = ATTACK_DURATION_MS / 2

    const onComplete = (): void => {
      this.attackTween = null
      if (this.weaponSprite) {
        this.weaponSprite.setPosition(this.handX, this.handY)
        this.weaponSprite.setRotation(0)
        this.weaponSprite.setScale(this.baseScale)
      }
      this.swayTween?.resume()
    }

    if (weaponType === "sword") {
      this.attackTween = this.scene.tweens.add({
        targets: this.weaponSprite,
        x: { from: this.handX - 2, to: this.handX + SWORD_LUNGE_X },
        y: { from: this.handY, to: this.handY + aimY * VERTICAL_LUNGE_PX },
        rotation: { from: SWORD_WINDUP_ROT, to: SWORD_SLASH_ROT },
        duration: halfMs,
        ease: "Quad.Out",
        yoyo: true,
        onComplete,
      })
    } else if (weaponType === "bow") {
      this.attackTween = this.scene.tweens.add({
        targets: this.weaponSprite,
        x: { from: this.handX, to: this.handX + BOW_KICK_X },
        rotation: { from: 0, to: BOW_KICK_ROT },
        duration: halfMs,
        ease: "Quad.Out",
        yoyo: true,
        onComplete,
      })
    } else if (weaponType === "staff") {
      this.attackTween = this.scene.tweens.add({
        targets: this.weaponSprite,
        x: { from: this.handX, to: this.handX + STAFF_THRUST_X },
        scaleX: { from: this.baseScale, to: this.baseScale * STAFF_SCALE_MUL },
        scaleY: { from: this.baseScale, to: this.baseScale * STAFF_SCALE_MUL },
        duration: halfMs,
        ease: "Quad.Out",
        yoyo: true,
        onComplete,
      })
    } else {
      this.attackTween = this.scene.tweens.add({
        targets: this.weaponSprite,
        x: { from: this.handX, to: this.handX + PUNCH_LUNGE_X },
        y: { from: this.handY, to: this.handY + aimY * VERTICAL_LUNGE_PX },
        duration: halfMs,
        ease: "Quad.Out",
        yoyo: true,
        onComplete,
      })
    }
  }

  private stopAttackTween(): void {
    if (this.attackTween) {
      this.attackTween.stop()
      this.attackTween.remove()
      this.attackTween = null
    }
  }

  update(deltaMs: number, isMoving: boolean): void {
    this.phaseMs += deltaMs

    if (this.state === "attack") {
      this.attackElapsedMs += deltaMs
      if (this.attackElapsedMs >= ATTACK_DURATION_MS) {
        this.attackElapsedMs = 0
        this.state = isMoving ? "walk" : "idle"
      }
    } else {
      this.state = isMoving ? "walk" : "idle"
    }

    this.applyLocals()
  }

  private applyLocals(): void {
    const t = this.phaseMs / 1000

    let bobY = 0
    let sway = 0
    if (this.state === "walk") {
      bobY = Math.sin(t * WALK_FREQ_HZ * Math.PI * 2) * WALK_BOB_PX
      sway = Math.sin(t * WALK_FREQ_HZ * Math.PI * 2) * WALK_SWAY_PX
    } else if (this.state === "idle") {
      bobY = Math.sin(t * IDLE_FREQ_HZ * Math.PI * 2) * IDLE_BOB_PX
    }

    for (const layer of this.layers.all) {
      applyStandardLocal(layer, bobY, sway)
    }
  }

  getState(): AnimState {
    return this.state
  }

  destroy(): void {
    this.stopAttackTween()
  }
}

const applyStandardLocal = (layer: PlayerLayer, bobY: number, sway: number): void => {
  standardLocal.x = layer.kind === "boots" ? 0 : sway
  standardLocal.y = layer.kind === "boots" ? 0 : bobY
  standardLocal.rotation = 0
  standardLocal.scaleX = 1
  standardLocal.scaleY = 1
  layer.applyTransform(standardLocal)
}

const standardLocal: LayerLocal = {
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
}
