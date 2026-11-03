import type * as Phaser from "phaser"
import { phaserBridge } from "@/game/PhaserBridge"
import { ELITE_TINT, scaleEnemyStats } from "@/data/enemies.config"
import type { EnemyArchetypeStats, RegularArchetype } from "@/data/enemies.config"
import {
  MAX_BATCH,
  compositionAt,
  pickArchetype,
  scheduledSpawnsBy,
  swarmerGroupSize,
} from "@/data/spawnSchedule.rules"
import {
  advanceClock,
  clockDisplay,
  createClock,
  jumpTo as jumpClockTo,
  onBossKilled as onClockBossKilled,
} from "@/data/stageClock.rules"
import { splitterCopyStats, swarmerOffsets } from "@/data/enemyBehaviour.rules"
import { SWARMER_GROUP_MAX } from "@/data/enemyTypes.config"
import { featuredEntries, forcedTypeAt } from "@/data/featuredTypes.rules"
import { ringPositions, rushPositions, swarmPositions } from "@/data/eventShapes.rules"
import type { ViewRect } from "@/data/eventShapes.rules"
import { fitViewInsideWorld } from "@/data/spawnView.rules"
import { stageLengthMs } from "@/data/stages.config"
import { stageTimeline } from "@/data/timeline.rules"
import type { TimelineEvent } from "@/data/timeline.rules"
import type { Rng } from "@/data/rng"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { Player } from "@/game/entities/Player"
import type { ClockDisplay, Difficulty, StageClockState, StagePhase } from "@/types/stages"

// Feature 015 T016 (research R1, R3; FR-001, FR-003, FR-005, FR-011-FR-013): the stage director
// replaces the old spawn director. It owns the stage clock, spawns the regular stream from the
// closed-form schedule and starts the boss phases. The arena and the boss themselves are wired by
// the scene through `onBossStart` (T017/T019).

const WORLD_PAD = 48
const MIN_SPAWN_DIST = 220
const VIEW_MARGIN = 60
const MS_PER_SECOND = 1_000
// Elite look of a mini-boss: orange tint (ELITE_TINT, enemies.config.ts) and 1.5x scale (spawn() resets the scale first).
export const ELITE_SCALE_MULTIPLIER = 1.5

/** What a resumed run restores (feature 015 T030: the clock in either phase). */
export interface StageDirectorInitialState {
  stageTimeMs?: number
  /** "bossFight" restores the paused clock of a fight in progress; default "playing". */
  phase?: StagePhase
  bossIndex?: number
  bossesKilled?: number
  /** Regular stream spawns already consumed (spawned or skipped). */
  spawnedRegular?: number
  /** Timeline events already fired (the cursor). */
  firedEventCount?: number
  /** Featured entries already forced into the stream (feature 016, research R4); default 0. */
  forcedEntryCount?: number
}

export interface StageDirectorOptions {
  worldMin: number
  worldMax: number
  /** The run's spawn stream: archetype picks and spawn edges. */
  random: Rng
  difficulty?: Difficulty
  /** The run's stage number (1-based). */
  stageNumber: number
  /** The clock reached a boss time: the scene vanishes the enemies, closes the arena, spawns the boss. */
  onBossStart: (bossIndex: 1 | 2 | 3) => void
  /** Fired once when the last boss is killed. */
  onVictory: () => void
  initialState?: StageDirectorInitialState
}

export class StageDirector {
  private readonly scene: Phaser.Scene
  private readonly enemies: EnemyPool
  private readonly player: Player
  private readonly worldMin: number
  private readonly worldMax: number
  private readonly random: Rng
  private readonly difficulty: Difficulty
  private readonly stageNumber: number
  private readonly onBossStart: (bossIndex: 1 | 2 | 3) => void
  private readonly onVictory: () => void

  private readonly clock: StageClockState
  private regularSpawned = 0
  private readonly timeline: readonly TimelineEvent[]
  private eventCursor = 0
  /** Featured entries (in entry order) whose first spawn the stream has already forced. */
  private forcedCount = 0
  /** Dev only (cmd:debug-feature-override): the type every stream draw and event slot spawns; null = the mix. */
  private overrideArchetype: RegularArchetype | null = null
  private stopped = false
  private victoryFired = false

  // Last values sent on run:stage-clock; -1 means nothing was sent yet.
  private lastEmittedSecondMs = -1
  private lastEmittedDisplay: ClockDisplay | null = null
  private lastEmittedBossIndex = -1

  // Reused scratch objects (no allocation per spawn or per event).
  private readonly spawnPoint = { x: 0, y: 0 }
  private readonly eventHeading = { x: 0, y: 0 }
  // The camera view moved back inside the field (feature 020): the spawn geometry stays what the
  // field-sized camera limits give, although a look's edge lets the camera reach past the field.
  private readonly spawnView: ViewRect = { left: 0, top: 0, right: 0, bottom: 0 }
  private readonly eventX: Float32Array
  private readonly eventY: Float32Array
  // Offsets of one swarmer group, written by swarmerOffsets (preallocated for the largest group).
  private readonly groupOffsetX = new Float32Array(SWARMER_GROUP_MAX)
  private readonly groupOffsetY = new Float32Array(SWARMER_GROUP_MAX)

  constructor(scene: Phaser.Scene, enemies: EnemyPool, player: Player, opts: StageDirectorOptions) {
    this.scene = scene
    this.enemies = enemies
    this.player = player
    this.worldMin = opts.worldMin
    this.worldMax = opts.worldMax
    this.random = opts.random
    this.difficulty = opts.difficulty ?? "normal"
    this.stageNumber = opts.stageNumber
    this.onBossStart = opts.onBossStart
    this.onVictory = opts.onVictory

    const initial = opts.initialState
    this.clock = createClock({
      stageTimeMs: initial?.stageTimeMs ?? 0,
      phase: initial?.phase ?? "playing",
      bossIndex: initial?.bossIndex ?? 0,
      bossesKilled: initial?.bossesKilled ?? 0,
    })
    this.regularSpawned = initial?.spawnedRegular ?? 0

    this.timeline = stageTimeline(this.stageNumber, this.difficulty)
    this.eventCursor = initial?.firedEventCount ?? 0
    this.forcedCount = initial?.forcedEntryCount ?? 0
    let largestEventCount = 1
    for (const event of this.timeline) largestEventCount = Math.max(largestEventCount, event.count)
    this.eventX = new Float32Array(largestEventCount)
    this.eventY = new Float32Array(largestEventCount)
  }

  /** Advances the clock and spawns what the schedule says is due. Not called while the scene is paused. */
  update(deltaMs: number): void {
    if (this.stopped || this.clock.phase !== "playing") return

    const clockResult = advanceClock(this.clock, deltaMs, this.stageNumber)
    if (clockResult === "bossStart") {
      // Enemies that were due at the boss minute vanish with the rest: count them as consumed
      // without drawing anything, so the stream continues from the schedule after the fight.
      this.regularSpawned = Math.max(
        this.regularSpawned,
        scheduledSpawnsBy(this.stageNumber, this.difficulty, this.clock.stageTimeMs)
      )
      // Events due at the boss minute vanish with the rest: they are consumed, not fired.
      this.skipEventsUpTo(this.clock.stageTimeMs)
      this.emitClockIfChanged()
      this.onBossStart(this.clock.bossIndex as 1 | 2 | 3)
      return
    }

    this.spawnDue()
    this.fireDueEvents()
    this.emitClockIfChanged()
  }

  /** The scene reports that the boss of the current fight died. Resumes the clock or ends the stage. */
  notifyBossKilled(): void {
    if (this.stopped) return
    const result = onClockBossKilled(this.clock)
    if (result === "victory") {
      if (this.victoryFired) return
      this.victoryFired = true
      this.stopped = true
      this.emitClockIfChanged()
      this.onVictory()
      return
    }
    this.emitClockIfChanged()
  }

  /**
   * Dev only (cmd:debug-jump-to-time, feature 015 T031; FR-047): moves the clock to `stageTimeMs`
   * (kept inside the stage). The regular stream and the timeline move past what is before it, so
   * nothing fires as a burst; enemies already on the field stay. Bosses before it are passed
   * without a kill. Must not be called during a boss fight (the scene guards that).
   */
  jumpTo(stageTimeMs: number): void {
    if (this.stopped) return
    const target = Math.min(
      Math.max(Math.floor(stageTimeMs), 0),
      stageLengthMs(this.stageNumber) - 1
    )
    jumpClockTo(this.clock, target, this.stageNumber)
    this.regularSpawned = scheduledSpawnsBy(this.stageNumber, this.difficulty, target)
    // Entries before the target count as forced: nothing arrives as a burst (feature 016, R4).
    const entries = featuredEntries(this.stageNumber)
    this.forcedCount = 0
    while (this.forcedCount < entries.length && entries[this.forcedCount].entryMs < target) {
      this.forcedCount += 1
    }
    this.eventCursor = 0
    while (
      this.eventCursor < this.timeline.length &&
      this.timeline[this.eventCursor].startMs < target
    ) {
      this.eventCursor += 1
    }
    this.emitClockIfChanged()
  }

  /** Halts all spawning and clock movement (victory, end of run). */
  stop(): void {
    this.stopped = true
  }

  /** Emits the current clock once, even when unchanged (after run:started on a start or a resume). */
  broadcast(): void {
    this.lastEmittedSecondMs = -1
    this.emitClockIfChanged()
  }

  /**
   * The stage time in whole ms. The clock adds fractional frame deltas, but everything that leaves
   * the director (run end, heartbeat, claims) must be an integer: the server rejects a fraction.
   */
  get stageTimeMs(): number {
    return Math.floor(this.clock.stageTimeMs)
  }

  get phase(): StagePhase {
    return this.clock.phase
  }

  get bossIndex(): number {
    return this.clock.bossIndex
  }

  get bossesKilled(): number {
    return this.clock.bossesKilled
  }

  get spawnedRegular(): number {
    return this.regularSpawned
  }

  /** Timeline events fired so far (saved in the snapshot, restored on a resume). */
  get firedEventCount(): number {
    return this.eventCursor
  }

  /** Featured entries already forced into the stream (saved in the snapshot, restored on a resume). */
  get forcedEntryCount(): number {
    return this.forcedCount
  }

  /**
   * Dev only (cmd:debug-spawn-type, feature 016 T026; FR-027): spawns up to `count` enemies of
   * `archetype` at edge spawn points with the stats of the current stage time, as many as fit in
   * the pool. Returns how many were spawned. It does not touch the schedule, so the regular stream
   * continues unchanged. `spawnDebugType("grunt", n)` is the crowd stress test (feature 015).
   */
  spawnDebugType(archetype: RegularArchetype | "splitterCopy", count: number): number {
    const stats = this.debugSpawnStats(archetype)
    let spawnedCount = 0
    while (spawnedCount < count) {
      const enemy = this.enemies.acquire()
      if (!enemy) break
      this.pickEdgeSpawnPoint(this.spawnPoint)
      enemy.spawn({ archetypeId: archetype, x: this.spawnPoint.x, y: this.spawnPoint.y, ...stats })
      spawnedCount += 1
    }
    return spawnedCount
  }

  /**
   * Dev only (cmd:debug-feature-override, feature 016 T026; FR-028): from now on every stream draw
   * and every rush, ring and swarm slot spawns `archetype` instead of the type it drew (the draws
   * still happen, so the stream stays in step); null restores the mix. Mini-bosses stay elites.
   * Not saved: a new run starts without it.
   */
  setOverride(archetype: RegularArchetype | null): void {
    this.overrideArchetype = archetype
  }

  // ─── private ────────────────────────────────────────────────────────────────

  /** Stats of a dev spawn: a splitter copy takes 30% of the splitter's maximum HP at the current stage time and the share of index 0. */
  private debugSpawnStats(archetype: RegularArchetype | "splitterCopy"): EnemyArchetypeStats {
    if (archetype !== "splitterCopy") {
      return scaleEnemyStats(archetype, this.clock.stageTimeMs, this.stageNumber)
    }
    const splitter = scaleEnemyStats("splitter", this.clock.stageTimeMs, this.stageNumber)
    const copy = scaleEnemyStats("splitterCopy", this.clock.stageTimeMs, this.stageNumber)
    return splitterCopyStats(splitter.hp, splitter.xpValue, splitter.goldValue, copy, 0)
  }

  /**
   * Spawns up to MAX_BATCH of the enemies due. When the pool has no room the rest of the due
   * enemies are skipped (no backlog, no draw for a skipped spawn). A swarmer draw fills a whole
   * group of slots: it may run ahead of the schedule, and the stream then waits (research R5).
   */
  private spawnDue(): void {
    const dueTotal = scheduledSpawnsBy(this.stageNumber, this.difficulty, this.clock.stageTimeMs)
    const batchEnd = Math.min(dueTotal, this.regularSpawned + MAX_BATCH)
    while (this.regularSpawned < batchEnd) {
      const slotsUsed = this.spawnOne()
      if (slotsUsed === 0) {
        this.regularSpawned = Math.max(this.regularSpawned, dueTotal)
        return
      }
      this.regularSpawned += slotsUsed
    }
  }

  private skipEventsUpTo(stageTimeMs: number): void {
    while (
      this.eventCursor < this.timeline.length &&
      this.timeline[this.eventCursor].startMs <= stageTimeMs
    ) {
      this.eventCursor += 1
    }
  }

  /** Fires every timeline event whose start time has come, in order, once each. */
  private fireDueEvents(): void {
    while (
      this.eventCursor < this.timeline.length &&
      this.timeline[this.eventCursor].startMs <= this.clock.stageTimeMs
    ) {
      this.fireEvent(this.timeline[this.eventCursor])
      this.eventCursor += 1
    }
  }

  /** Spawns what fits of the event; the rest is skipped (no backlog). */
  private fireEvent(event: TimelineEvent): void {
    if (event.kind === "miniBoss") {
      this.spawnMiniBoss()
      return
    }
    const fitting = Math.min(event.count, this.enemies.freeSlots())
    if (fitting <= 0) return

    const view = this.fittedWorldView()
    const heroX = this.player.container.x
    const heroY = this.player.container.y
    const isRush = event.kind === "rush"
    if (event.kind === "ring") {
      ringPositions(
        event.count,
        heroX,
        heroY,
        this.worldMin + WORLD_PAD,
        this.worldMax - WORLD_PAD,
        this.eventX,
        this.eventY
      )
    } else if (isRush) {
      rushPositions(
        event.count,
        heroX,
        heroY,
        view,
        this.random,
        this.eventX,
        this.eventY,
        this.eventHeading
      )
    } else {
      swarmPositions(event.count, view, this.random, this.eventX, this.eventY)
    }

    for (let index = 0; index < fitting; index++) {
      const enemy = this.enemies.acquire()
      if (!enemy) return
      // The slot always draws its type as usual; the dev override then replaces a regular one.
      const drawnArchetype =
        event.archetype === "mix"
          ? pickArchetype(compositionAt(this.stageNumber, this.clock.stageTimeMs), this.random)
          : event.archetype === "elite"
            ? "elite"
            : event.archetype
      const archetype =
        this.overrideArchetype !== null && drawnArchetype !== "elite"
          ? this.overrideArchetype
          : drawnArchetype
      const stats = scaleEnemyStats(archetype, this.clock.stageTimeMs, this.stageNumber)
      enemy.spawn({
        archetypeId: archetype,
        x: this.eventX[index],
        y: this.eventY[index],
        ...stats,
      })
      if (isRush) enemy.startCharge(this.eventHeading.x, this.eventHeading.y)
    }
  }

  /** One elite at an edge spawn point, with the elite look; its small chest comes on its death. */
  private spawnMiniBoss(): void {
    const enemy = this.enemies.acquire()
    if (!enemy) return
    this.pickEdgeSpawnPoint(this.spawnPoint)
    const stats = scaleEnemyStats("elite", this.clock.stageTimeMs, this.stageNumber)
    enemy.spawn({ archetypeId: "elite", x: this.spawnPoint.x, y: this.spawnPoint.y, ...stats })
    enemy.isElite = true
    enemy.baseTint = ELITE_TINT
    enemy.sprite.setTint(ELITE_TINT)
    enemy.sprite.setScale(enemy.sprite.scaleX * ELITE_SCALE_MULTIPLIER)
  }

  /**
   * Spawns one regular stream draw and returns the scheduled slots it used: 1, a whole swarmer
   * group (members beyond the free slots are skipped but stay consumed), or 0 (nothing drawn) when
   * the pool is full. The draw order is edge point, type, then the group size (research R4, R5).
   */
  private spawnOne(): number {
    // Check for room first: no spawn point and no archetype draw for a spawn that cannot happen.
    const firstEnemy = this.enemies.acquire()
    if (!firstEnemy) return 0

    this.pickEdgeSpawnPoint(this.spawnPoint)
    const stageTimeMs = this.clock.stageTimeMs
    // A forced entry still draws its number, so the stream stays in step (FR-013).
    const drawnArchetype = pickArchetype(compositionAt(this.stageNumber, stageTimeMs), this.random)
    const forcedArchetype = forcedTypeAt(this.stageNumber, stageTimeMs, this.forcedCount)
    if (forcedArchetype !== null) this.forcedCount += 1
    const streamArchetype = forcedArchetype ?? drawnArchetype
    const archetype = this.overrideArchetype ?? streamArchetype
    const stats = scaleEnemyStats(archetype, stageTimeMs, this.stageNumber)

    // A draw that is a swarmer group stays a group of that size under an override (same slots and
    // positions); a swarmer override turns any draw into a group (positions then differ, DEV only).
    if (streamArchetype !== "swarmer" && archetype !== "swarmer") {
      firstEnemy.spawn({
        archetypeId: archetype,
        x: this.spawnPoint.x,
        y: this.spawnPoint.y,
        ...stats,
      })
      return 1
    }

    const groupSize = swarmerGroupSize(this.random)
    swarmerOffsets(groupSize, this.groupOffsetX, this.groupOffsetY)
    const minCoordinate = this.worldMin + WORLD_PAD
    const maxCoordinate = this.worldMax - WORLD_PAD
    let enemy: ReturnType<EnemyPool["acquire"]> = firstEnemy
    for (let member = 0; member < groupSize; member++) {
      if (member > 0) enemy = this.enemies.acquire()
      if (!enemy) break
      enemy.spawn({
        archetypeId: archetype,
        x: Math.min(
          Math.max(this.spawnPoint.x + this.groupOffsetX[member], minCoordinate),
          maxCoordinate
        ),
        y: Math.min(
          Math.max(this.spawnPoint.y + this.groupOffsetY[member], minCoordinate),
          maxCoordinate
        ),
        ...stats,
      })
    }
    return groupSize
  }

  private emitClockIfChanged(): void {
    const secondMs = Math.floor(this.clock.stageTimeMs / MS_PER_SECOND) * MS_PER_SECOND
    const display = clockDisplay(this.clock, this.stageNumber)
    // The coming boss while playing, the current one in a fight (data-model, bridge-ui contract).
    const bossIndex =
      display === "bossFight" ? this.clock.bossIndex : Math.min(this.clock.bossIndex + 1, 3)
    if (
      secondMs === this.lastEmittedSecondMs &&
      display === this.lastEmittedDisplay &&
      bossIndex === this.lastEmittedBossIndex
    ) {
      return
    }
    this.lastEmittedSecondMs = secondMs
    this.lastEmittedDisplay = display
    this.lastEmittedBossIndex = bossIndex
    phaserBridge.emit("run:stage-clock", { stageTimeMs: secondMs, display, bossIndex })
  }

  /** The camera's world view moved back inside the field; the shared scratch rect (no allocation). */
  private fittedWorldView(): ViewRect {
    return fitViewInsideWorld(
      this.scene.cameras.main.worldView,
      this.worldMin,
      this.worldMax,
      this.spawnView
    )
  }

  /**
   * Picks a position just outside the current camera viewport, clamped to world bounds and pushed
   * at least MIN_SPAWN_DIST away from the player. Writes into `out`.
   */
  private pickEdgeSpawnPoint(out: { x: number; y: number }): void {
    const view = this.fittedWorldView()
    const left = view.left - VIEW_MARGIN
    const right = view.right + VIEW_MARGIN
    const top = view.top - VIEW_MARGIN
    const bottom = view.bottom + VIEW_MARGIN

    const edge = Math.floor(this.random() * 4)
    let x: number
    let y: number
    switch (edge) {
      case 0:
        x = left + this.random() * (right - left)
        y = top
        break
      case 1:
        x = right
        y = top + this.random() * (bottom - top)
        break
      case 2:
        x = left + this.random() * (right - left)
        y = bottom
        break
      default:
        x = left
        y = top + this.random() * (bottom - top)
    }

    x = Math.min(Math.max(x, this.worldMin + WORLD_PAD), this.worldMax - WORLD_PAD)
    y = Math.min(Math.max(y, this.worldMin + WORLD_PAD), this.worldMax - WORLD_PAD)

    const heroX = this.player.container.x
    const heroY = this.player.container.y
    const offsetX = x - heroX
    const offsetY = y - heroY
    const distSq = offsetX * offsetX + offsetY * offsetY
    if (distSq < MIN_SPAWN_DIST * MIN_SPAWN_DIST) {
      const length = Math.max(1, Math.sqrt(distSq))
      x = heroX + (offsetX / length) * MIN_SPAWN_DIST
      y = heroY + (offsetY / length) * MIN_SPAWN_DIST
    }
    out.x = x
    out.y = y
  }
}
