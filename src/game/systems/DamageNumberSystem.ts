import type * as Phaser from "phaser"

// Feature 027 (FR-008): a Cleave in a crowd shows up to 100 numbers at once.
const POOL_SIZE = 100
const FLOAT_RISE_PX = 44
const FLOAT_DURATION_NORMAL_MS = 720
const FLOAT_DURATION_CRIT_MS = 800
const DEPTH = 22
const NORMAL_END_SCALE = 0.85
const CRIT_START_SCALE = 2
const CRIT_END_SCALE = 1.2

const NORMAL_SIZE = "13px"
const CRIT_SIZE = "20px"
const NORMAL_COLOR = "#ffe566"
const CRIT_COLOR = "#ff5522"
/** Feature 043: the green of a heal number. */
export const HEAL_COLOR = "#5dff7a"

// Prevents two numbers at the exact same screen pixel from fully overlapping.
const SPAWN_JITTER_X = 14

interface DamageLabel {
  text: Phaser.GameObjects.Text
  inUse: boolean
  /** Time since the spawn, ms. */
  elapsedMs: number
  durationMs: number
  /** The label's y at the spawn; the rise is measured from it. */
  startY: number
  crit: boolean
}

/**
 * Pooled floating damage numbers.
 *
 * All Text objects are pre-allocated in the constructor and re-used via a
 * simple free-list scan. `update(deltaMs)` steps every label in use (no tweens,
 * feature 027) and marks the slot free when its duration is over, so the next
 * hit can reacquire it at once. No GC pressure on the hot path; with every label
 * busy, a new number is skipped (the damage still lands).
 *
 * Visual language:
 *   Normal  — yellow #ffe566, 13 px, floats upward and fades.
 *   Critical — orange-red #ff5522, 20 px, spawns oversized (scale 2) then
 *              "pops" down to scale 1.2 while floating, signalling a heavy hit.
 */
export class DamageNumberSystem {
  private readonly pool: DamageLabel[]

  constructor(scene: Phaser.Scene) {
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
      this.pool.push({ text, inUse: false, elapsedMs: 0, durationMs: 0, startY: 0, crit: false })
    }
  }

  /**
   * Spawn a damage number at world position (x, y).
   * Call this immediately after damage is applied — position should be the
   * struck entity's sprite center so the number originates from the hit.
   */
  spawn(x: number, y: number, amount: number, isCrit: boolean): void {
    this.show(x, y, isCrit ? `${amount}!` : `${amount}`, isCrit ? CRIT_COLOR : NORMAL_COLOR, isCrit)
  }

  /**
   * Feature 043: a green `+N` for a heal, with the rise and fade of a normal damage number. Nothing is
   * shown when the amount rounds below 1.
   */
  spawnHeal(x: number, y: number, amount: number): void {
    const rounded = Math.round(amount)
    if (rounded < 1) return
    this.show(x, y, `+${rounded}`, HEAL_COLOR, false)
  }

  private show(x: number, y: number, label: string, color: string, isCrit: boolean): void {
    const slot = this.acquire()
    if (!slot) return

    const { text } = slot
    const jitter = (Math.random() - 0.5) * SPAWN_JITTER_X * 2 // visual-only random

    text.setText(label)
    text.setColor(color)
    text.setFontSize(isCrit ? CRIT_SIZE : NORMAL_SIZE)
    // Crits burst in large and shrink while floating — produces a "punch" read.
    text.setScale(isCrit ? CRIT_START_SCALE : 1.0)
    text.setAlpha(1)
    text.setPosition(x + jitter, y - 8)
    text.setActive(true)
    text.setVisible(true)

    slot.elapsedMs = 0
    slot.durationMs = isCrit ? FLOAT_DURATION_CRIT_MS : FLOAT_DURATION_NORMAL_MS
    slot.startY = text.y
    slot.crit = isCrit
  }

  /**
   * Steps every label in use: y rises FLOAT_RISE_PX, alpha goes to 0 and the scale settles, all on
   * the ease-out cubic (the curve of the former `Power2.Out` tween). Called with the raw frame delta.
   */
  update(deltaMs: number): void {
    for (let i = 0; i < this.pool.length; i++) {
      const slot = this.pool[i]
      if (!slot.inUse) continue

      slot.elapsedMs += deltaMs
      const { text } = slot
      if (slot.elapsedMs >= slot.durationMs) {
        text.setActive(false)
        text.setVisible(false)
        slot.inUse = false
        continue
      }
      const remaining = 1 - slot.elapsedMs / slot.durationMs
      const ease = 1 - remaining * remaining * remaining
      const startScale = slot.crit ? CRIT_START_SCALE : 1
      const endScale = slot.crit ? CRIT_END_SCALE : NORMAL_END_SCALE
      text.setPosition(text.x, slot.startY - FLOAT_RISE_PX * ease)
      text.setAlpha(1 - ease)
      text.setScale(startScale + (endScale - startScale) * ease)
    }
  }

  /** Free all slots without destroying the underlying Text objects. */
  reset(): void {
    for (const slot of this.pool) {
      if (slot.inUse) {
        slot.text.setActive(false)
        slot.text.setVisible(false)
        slot.inUse = false
      }
    }
  }

  destroy(): void {
    for (const slot of this.pool) {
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
