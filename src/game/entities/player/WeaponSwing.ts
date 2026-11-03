import type * as Phaser from "phaser"
import { BOW_KICK_TIMING, SWORD_SLASH_TIMING } from "@/data/heroArt.config"
import type { WeaponType } from "@/types/item"
import type { SwingOffset } from "@/types/heroArt"

/**
 * The hero's attack swing (feature 017, research R6, R17). A swing runs on a plain offset object in
 * screen pixels; `HeroRig` adds the offset after it places the weapon at the hand. The tweens never
 * target a sprite. One motion per weapon type and nothing else moves: the sword rotates about its
 * handle, the bow pops slightly forward (its peak is the arrow's release), the staff scales up
 * slightly; the fist keeps today's bump.
 */

interface SwingStep {
  to: number
  durationMs: number
  ease: string
}

const ATTACK_DURATION_MS = 220
const HALF_DURATION_MS = ATTACK_DURATION_MS / 2

const SWORD_WINDUP_ROT = -0.3 // slight wind-up counter-clockwise
const SWORD_SLASH_ROT = 1.1 // ~63 degree forward slash
// The sword rotates 0 -> wind-up -> slash -> 0 in three steps, so it ends at rest. The phase
// lengths are SWORD_SLASH_TIMING, which the slash effect (SwordSlashSystem) uses too, so the swing and
// the effect stay in sync (research R19.10).
const SWORD_STEPS: readonly SwingStep[] = [
  { to: SWORD_WINDUP_ROT, durationMs: SWORD_SLASH_TIMING.windUpMs, ease: "Quad.Out" },
  { to: SWORD_SLASH_ROT, durationMs: SWORD_SLASH_TIMING.slashMs, ease: "Quad.Out" },
  { to: 0, durationMs: SWORD_SLASH_TIMING.recoverMs, ease: "Quad.InOut" },
]

// The bow pops forward on release: +x is the facing direction (the art faces right and the parts
// container mirrors it with the facing; research R19.10). The kick reaches +x exactly when the
// arrow leaves (BOW_KICK_TIMING, which ProjectileAttack uses for the release) and comes back.
const BOW_KICK_X = 4
const BOW_STEPS: readonly SwingStep[] = [
  { to: BOW_KICK_X, durationMs: BOW_KICK_TIMING.releaseMs, ease: "Quad.Out" },
  { to: 0, durationMs: BOW_KICK_TIMING.recoverMs, ease: "Quad.InOut" },
]

const STAFF_SCALE_MUL = 1.15 // slight scale pulse

const PUNCH_LUNGE_X = 4 // fist/no-weapon forward bump
const VERTICAL_LUNGE_PX = 6 // extra offset along the vertical part of the aim

export class WeaponSwing {
  readonly offset: SwingOffset = { x: 0, y: 0, rotation: 0, scaleMul: 1 }
  private readonly scene: Phaser.Scene
  private tween: Phaser.Tweens.Tween | null = null

  constructor(scene: Phaser.Scene) {
    this.scene = scene
  }

  /** `aimY` (-1 up .. 1 down) shifts the fist bump vertically; the weapon swings ignore it. */
  trigger(weaponType: WeaponType | undefined, aimY: number): void {
    this.stopTween()
    this.resetOffset()

    const onComplete = (): void => {
      this.tween = null
      this.resetOffset()
    }
    const base = {
      targets: this.offset,
      duration: HALF_DURATION_MS,
      ease: "Quad.Out",
      yoyo: true,
      onComplete,
    }

    if (weaponType === "sword") {
      this.playSteps(SWORD_STEPS, "rotation", 0, 0, onComplete)
    } else if (weaponType === "bow") {
      this.playSteps(BOW_STEPS, "x", 0, 0, onComplete)
    } else if (weaponType === "staff") {
      this.tween = this.scene.tweens.add({
        ...base,
        scaleMul: { from: 1, to: STAFF_SCALE_MUL },
      })
    } else {
      this.tween = this.scene.tweens.add({
        ...base,
        x: { from: 0, to: PUNCH_LUNGE_X },
        y: { from: 0, to: aimY * VERTICAL_LUNGE_PX },
      })
    }
  }

  // Plays the steps one after another on one offset property, each from where the last ended
  private playSteps(
    steps: readonly SwingStep[],
    property: "rotation" | "x",
    stepIndex: number,
    from: number,
    onComplete: () => void
  ): void {
    const step = steps[stepIndex]
    const isLast = stepIndex === steps.length - 1
    this.tween = this.scene.tweens.add({
      targets: this.offset,
      duration: step.durationMs,
      ease: step.ease,
      [property]: { from, to: step.to },
      onComplete: isLast
        ? onComplete
        : () => this.playSteps(steps, property, stepIndex + 1, step.to, onComplete),
    })
  }

  destroy(): void {
    this.stopTween()
  }

  private resetOffset(): void {
    this.offset.x = 0
    this.offset.y = 0
    this.offset.rotation = 0
    this.offset.scaleMul = 1
  }

  private stopTween(): void {
    if (!this.tween) return
    this.tween.stop()
    this.tween.remove()
    this.tween = null
  }
}
