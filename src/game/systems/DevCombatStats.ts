import type { EnemyArchetype, RegularArchetype } from "@/data/enemies.config"
import type { BridgeEventMap } from "@/types/events"

// Feature 016 T027 (research R13; FR-029): the DEV-only combat numbers for the dev Performance overlay.
// The scene creates one only under import.meta.env.DEV. Recording allocates nothing (fixed typed
// arrays); only `snapshot`, called once a second, builds an object.

/** The types with a time to kill: every drawable type, the splitter copy and the mini-boss. */
export type DevCombatType = RegularArchetype | "splitterCopy" | "elite"

const DEV_COMBAT_TYPES: readonly DevCombatType[] = [
  "grunt",
  "runner",
  "brute",
  "swarmer",
  "shaman",
  "bomber",
  "shieldbearer",
  "splitter",
  "splitterCopy",
  "elite",
]

const WINDOW_MS = 60_000
const BUCKET_MS = 1_000
const BUCKET_COUNT = WINDOW_MS / BUCKET_MS
/** Kill times kept per type for the mean time to kill; the oldest is dropped when full. */
const DEFAULT_TTK_CAPACITY = 128

export class DevCombatStats {
  private readonly ttkCapacity: number
  // Per type: a ring of (kill stage time, time to kill).
  private readonly killedAtMs: Float64Array[]
  private readonly ttkMs: Float64Array[]
  private readonly ringHead: Int32Array
  private readonly ringSize: Int32Array
  // One bucket per second of stage time; a bucket is valid while its second matches.
  private readonly bucketSecond = new Int32Array(BUCKET_COUNT).fill(-1)
  private readonly bucketKills = new Int32Array(BUCKET_COUNT)
  private readonly bucketDamage = new Float64Array(BUCKET_COUNT)

  constructor(ttkCapacity = DEFAULT_TTK_CAPACITY) {
    this.ttkCapacity = ttkCapacity
    this.killedAtMs = DEV_COMBAT_TYPES.map(() => new Float64Array(ttkCapacity))
    this.ttkMs = DEV_COMBAT_TYPES.map(() => new Float64Array(ttkCapacity))
    this.ringHead = new Int32Array(DEV_COMBAT_TYPES.length)
    this.ringSize = new Int32Array(DEV_COMBAT_TYPES.length)
  }

  /**
   * An enemy died at `stageTimeMs`. Its time to kill is the time since its first hit
   * (`firstHitStageMs`, -1 when none was recorded: the kill still counts). A boss is ignored.
   */
  recordKill(archetype: EnemyArchetype, stageTimeMs: number, firstHitStageMs: number): void {
    const typeIndex = DEV_COMBAT_TYPES.indexOf(archetype as DevCombatType)
    if (typeIndex < 0) return
    this.bucketKills[this.bucketIndexAt(stageTimeMs)] += 1
    const timeToKillMs = stageTimeMs - firstHitStageMs
    if (firstHitStageMs < 0 || timeToKillMs < 0) return
    const slot = (this.ringHead[typeIndex] + this.ringSize[typeIndex]) % this.ttkCapacity
    if (this.ringSize[typeIndex] === this.ttkCapacity) {
      this.ringHead[typeIndex] = (this.ringHead[typeIndex] + 1) % this.ttkCapacity
    } else {
      this.ringSize[typeIndex] += 1
    }
    this.killedAtMs[typeIndex][slot] = stageTimeMs
    this.ttkMs[typeIndex][slot] = timeToKillMs
  }

  /**
   * The hero took `amount` damage after Defense (the amount passed to Player.takeDamage) at
   * `stageTimeMs`.
   */
  recordDamage(amount: number, stageTimeMs: number): void {
    this.bucketDamage[this.bucketIndexAt(stageTimeMs)] += amount
  }

  /**
   * The `run:dev-combat` payload for the last 60 s of stage time before `stageTimeMs`. Kills and
   * damage are summed per whole second, so the window is exact to one second; the time to kill is
   * exact to the millisecond.
   */
  snapshot(stageTimeMs: number, boltsAlive: number): BridgeEventMap["run:dev-combat"] {
    const ttkMsByType: BridgeEventMap["run:dev-combat"]["ttkMsByType"] = {}
    const windowStartMs = stageTimeMs - WINDOW_MS
    for (let typeIndex = 0; typeIndex < DEV_COMBAT_TYPES.length; typeIndex++) {
      let total = 0
      let count = 0
      for (let offset = 0; offset < this.ringSize[typeIndex]; offset++) {
        const slot = (this.ringHead[typeIndex] + offset) % this.ttkCapacity
        if (this.killedAtMs[typeIndex][slot] <= windowStartMs) continue
        total += this.ttkMs[typeIndex][slot]
        count += 1
      }
      if (count > 0) ttkMsByType[DEV_COMBAT_TYPES[typeIndex]] = total / count
    }

    const nowSecond = Math.floor(stageTimeMs / BUCKET_MS)
    let kills = 0
    let damage = 0
    for (let bucket = 0; bucket < BUCKET_COUNT; bucket++) {
      const second = this.bucketSecond[bucket]
      if (second > nowSecond - BUCKET_COUNT && second <= nowSecond) {
        kills += this.bucketKills[bucket]
        damage += this.bucketDamage[bucket]
      }
    }
    return { ttkMsByType, killsPerMinute: kills, damageTakenPerMinute: damage, boltsAlive }
  }

  /** The bucket index of the second of `stageTimeMs`, cleared first when it still holds an older second. */
  private bucketIndexAt(stageTimeMs: number): number {
    const second = Math.floor(stageTimeMs / BUCKET_MS)
    const bucket = ((second % BUCKET_COUNT) + BUCKET_COUNT) % BUCKET_COUNT
    if (this.bucketSecond[bucket] !== second) {
      this.bucketSecond[bucket] = second
      this.bucketKills[bucket] = 0
      this.bucketDamage[bucket] = 0
    }
    return bucket
  }
}
