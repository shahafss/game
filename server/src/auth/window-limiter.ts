import type { Clock } from "../common/clock"

interface WindowEntry {
  count: number
  windowEndsAt: number
}

/**
 * A keyed fixed-window counter (in memory, single instance). The first hit of a key opens a
 * window; the window closes `windowMs` later and the count starts again.
 */
export class WindowLimiter {
  private readonly entries = new Map<string, WindowEntry>()

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly clock: Clock
  ) {}

  /** Counts one attempt. Returns null when allowed, else the seconds until the window ends. */
  hit(key: string): number | null {
    const entry = this.liveEntry(key) ?? this.open(key)
    if (entry.count >= this.limit) return this.secondsLeft(entry)
    entry.count += 1
    return null
  }

  /** The seconds until the window ends when the key is at its limit, else null. Counts nothing. */
  blockedFor(key: string): number | null {
    const entry = this.liveEntry(key)
    return entry && entry.count >= this.limit ? this.secondsLeft(entry) : null
  }

  /** Counts one attempt without checking the limit (for failure counters). */
  record(key: string): void {
    const entry = this.liveEntry(key) ?? this.open(key)
    entry.count += 1
  }

  clear(key: string): void {
    this.entries.delete(key)
  }

  private liveEntry(key: string): WindowEntry | undefined {
    const entry = this.entries.get(key)
    if (!entry) return undefined
    if (entry.windowEndsAt <= this.clock().getTime()) {
      this.entries.delete(key)
      return undefined
    }
    return entry
  }

  private open(key: string): WindowEntry {
    this.sweep()
    const entry = { count: 0, windowEndsAt: this.clock().getTime() + this.windowMs }
    this.entries.set(key, entry)
    return entry
  }

  // Keeps the map from growing without bound: runs only when a new window opens.
  private sweep(): void {
    const now = this.clock().getTime()
    for (const [key, entry] of this.entries) {
      if (entry.windowEndsAt <= now) this.entries.delete(key)
    }
  }

  private secondsLeft(entry: WindowEntry): number {
    return Math.max(1, Math.ceil((entry.windowEndsAt - this.clock().getTime()) / 1000))
  }
}
