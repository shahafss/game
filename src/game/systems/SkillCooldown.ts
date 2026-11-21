/**
 * Authoritative cooldown of a hero's special skill. Pure TypeScript (no Phaser or Vue) and
 * allocation-free: the game advances it with play-time deltas, so it freezes whenever the
 * game loop is paused.
 *
 * State: Ready --tryActivate--> CoolingDown --update until 0--> Ready.
 * While held (Mage Void Blink targeting) the countdown is frozen at its current value.
 */
export class SkillCooldown {
  readonly cooldownMs: number
  private remaining = 0
  private held = false

  constructor(cooldownMs: number) {
    if (!(cooldownMs > 0)) {
      throw new Error(`SkillCooldown requires cooldownMs > 0, received ${cooldownMs}`)
    }
    this.cooldownMs = cooldownMs
  }

  /** Milliseconds until the skill is ready again. 0 means ready; never negative. */
  get remainingMs(): number {
    return this.remaining
  }

  get isReady(): boolean {
    return this.remaining === 0
  }

  get isHeld(): boolean {
    return this.held
  }

  /** Starts the cooldown when the skill is ready. Otherwise returns false and changes nothing. */
  tryActivate(): boolean {
    if (this.remaining !== 0 || this.held) return false
    this.remaining = this.cooldownMs
    return true
  }

  /** Advances the countdown by a play-time delta. Ignored while held or for `deltaMs <= 0`. */
  update(deltaMs: number): void {
    if (this.held || !(deltaMs > 0)) return
    this.remaining = Math.max(0, this.remaining - deltaMs)
  }

  /** Freezes the countdown (the Mage's Void Blink targeting is open). */
  hold(): void {
    this.held = true
  }

  /** Resumes the countdown. No-op when not held. */
  release(): void {
    this.held = false
  }

  /**
   * Puts a saved remaining time back (a run save, feature 038): rounded and clamped to
   * [0, cooldownMs]; a value that is not a finite number is 0 (ready). Never held.
   */
  restore(remainingMs: number): void {
    this.remaining = Number.isFinite(remainingMs)
      ? Math.min(this.cooldownMs, Math.max(0, Math.round(remainingMs)))
      : 0
    this.held = false
  }

  /** Back to ready and not held. */
  reset(): void {
    this.remaining = 0
    this.held = false
  }
}
