import type * as Phaser from "phaser"
import { phaserBridge } from "@/game/PhaserBridge"

/** Why the scene is paused. The scene runs only while none is set (feature 007, research R9). */
export type PauseReason = "player" | "levelUp" | "skillChest" | "connection"

export interface PauseCommandOptions {
  /** False while the player cannot pause (waiting for start, run ended, victory collecting). */
  canPause: () => boolean
}

export interface PauseReasonHooks {
  /** Called on every pause or resume of the scene, e.g. to reset held inputs. */
  onTransition?: () => void
}

/**
 * Keeps the independent reasons for a paused scene and pauses or resumes the scene only when the
 * set goes from empty to non-empty or back. `LevelUpDirector` and the bridge commands use it
 * instead of calling `scene.pause()`/`resume()` themselves, so a level-up pick while the
 * connection is lost does not resume the run, and a restored connection does not close an open
 * level-up offer.
 */
export class PauseReasons {
  private readonly scene: Phaser.Scene
  private readonly hooks: PauseReasonHooks
  private readonly active = new Set<PauseReason>()

  constructor(scene: Phaser.Scene, hooks: PauseReasonHooks = {}) {
    this.scene = scene
    this.hooks = hooks
  }

  get paused(): boolean {
    return this.active.size > 0
  }

  has(reason: PauseReason): boolean {
    return this.active.has(reason)
  }

  set(reason: PauseReason): void {
    if (this.active.has(reason)) return
    const wasPaused = this.paused
    this.active.add(reason)
    if (wasPaused) return
    this.hooks.onTransition?.()
    this.scene.scene.pause()
  }

  clear(reason: PauseReason): void {
    if (!this.active.delete(reason)) return
    if (this.paused) return
    this.hooks.onTransition?.()
    this.scene.scene.resume()
  }

  /**
   * Wires the pause commands. Returns the function that removes every listener (called from the
   * scene's shutdown).
   */
  wireCommands(options: PauseCommandOptions): () => void {
    const unsubscribers = [
      phaserBridge.on("cmd:pause", () => {
        if (!options.canPause() || this.paused) return
        this.set("player")
        phaserBridge.emit("run:paused", {})
      }),
      phaserBridge.on("cmd:resume", () => {
        // While the connection is lost nothing may unpause the run (Esc or the pause menu).
        if (this.has("connection") || !this.has("player")) return
        this.clear("player")
        phaserBridge.emit("run:resumed", {})
      }),
      phaserBridge.on("cmd:connection-lost", () => this.set("connection")),
      phaserBridge.on("cmd:connection-restored", () => this.clear("connection")),
    ]
    return () => {
      for (const unsubscribe of unsubscribers) unsubscribe()
    }
  }
}
