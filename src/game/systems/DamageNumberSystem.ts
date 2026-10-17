import type * as Phaser from "phaser"

const POOL_SIZE = 40
const FLOAT_RISE_PX = 44
const FLOAT_DURATION_NORMAL_MS = 720
const FLOAT_DURATION_CRIT_MS = 800
const DEPTH = 22

const NORMAL_SIZE = "13px"
const CRIT_SIZE = "20px"
const NORMAL_COLOR = "#ffe566"
const CRIT_COLOR = "#ff5522"

// Prevents two numbers at the exact same screen pixel from fully overlapping.
const SPAWN_JITTER_X = 14

interface DamageLabel {
  text: Phaser.GameObjects.Text
  inUse: boolean
}

/**
 * Pooled floating damage numbers.
 *
 * All Text objects are pre-allocated in the constructor and re-used via a
 * simple free-list scan. The tween `onComplete` callback marks the slot free
 * so it can be reacquired immediately by the next hit. No GC pressure on
 * the hot path.
 *
 * Visual language:
 *   Normal  — yellow #ffe566, 13 px, floats upward and fades.
 *   Critical — orange-red #ff5522, 20 px, spawns oversized (scale 2) then
 *              "pops" down to scale 1.2 while floating, signalling a heavy hit.
 */
export class DamageNumberSystem {
  private readonly pool: DamageLabel[]
  private readonly scene: Phaser.Scene

  constructor(scene: Phaser.Scene) {
    this.scene = scene
    this.pool = []

    for (let i = 0; i < POOL_SIZE; i++) {
      const text = scene.add.text(0, 0, "", {
        fontSize: NORMAL_SIZE,
        color: NORMAL_COLOR,
        fontFamily: "Arial Black, sans-serif",
        stroke: "#000000",
        strokeThickness: 3,
      })
      text.setDepth(DEPTH)
      text.setOrigin(0.5, 1)
      text.setActive(false)
      text.setVisible(false)
      this.pool.push({ text, inUse: false })
    }
  }

  /**
   * Spawn a damage number at world position (x, y).
   * Call this immediately after damage is applied — position should be the
   * struck entity's sprite center so the number originates from the hit.
   */
  spawn(x: number, y: number, amount: number, isCrit: boolean): void {
    const slot = this.acquire()
    if (!slot) return

    const { text } = slot
    const jitter = (Math.random() - 0.5) * SPAWN_JITTER_X * 2 // visual-only random

    text.setText(isCrit ? `${amount}!` : `${amount}`)
    text.setColor(isCrit ? CRIT_COLOR : NORMAL_COLOR)
    text.setFontSize(isCrit ? CRIT_SIZE : NORMAL_SIZE)
    // Crits burst in large and shrink while floating — produces a "punch" read.
    text.setScale(isCrit ? 2.0 : 1.0)
    text.setAlpha(1)
    text.setPosition(x + jitter, y - 8)
    text.setActive(true)
    text.setVisible(true)

    this.scene.tweens.add({
      targets: text,
      y: text.y - FLOAT_RISE_PX,
      alpha: 0,
      scale: isCrit ? 1.2 : 0.85,
      duration: isCrit ? FLOAT_DURATION_CRIT_MS : FLOAT_DURATION_NORMAL_MS,
      ease: "Power2.Out",
      onComplete: () => {
        text.setActive(false)
        text.setVisible(false)
        slot.inUse = false
      },
    })
  }

  /** Free all slots without destroying the underlying Text objects. */
  reset(): void {
    for (const slot of this.pool) {
      if (slot.inUse) {
        this.scene.tweens.killTweensOf(slot.text)
        slot.text.setActive(false)
        slot.text.setVisible(false)
        slot.inUse = false
      }
    }
  }

  destroy(): void {
    for (const slot of this.pool) {
      this.scene.tweens.killTweensOf(slot.text)
      slot.text.destroy()
    }
    this.pool.length = 0
  }

  private acquire(): DamageLabel | null {
    for (let i = 0; i < this.pool.length; i++) {
      if (!this.pool[i].inUse) {
        this.pool[i].inUse = true
        return this.pool[i]
      }
    }
    return null
  }
}
