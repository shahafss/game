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

/** What the collector needs from the kill coin system (feature 037 Revision 2, research R14). */
export interface VictoryKillCoins {
  /** Ends every pile's rest; piles spawned later skip it. */
  startVictoryPull(): void
  countAlive(): number
  /** Counts the gold of every alive pile once and releases them. */
  creditAllNow(): void
}

export interface VictoryCollectorOptions {
  xpSystem: VictoryXpSystem
  bossDir: VictoryBossDirector
  gearDrops: VictoryGearDrops
  killCoins: VictoryKillCoins
  /** Counts the gold of the kills since the last pile (the purse) and empties it (FR-025). */
  creditPurse: () => void
  /** Called once when nothing is left to collect (or the time cap was reached). */
  onDone: () => void
}

/**
 * VictoryCollector — owns the phase between "final boss killed" and `endRun(true)`.
 *
 * `begin()` clears XP gems (no XP is granted), opens every chest and pulls every gear drop and
 * kill coin pile to the hero. Each `update(deltaMs)` checks whether nothing is left; if so it
 * finishes. Time is accumulated from `update` only, so a scene paused by a level-up offer does not
 * advance it. At `VICTORY_COLLECT_MAX_MS` it finishes every chest, force-credits the remaining
 * drops in one report, then finishes — loot is never lost. Finishing counts the kill coin piles
 * still alive and the purse (feature 037 Revision 2, FR-025) on both paths, then calls `onDone`.
 * No bridge use: RunScene wires the callbacks.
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
    this.options.killCoins.startVictoryPull()
  }

  update(deltaMs: number): void {
    if (!this.collecting || this.done) return
    this.elapsedMs += deltaMs

    const { bossDir, gearDrops, killCoins } = this.options
    if (
      bossDir.countAliveChests() === 0 &&
      gearDrops.countAlive() === 0 &&
      killCoins.countAlive() === 0
    ) {
      this.finish()
      return
    }

    if (this.elapsedMs < VICTORY_COLLECT_MAX_MS) return
    // Chests first: finishing them spills drops, which collectAllNow then credits too.
    if (bossDir.countAliveChests() > 0) bossDir.completeOpeningNow()
    gearDrops.collectAllNow()
    this.finish()
  }

  /** Counts the kill coin piles still alive and the purse exactly once, then ends the run. */
  private finish(): void {
    this.done = true
    this.options.killCoins.creditAllNow()
    this.options.creditPurse()
    this.options.onDone()
  }
}
