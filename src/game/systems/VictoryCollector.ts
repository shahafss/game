import { VICTORY_COLLECT_MAX_MS } from "@/data/loot.config"

/** What the collector needs from the XP gem system. */
export interface VictoryXpSystem {
  /** Clears every gem without granting XP. */
  releaseAll(): void
}

/** What the collector needs from the chest director. */
export interface VictoryBossDirector {
  openAllChests(): void
  countAliveChests(): number
  completeOpeningNow(): void
}

/** What the collector needs from the gear drop system. */
export interface VictoryGearDrops {
  startVictoryPull(): void
  countAlive(): number
  collectAllNow(): void
}

export interface VictoryCollectorOptions {
  xpSystem: VictoryXpSystem
  bossDir: VictoryBossDirector
  gearDrops: VictoryGearDrops
  /** Called once when nothing is left to collect (or the time cap was reached). */
  onDone: () => void
}

/**
 * VictoryCollector — owns the phase between "final boss killed" and `endRun(true)`.
 *
 * `begin()` clears XP gems (no XP is granted), opens every chest and pulls every gear drop to the
 * hero. Each `update(deltaMs)` checks whether nothing is left; if so it calls `onDone`. Time is
 * accumulated from `update` only, so a scene paused by a level-up offer does not advance it. At
 * `VICTORY_COLLECT_MAX_MS` it finishes every chest, force-credits the remaining drops in one
 * report, then calls `onDone` — loot is never lost. No bridge use: RunScene wires the callbacks.
 */
export class VictoryCollector {
  private collecting = false
  private done = false
  private elapsedMs = 0
  private readonly options: VictoryCollectorOptions

  constructor(options: VictoryCollectorOptions) {
    this.options = options
  }

  /** True from `begin()` on; RunScene's update loop reads it to run only the collect systems. */
  get isCollecting(): boolean {
    return this.collecting
  }

  begin(): void {
    if (this.collecting) return
    this.collecting = true
    this.options.xpSystem.releaseAll()
    this.options.bossDir.openAllChests()
    this.options.gearDrops.startVictoryPull()
  }

  update(deltaMs: number): void {
    if (!this.collecting || this.done) return
    this.elapsedMs += deltaMs

    const { bossDir, gearDrops } = this.options
    if (bossDir.countAliveChests() === 0 && gearDrops.countAlive() === 0) {
      this.finish()
      return
    }

    if (this.elapsedMs < VICTORY_COLLECT_MAX_MS) return
    // Chests first: finishing them spills drops, which collectAllNow then credits too.
    if (bossDir.countAliveChests() > 0) bossDir.completeOpeningNow()
    gearDrops.collectAllNow()
    this.finish()
  }

  private finish(): void {
    this.done = true
    this.options.onDone()
  }
}
