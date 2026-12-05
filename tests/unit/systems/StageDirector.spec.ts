import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { describe, it, expect, vi } from "vitest"
import type * as Phaser from "phaser"
import { StageDirector } from "@/game/systems/StageDirector"
import * as spawnPointRules from "@/data/spawnPoints.rules"
import type { StageDirectorOptions } from "@/game/systems/StageDirector"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import { createSceneStub } from "tests/helpers/phaserStub"
import { makeTestRng } from "../../helpers/runRandomFixture"
import { compositionAt, MAX_BATCH, scheduledSpawnsBy } from "@/data/spawnSchedule.rules"
import { splitShare, swarmerOffsets } from "@/data/enemyBehaviour.rules"
import { featuredEntries } from "@/data/featuredTypes.rules"
import {
  SPLITTER_COPIES,
  SPLITTER_COPY_HP_SHARE,
  SWARMER_GROUP_MAX,
  SWARMER_GROUP_RADIUS_PX,
} from "@/data/enemyTypes.config"
import { scaleEnemyStats } from "@/data/enemies.config"
import { bossTimesMs, stageLengthMs } from "@/data/stages.config"
import { stageTimeline } from "@/data/timeline.rules"
import { RING_VIEW_MARGIN_PX, RUSH_SPACING_PX, SWARM_RADIUS_PX } from "@/data/eventShapes.rules"
import {
  MIN_SPAWN_DIST_PX,
  SPAWN_AREA_TRIES,
  SPAWN_OUTER_MARGIN_PX,
  SPAWN_WORLD_PAD_PX,
} from "@/data/spawnPoints.rules"
import { isInView } from "@/data/visibleView.rules"
import type { ViewRect } from "@/data/visibleView.rules"
import { fitViewInsideWorld } from "@/data/spawnView.rules"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { Player } from "@/game/entities/Player"

// Feature 015 T016: this file replaces SpawnDirector.spec.ts (waves replaced by stage time).
//
// Old wave case -> where it went (FR-049):
//   "starts at wave 1 / restoreMode / isBossWave"              -> dropped: no waves; the clock
//                                                                 start and the restore are the
//                                                                 "resume" cases below.
//   "waiting -> break -> next wave", "stop() halts", victory   -> boss start/resume/victory below.
//   "hard spawns faster / 5x quantity / 60 ms interval floor"  -> the schedule rules
//                                                                 (spawnSchedule.spec.ts) and the
//                                                                 hard case below.
//   "boss wave spawns N bosses at once" / "boss wave company"  -> BossDirector (T017); the
//                                                                 director only calls onBossStart.
//   "resume keeps unspawned enemies (spawnedThisWave)"         -> the `spawnedRegular` resume case.
//   "no enemy is thrown away": the pool-full cases are ported (now: skipped, no backlog).
//   "does not stretch short intervals": dropped; spawns come from the closed-form schedule.

const FRAME_MS = 16

const createSpawnEnemyShape = () => ({
  spawn: vi.fn(),
  startCharge: vi.fn(),
  isElite: false,
  sprite: { scaleX: 1, setTint: vi.fn(), setScale: vi.fn() },
})

// With `countAcquired` every acquire takes a slot, so an event meets the cap (T022).
const createSpawnEnemyPool = (
  aliveRef = { current: 0 },
  capacity = 5_000,
  countAcquired = false
) => ({
  countAlive: vi.fn(() => aliveRef.current),
  freeSlots: vi.fn(() => Math.max(0, capacity - aliveRef.current)),
  acquire: vi.fn(() => {
    if (aliveRef.current >= capacity) return null
    if (countAcquired) aliveRef.current += 1
    return createSpawnEnemyShape()
  }),
  release: vi.fn(),
  releaseAll: vi.fn(),
  vanishAll: vi.fn(),
})

interface MakeOpts extends Partial<StageDirectorOptions> {
  aliveRef?: { current: number }
  capacity?: number
  countAcquired?: boolean
  /** Hero position (default 0, 0); the camera view stays where the test puts it. */
  hero?: { x: number; y: number }
  /** Fire the timeline events; by default they are consumed so the tests see the regular stream. */
  withEvents?: boolean
}

/** The stub camera's default view: 800 x 600 centred on the origin. */
const STUB_VIEW: ViewRect = { left: -400, top: -300, right: 400, bottom: 300 }
/**
 * Slack for a distance that comes out of a push onto the 220 px circle: the event positions are
 * stored in Float32Arrays, so a pushed point can read about 1e-4 px short of 220.
 */
const DISTANCE_EPSILON = 1e-3

/**
 * Feature 043 (research R8; FR-022): whether a spawn lies in the spawn area: inside the view grown
 * by SPAWN_OUTER_MARGIN_PX and at least MIN_SPAWN_DIST_PX from the hero.
 */
const inSpawnArea = (
  point: { x: number; y: number },
  view: ViewRect,
  hero: { x: number; y: number } = { x: 0, y: 0 }
): boolean =>
  isInView(point.x, point.y, {
    left: view.left - SPAWN_OUTER_MARGIN_PX,
    top: view.top - SPAWN_OUTER_MARGIN_PX,
    right: view.right + SPAWN_OUTER_MARGIN_PX,
    bottom: view.bottom + SPAWN_OUTER_MARGIN_PX,
  }) && Math.hypot(point.x - hero.x, point.y - hero.y) >= MIN_SPAWN_DIST_PX - DISTANCE_EPSILON

const makeDirector = (opts: MakeOpts = {}) => {
  const scene = createSceneStub()
  const pool = createSpawnEnemyPool(opts.aliveRef, opts.capacity, opts.countAcquired)
  const onBossStart = opts.onBossStart ?? vi.fn()
  const onVictory = opts.onVictory ?? vi.fn()
  const draws = { count: 0 }
  const baseRandom = makeTestRng("spawn")
  const random =
    opts.random ??
    (() => {
      draws.count += 1
      return baseRandom()
    })
  const director = new StageDirector(
    scene as unknown as Phaser.Scene,
    pool as unknown as EnemyPool,
    { container: { x: opts.hero?.x ?? 0, y: opts.hero?.y ?? 0 } } as unknown as Player,
    {
      worldMin: opts.worldMin ?? -1000,
      worldMax: opts.worldMax ?? 1000,
      random,
      difficulty: opts.difficulty ?? "normal",
      stageNumber: opts.stageNumber ?? 1,
      onBossStart,
      onVictory,
      initialState: {
        ...opts.initialState,
        firedEventCount:
          opts.initialState?.firedEventCount ?? (opts.withEvents ? 0 : Number.MAX_SAFE_INTEGER),
      },
    }
  )
  return { director, pool, onBossStart, onVictory, draws, scene }
}

const runFor = (director: StageDirector, totalMs: number, frameMs = FRAME_MS) => {
  for (let elapsed = 0; elapsed < totalMs; elapsed += frameMs) {
    director.update(Math.min(frameMs, totalMs - elapsed))
  }
}

describe("StageDirector - stage time", () => {
  it("reports whole milliseconds, because the server rejects a fraction", () => {
    const { director } = makeDirector()
    director.update(16.6667)
    director.update(16.6667)

    expect(Number.isInteger(director.stageTimeMs)).toBe(true)
    expect(director.stageTimeMs).toBe(33)
  })
})

describe("StageDirector - the regular stream", () => {
  it("has spawned scheduledSpawnsBy(1, normal, 10 s) after 10 s of 16 ms updates", () => {
    const { director, pool } = makeDirector()
    runFor(director, 10_000)
    expect(director.stageTimeMs).toBe(10_000)
    expect(pool.acquire).toHaveBeenCalledTimes(scheduledSpawnsBy(1, "normal", 10_000))
    expect(director.spawnedRegular).toBe(scheduledSpawnsBy(1, "normal", 10_000))
  })

  it("spawns at most MAX_BATCH in one update", () => {
    const { director, pool } = makeDirector()
    // One huge step: thousands are due, the director hands out MAX_BATCH per update.
    director.update(60_000)
    expect(pool.acquire).toHaveBeenCalledTimes(MAX_BATCH)
    director.update(0)
    expect(pool.acquire).toHaveBeenCalledTimes(MAX_BATCH * 2)
  })

  it("spawns more on hard than on normal over the same time", () => {
    const normal = makeDirector({ difficulty: "normal" })
    const hard = makeDirector({ difficulty: "hard" })
    runFor(normal.director, 10_000)
    runFor(hard.director, 10_000)
    expect(hard.pool.acquire.mock.calls.length).toBeGreaterThan(
      normal.pool.acquire.mock.calls.length
    )
    expect(hard.pool.acquire).toHaveBeenCalledTimes(scheduledSpawnsBy(1, "hard", 10_000))
  })

  // Feature 043 (research R8): was "spawns on an edge outside the view"; the regular stream now
  // starts in the spawn area (on screen or up to 100 px beyond it, at least 220 px from the hero).
  it("spawns in the spawn area with stats scaled by the stage time of the spawn", () => {
    const { director, pool } = makeDirector()
    // feature 041 (research R3): at 0.7 enemies a second the first stream enemy is due at about
    // 1.43 s, not by 1 s as at feature 015's 1.2 a second, so the director runs 2 s
    director.update(2_000)
    const first = pool.acquire.mock.results[0].value.spawn.mock.calls[0][0]
    const expected = scaleEnemyStats("grunt", 2_000, 1)
    expect(first.archetypeId).toBe("grunt")
    expect(first.hp).toBe(expected.hp)
    expect(first.moveSpeed).toBe(expected.moveSpeed)
    // The view is -400..400 x -300..300: the point is inside it grown by 100 px, 220 px from the hero.
    expect(inSpawnArea(first, STUB_VIEW)).toBe(true)
  })

  it("picks archetypes by compositionAt (grunt only before 60 s, a mix later)", () => {
    const { director, pool } = makeDirector({ stageNumber: 20 })
    runFor(director, 50_000)
    const early = pool.acquire.mock.results.map((r) => r.value.spawn.mock.calls[0][0].archetypeId)
    expect(new Set(early)).toEqual(new Set(["grunt"]))
    runFor(director, 250_000 - 50_000)
    const all = pool.acquire.mock.results.map((r) => r.value.spawn.mock.calls[0][0].archetypeId)
    const allowed = new Set(
      // feature 016: featured types join from their entry minute (02:00 on stage 20)
      [0, 60_000, 120_000, 180_000].flatMap((t) => compositionAt(20, t).map((e) => e.archetype))
    )
    for (const archetype of all) expect(allowed.has(archetype)).toBe(true)
    expect(new Set(all).size).toBeGreaterThan(1)
  })

  it("is deterministic for the same seed", () => {
    const first = makeDirector()
    const second = makeDirector()
    runFor(first.director, 20_000)
    runFor(second.director, 20_000)
    const positions = (d: typeof first) =>
      d.pool.acquire.mock.results.map((r) => r.value.spawn.mock.calls[0][0])
    expect(positions(first)).toEqual(positions(second))
  })
})

describe("StageDirector - a full pool", () => {
  it("skips scheduled spawns and draws nothing from the spawn stream for them", () => {
    const aliveRef = { current: 5_000 }
    const { director, pool, draws } = makeDirector({ aliveRef })
    runFor(director, 10_000)
    expect(pool.acquire.mock.calls.length).toBeGreaterThan(0)
    expect(pool.acquire.mock.results.every((r) => r.value === null)).toBe(true)
    expect(draws.count).toBe(0)
    // The skipped spawns are counted as consumed.
    expect(director.spawnedRegular).toBe(scheduledSpawnsBy(1, "normal", 10_000))
  })

  it("has no backlog once room appears: only spawns due after that are made", () => {
    const aliveRef = { current: 5_000 }
    const { director, pool } = makeDirector({ aliveRef })
    runFor(director, 10_000)
    aliveRef.current = 0
    pool.acquire.mockClear()
    runFor(director, 1_000)
    const dueAfter = scheduledSpawnsBy(1, "normal", 11_000) - scheduledSpawnsBy(1, "normal", 10_000)
    expect(pool.acquire).toHaveBeenCalledTimes(dueAfter)
  })
})

describe("StageDirector - boss phases", () => {
  const FIRST_BOSS_MS = bossTimesMs(1)[0]

  it("calls onBossStart once at the first boss time and pauses the clock", () => {
    const { director, onBossStart, pool } = makeDirector()
    runFor(director, FIRST_BOSS_MS - 1_000)
    expect(onBossStart).not.toHaveBeenCalled()
    runFor(director, 2_000)
    expect(onBossStart).toHaveBeenCalledTimes(1)
    expect(onBossStart).toHaveBeenCalledWith(1)
    expect(director.stageTimeMs).toBe(FIRST_BOSS_MS)
    expect(director.phase).toBe("bossFight")

    const acquiredBefore = pool.acquire.mock.calls.length
    runFor(director, 30_000)
    expect(director.stageTimeMs).toBe(FIRST_BOSS_MS)
    expect(pool.acquire.mock.calls.length).toBe(acquiredBefore)
    expect(onBossStart).toHaveBeenCalledTimes(1)
  })

  it("resumes at the boss time on notifyBossKilled and continues from scheduledSpawnsBy(boss time)", () => {
    const { director, pool } = makeDirector()
    runFor(director, FIRST_BOSS_MS + 1_000)
    expect(director.spawnedRegular).toBe(scheduledSpawnsBy(1, "normal", FIRST_BOSS_MS))
    director.notifyBossKilled()
    expect(director.phase).toBe("playing")
    expect(director.bossesKilled).toBe(1)
    pool.acquire.mockClear()
    runFor(director, 1_000)
    expect(director.stageTimeMs).toBe(FIRST_BOSS_MS + 1_000)
    expect(pool.acquire).toHaveBeenCalledTimes(
      scheduledSpawnsBy(1, "normal", FIRST_BOSS_MS + 1_000) -
        scheduledSpawnsBy(1, "normal", FIRST_BOSS_MS)
    )
  })

  it("fires onVictory once after boss 3, and never spawns again", () => {
    const { director, onBossStart, onVictory, pool } = makeDirector()
    for (let boss = 1; boss <= 3; boss++) {
      runFor(director, 400_000, 1_000)
      expect(onBossStart).toHaveBeenLastCalledWith(boss)
      director.notifyBossKilled()
    }
    expect(onVictory).toHaveBeenCalledTimes(1)
    director.notifyBossKilled()
    expect(onVictory).toHaveBeenCalledTimes(1)
    pool.acquire.mockClear()
    runFor(director, 10_000)
    expect(pool.acquire).not.toHaveBeenCalled()
  })

  it("holds stage time while it is not updated (the scene is paused)", () => {
    const { director } = makeDirector()
    runFor(director, 5_000)
    const before = director.stageTimeMs
    // A paused scene does not call update(): nothing else moves the clock.
    director.broadcast()
    expect(director.stageTimeMs).toBe(before)
    director.update(FRAME_MS)
    expect(director.stageTimeMs).toBe(before + FRAME_MS)
  })

  it("stop() makes update a no-op and is idempotent", () => {
    const { director, pool } = makeDirector()
    director.stop()
    expect(() => director.stop()).not.toThrow()
    director.update(10_000)
    expect(pool.acquire).not.toHaveBeenCalled()
    expect(director.stageTimeMs).toBe(0)
  })
})

describe("StageDirector - run:stage-clock", () => {
  it("emits once per whole second, never twice for the same values", () => {
    const clockSpy = spyOnBridge("run:stage-clock")
    const { director } = makeDirector()
    runFor(director, 3_000)
    const seconds = clockSpy.mock.calls.map(([payload]) => payload.stageTimeMs)
    expect(seconds).toEqual([0, 1_000, 2_000, 3_000])
    const keys = clockSpy.mock.calls.map(([p]) => `${p.stageTimeMs}|${p.display}|${p.bossIndex}`)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it("emits on the display change to bossWarning and to bossFight", () => {
    const clockSpy = spyOnBridge("run:stage-clock")
    const { director } = makeDirector()
    const bossTime = bossTimesMs(1)[0]
    runFor(director, bossTime - 11_000, 1_000)
    clockSpy.mockClear()
    runFor(director, 1_000, 1_000)
    expect(clockSpy).toHaveBeenLastCalledWith({
      stageTimeMs: bossTime - 10_000,
      display: "bossWarning",
      bossIndex: 1,
    })
    runFor(director, 10_000, 1_000)
    expect(clockSpy).toHaveBeenLastCalledWith({
      stageTimeMs: bossTime,
      display: "bossFight",
      bossIndex: 1,
    })
  })

  it("broadcast() emits the current values once, even when unchanged", () => {
    const clockSpy = spyOnBridge("run:stage-clock")
    const { director } = makeDirector({ initialState: { stageTimeMs: 65_500, spawnedRegular: 10 } })
    director.broadcast()
    expect(clockSpy).toHaveBeenCalledWith({ stageTimeMs: 65_000, display: "playing", bossIndex: 1 })
  })
})

describe("StageDirector - resume", () => {
  it("starts at the saved stage time and spawned count and keeps spawning from there", () => {
    const savedSpawned = scheduledSpawnsBy(1, "normal", 100_000)
    const { director, pool } = makeDirector({
      initialState: { stageTimeMs: 100_000, spawnedRegular: savedSpawned },
    })
    expect(director.stageTimeMs).toBe(100_000)
    expect(director.spawnedRegular).toBe(savedSpawned)
    runFor(director, 1_000)
    expect(pool.acquire).toHaveBeenCalledTimes(
      scheduledSpawnsBy(1, "normal", 101_000) - savedSpawned
    )
  })
})

describe("StageDirector - resume in a boss fight (T030)", () => {
  const BOSS_TWO_MS = bossTimesMs(1)[1]

  it("restores the clock at the boss time in the bossFight phase and spawns nothing", () => {
    const clockSpy = spyOnBridge("run:stage-clock")
    const { director, pool, onBossStart } = makeDirector({
      initialState: {
        stageTimeMs: BOSS_TWO_MS,
        phase: "bossFight",
        bossIndex: 2,
        bossesKilled: 1,
        spawnedRegular: scheduledSpawnsBy(1, "normal", BOSS_TWO_MS),
      },
    })
    expect(director.phase).toBe("bossFight")
    expect(director.stageTimeMs).toBe(BOSS_TWO_MS)
    expect(director.bossIndex).toBe(2)

    runFor(director, 20_000)
    expect(pool.acquire).not.toHaveBeenCalled()
    expect(onBossStart).not.toHaveBeenCalled()
    expect(director.stageTimeMs).toBe(BOSS_TWO_MS)

    director.broadcast()
    expect(clockSpy).toHaveBeenLastCalledWith({
      stageTimeMs: BOSS_TWO_MS,
      display: "bossFight",
      bossIndex: 2,
    })
  })

  it("resumes play after the restored boss dies, from the saved stream position", () => {
    const { director, pool } = makeDirector({
      initialState: {
        stageTimeMs: BOSS_TWO_MS,
        phase: "bossFight",
        bossIndex: 2,
        bossesKilled: 1,
        spawnedRegular: scheduledSpawnsBy(1, "normal", BOSS_TWO_MS),
      },
    })
    director.notifyBossKilled()
    expect(director.phase).toBe("playing")
    expect(director.bossesKilled).toBe(2)
    pool.acquire.mockClear()
    runFor(director, 1_000)
    expect(pool.acquire).toHaveBeenCalledTimes(
      scheduledSpawnsBy(1, "normal", BOSS_TWO_MS + 1_000) -
        scheduledSpawnsBy(1, "normal", BOSS_TWO_MS)
    )
  })

  it("fires onVictory when a restored final-boss fight is reported won", () => {
    const { director, onVictory } = makeDirector({
      initialState: {
        stageTimeMs: bossTimesMs(1)[2],
        phase: "bossFight",
        bossIndex: 3,
        bossesKilled: 3,
      },
    })
    director.notifyBossKilled()
    director.notifyBossKilled()
    expect(onVictory).toHaveBeenCalledTimes(1)
  })

  it("keeps the passed bosses of a jumped run passed (bossIndex from the snapshot)", () => {
    const { director, onBossStart } = makeDirector({
      initialState: { stageTimeMs: 400_000, bossIndex: 1, bossesKilled: 0 },
    })
    runFor(director, 20_000)
    expect(onBossStart).not.toHaveBeenCalled()
    runFor(director, bossTimesMs(1)[1] - 420_000 + 1_000)
    expect(onBossStart).toHaveBeenCalledWith(2)
  })

  it("continues the timeline from firedEventCount, firing no event twice", () => {
    const timeline = stageTimeline(1, "normal")
    const firedBefore = timeline.filter((event) => event.startMs <= 432_000).length
    const { director } = makeDirector({
      withEvents: true,
      initialState: {
        stageTimeMs: 432_000,
        bossIndex: 1,
        spawnedRegular: scheduledSpawnsBy(1, "normal", 432_000),
        firedEventCount: firedBefore,
      },
    })
    expect(director.firedEventCount).toBe(firedBefore)
    runFor(director, 30_000)
    const firedAfter = timeline.filter((event) => event.startMs <= 462_000).length
    expect(director.firedEventCount).toBe(firedAfter)
  })
})

// Feature 015 T031 (research R14; FR-047): the dev jump.
describe("StageDirector - jumpTo (dev)", () => {
  it("sets the clock, the spawned count and the event cursor, and fires nothing as a burst", () => {
    const timeline = stageTimeline(1, "normal")
    const { director, pool } = makeDirector({ withEvents: true })
    pool.acquire.mockClear()

    director.jumpTo(290_000)

    expect(director.stageTimeMs).toBe(290_000)
    expect(director.phase).toBe("playing")
    expect(director.spawnedRegular).toBe(scheduledSpawnsBy(1, "normal", 290_000))
    expect(director.firedEventCount).toBe(
      timeline.filter((event) => event.startMs < 290_000).length
    )
    expect(pool.acquire).not.toHaveBeenCalled()

    // The first update after the jump spawns only what the next frame makes due.
    director.update(FRAME_MS)
    expect(pool.acquire.mock.calls.length).toBeLessThanOrEqual(MAX_BATCH)
  })

  it("lets the boss come at its time after a jump just before it", () => {
    const { director, onBossStart } = makeDirector()
    director.jumpTo(290_000)
    runFor(director, 9_000)
    expect(onBossStart).not.toHaveBeenCalled()
    runFor(director, 2_000)
    expect(onBossStart).toHaveBeenCalledWith(1)
    expect(director.stageTimeMs).toBe(300_000)
  })

  it("marks the passed bosses passed without counting kills", () => {
    const { director, onBossStart } = makeDirector()
    director.jumpTo(400_000)
    expect(director.bossIndex).toBe(1)
    expect(director.bossesKilled).toBe(0)
    runFor(director, 10_000)
    expect(onBossStart).not.toHaveBeenCalled()
  })

  it("emits the new clock at once", () => {
    const clockSpy = spyOnBridge("run:stage-clock")
    const { director } = makeDirector()
    director.jumpTo(65_000)
    expect(clockSpy).toHaveBeenLastCalledWith({
      stageTimeMs: 65_000,
      display: "playing",
      bossIndex: 1,
    })
  })

  it("reports victory with the real kill count after the last boss, even on a jumped run", () => {
    const { director, onVictory } = makeDirector()
    director.jumpTo(bossTimesMs(1)[2] - 5_000)
    runFor(director, 6_000)
    expect(director.phase).toBe("bossFight")
    director.notifyBossKilled()
    expect(director.bossesKilled).toBe(1)
    expect(onVictory).toHaveBeenCalledTimes(1)
  })

  it("clamps the target into the stage", () => {
    const { director } = makeDirector()
    director.jumpTo(5_000_000)
    expect(director.stageTimeMs).toBe(stageLengthMs(1) - 1)
    director.jumpTo(-50)
    expect(director.stageTimeMs).toBe(0)
  })

  it("does nothing once the director is stopped", () => {
    const { director } = makeDirector()
    director.stop()
    director.jumpTo(100_000)
    expect(director.stageTimeMs).toBe(0)
  })
})

// Feature 015 T022 (research R4; FR-018..FR-021): the timeline events.
describe("StageDirector - timeline events", () => {
  const timeline = stageTimeline(1, "normal")
  const indexOfKind = (kind: string) => timeline.findIndex((event) => event.kind === kind)

  // A director whose clock is one frame before event `eventIndex`, with every earlier event
  // consumed and the regular stream ahead of the clock, so only that event spawns.
  const directorBefore = (eventIndex: number, extra: MakeOpts = {}) => {
    const startMs = timeline[eventIndex].startMs
    const made = makeDirector({
      ...extra,
      initialState: {
        stageTimeMs: startMs - 8,
        spawnedRegular: scheduledSpawnsBy(1, "normal", startMs + FRAME_MS),
        firedEventCount: eventIndex,
      },
    })
    made.director.update(FRAME_MS)
    return made
  }
  const spawned = (pool: ReturnType<typeof makeDirector>["pool"]) =>
    pool.acquire.mock.results
      .filter((result) => result.value !== null)
      .map((result) => ({
        enemy: result.value,
        options: result.value.spawn.mock.calls[0][0],
      }))

  it("fires events in order, each exactly once, when startMs <= t", () => {
    const { director } = makeDirector({ withEvents: true })
    expect(director.firedEventCount).toBe(0)
    runFor(director, timeline[0].startMs - 100)
    expect(director.firedEventCount).toBe(0)
    runFor(director, 200)
    expect(director.firedEventCount).toBe(1)
    runFor(director, 5_000)
    const expected = timeline.filter((event) => event.startMs <= director.stageTimeMs).length
    expect(director.firedEventCount).toBe(expected)
  })

  // Feature 043 (research R8): the ring was a 360 px circle; it is now an oval following the view,
  // semi-axes half the 800 x 600 stub view + 40: 440 and 340.
  it("places a ring on an oval around the hero that follows the view", () => {
    const index = indexOfKind("ring")
    const { pool } = directorBefore(index)
    const placed = spawned(pool)
    expect(placed.length).toBe(timeline[index].count)
    const semiAxisX = 400 + RING_VIEW_MARGIN_PX
    const semiAxisY = 300 + RING_VIEW_MARGIN_PX
    for (const { options } of placed) {
      expect(Math.hypot(options.x / semiAxisX, options.y / semiAxisY)).toBeCloseTo(1, 4)
    }
  })

  it("sends a rush as a line of runners with one shared charge heading", () => {
    const index = indexOfKind("rush")
    const { pool } = directorBefore(index)
    const placed = spawned(pool)
    expect(placed.length).toBe(timeline[index].count)
    for (const { options } of placed) expect(options.archetypeId).toBe("runner")
    const first = placed[0].options
    const second = placed[1].options
    expect(Math.hypot(second.x - first.x, second.y - first.y)).toBeCloseTo(RUSH_SPACING_PX, 1)
    const headings = placed.map(({ enemy }) => enemy.startCharge.mock.calls[0])
    for (const heading of headings) expect(heading).toEqual(headings[0])
    expect(Math.hypot(headings[0][0], headings[0][1])).toBeCloseTo(1, 5)
  })

  // Feature 043 (research R8): "a cluster outside the view" became a cluster in the spawn area (its
  // centre 20 px outside the edge).
  it("places a swarm as a cluster in the spawn area", () => {
    const index = indexOfKind("swarm")
    const { pool } = directorBefore(index)
    const placed = spawned(pool)
    expect(placed.length).toBe(timeline[index].count)
    for (const { options } of placed) {
      expect(inSpawnArea(options, STUB_VIEW)).toBe(true)
      expect(
        Math.hypot(options.x - placed[0].options.x, options.y - placed[0].options.y)
      ).toBeLessThanOrEqual(2 * SWARM_RADIUS_PX + 0.01)
    }
  })

  it("spawns a mini-boss as one tinted, 1.5x elite", () => {
    const index = indexOfKind("miniBoss")
    const { pool } = directorBefore(index)
    const placed = spawned(pool)
    expect(placed.length).toBe(1)
    const { enemy, options } = placed[0]
    expect(options.archetypeId).toBe("elite")
    expect(enemy.isElite).toBe(true)
    expect(enemy.sprite.setTint).toHaveBeenCalledWith(0xff8030)
    expect(enemy.sprite.setScale).toHaveBeenCalledWith(1.5)
  })

  it("spawns what fits under the cap and skips the rest", () => {
    const index = indexOfKind("ring")
    const { pool, director } = directorBefore(index, { capacity: 7, countAcquired: true })
    expect(spawned(pool).length).toBe(7)
    expect(director.firedEventCount).toBe(index + 1)
  })

  it("places the same positions for the same seed", () => {
    const index = indexOfKind("swarm")
    const first = spawned(directorBefore(index).pool).map(({ options }) => [options.x, options.y])
    const second = spawned(directorBefore(index).pool).map(({ options }) => [options.x, options.y])
    expect(first).toEqual(second)
  })

  it("fires no event during a boss fight and counts the events up to the boss time as fired", () => {
    const { director, pool } = makeDirector({ withEvents: true })
    runFor(director, bossTimesMs(1)[0] + 1_000, 1_000)
    expect(director.phase).toBe("bossFight")
    const upToBoss = timeline.filter((event) => event.startMs <= bossTimesMs(1)[0]).length
    expect(director.firedEventCount).toBe(upToBoss)
    const acquired = pool.acquire.mock.calls.length
    runFor(director, 60_000, 1_000)
    expect(pool.acquire.mock.calls.length).toBe(acquired)
    expect(director.firedEventCount).toBe(upToBoss)
  })
})

// Feature 020 T008 (research R6; FR-006, SC-005): a look with an edge grows the camera bounds, so
// the raw camera view can reach past the field. The spawn paths use the view moved back inside the
// field, which is what today's camera limits give. "Same random draws" below: two runs of the same
// seeded director, one with the raw view past the edge and one with the fitted view.
describe("StageDirector - spawn view fitted inside the field (feature 020)", () => {
  const WORLD_MIN = -1_000
  const WORLD_MAX = 1_000
  const WORLD_PAD = 48
  const timeline = stageTimeline(1, "normal")
  const indexOfKind = (kind: string) => timeline.findIndex((event) => event.kind === kind)
  type ViewStub = { left: number; right: number; top: number; bottom: number }
  type SpawnPoint = { x: number; y: number }
  /** The default stub view (800 x 600) moved so its right side is 64 px past the field. */
  const PAST_RIGHT: ViewStub = { left: 264, right: 1_064, top: -300, bottom: 300 }
  const FITTED: ViewStub = { left: 200, right: 1_000, top: -300, bottom: 300 }

  const spawnPoints = (pool: ReturnType<typeof makeDirector>["pool"]): SpawnPoint[] =>
    pool.acquire.mock.results
      .filter((result) => result.value !== null)
      .map((result) => result.value.spawn.mock.calls[0][0] as SpawnPoint)

  /** Fires only event `eventIndex` with the camera view set first; returns the spawn points. */
  const fireWithView = (eventIndex: number, view: ViewStub): SpawnPoint[] => {
    const startMs = timeline[eventIndex].startMs
    const { director, pool, scene } = makeDirector({
      initialState: {
        stageTimeMs: startMs - 8,
        spawnedRegular: scheduledSpawnsBy(1, "normal", startMs + FRAME_MS),
        firedEventCount: eventIndex,
      },
    })
    Object.assign(scene.cameras.main.worldView, view)
    director.update(FRAME_MS)
    return spawnPoints(pool)
  }

  it("spawns a mini-boss at the same point as with the fitted view, inside the field", () => {
    const index = indexOfKind("miniBoss")
    const raw = fireWithView(index, PAST_RIGHT)
    expect(raw.length).toBe(1)
    expect(raw).toEqual(fireWithView(index, FITTED))
    expect(raw[0].x).toBeLessThanOrEqual(WORLD_MAX - WORLD_PAD)
  })

  it("spawns the regular stream at the same points as with the fitted view", () => {
    const stream = (view: ViewStub): SpawnPoint[] => {
      const { director, pool, scene } = makeDirector()
      Object.assign(scene.cameras.main.worldView, view)
      runFor(director, 3_000)
      return spawnPoints(pool)
    }
    const raw = stream(PAST_RIGHT)
    expect(raw.length).toBeGreaterThan(0)
    expect(raw).toEqual(stream(FITTED))
    for (const point of raw) expect(point.x).toBeLessThanOrEqual(WORLD_MAX - WORLD_PAD)
  })

  it("places a rush from the fitted view", () => {
    const index = indexOfKind("rush")
    const raw = fireWithView(index, PAST_RIGHT)
    expect(raw.length).toBe(timeline[index].count)
    expect(raw).toEqual(fireWithView(index, FITTED))
  })

  it("places a swarm from the fitted view", () => {
    const index = indexOfKind("swarm")
    const raw = fireWithView(index, PAST_RIGHT)
    expect(raw.length).toBe(timeline[index].count)
    expect(raw).toEqual(fireWithView(index, FITTED))
  })

  // Feature 043 (research R8): the ring now follows the view, the fitted one like the other shapes.
  it("places a ring from the fitted view", () => {
    const index = indexOfKind("ring")
    const raw = fireWithView(index, PAST_RIGHT)
    expect(raw.length).toBe(timeline[index].count)
    expect(raw).toEqual(fireWithView(index, FITTED))
  })

  // T014 (FR-020): the fitted view is written into one scratch rect, never a new object per spawn.
  it("reuses the same spawnView object for 100 edge spawns", () => {
    const { director, scene } = makeDirector()
    Object.assign(scene.cameras.main.worldView, PAST_RIGHT)
    // Feature 043 (research R8): pickEdgeSpawnPoint became pickAreaSpawnPoint(keepOut, out).
    const internals = director as unknown as {
      spawnView: ViewStub
      fittedWorldView: () => ViewStub
      pickAreaSpawnPoint: (keepOut: number, out: SpawnPoint) => void
    }
    const scratchView = internals.spawnView
    const out: SpawnPoint = { x: 0, y: 0 }

    for (let spawn = 0; spawn < 100; spawn++) {
      internals.pickAreaSpawnPoint(0, out)
      expect(internals.spawnView).toBe(scratchView)
      expect(internals.fittedWorldView()).toBe(scratchView)
      expect(out.x).toBeLessThanOrEqual(WORLD_MAX - WORLD_PAD)
    }
    // The fitted view is the moved copy; the camera's own view is left as it was
    expect(scratchView).toEqual(FITTED)
    // feature 020: Phase D feedback: the stub view also carries x/y/width/height now
    expect(scene.cameras.main.worldView).toMatchObject(PAST_RIGHT)
  })

  it("fits a view that lies inside the field to itself (today's results are unchanged)", () => {
    const inside: ViewStub = { left: -400, right: 400, top: -300, bottom: 300 }
    const out: ViewStub = { left: 0, top: 0, right: 0, bottom: 0 }
    expect(fitViewInsideWorld(inside, WORLD_MIN, WORLD_MAX, out)).toEqual(inside)
  })
})

// Feature 015 T026 (research R14): the dev crowd command spawns grunts at the edge points.
// Feature 016 T026 rewrite: `spawnDebugGrunts(count)` became `spawnDebugType("grunt", count)` (R13),
// so these two cases call the new name. Reason: the method was generalized; the behaviour they pin
// (min(count, free slots) grunts outside the view, the count returned) is unchanged.
// Feature 043 (research R8): "outside the view" became "in the spawn area" (FR-022).
describe("StageDirector - debug crowd", () => {
  it("spawns min(count, free slots) grunts in the spawn area and returns how many", () => {
    const { director, pool } = makeDirector({ capacity: 6, countAcquired: true })

    const spawnedCount = director.spawnDebugType("grunt", 10)

    expect(spawnedCount).toBe(6)
    const spawns = pool.acquire.mock.results
      .filter((result) => result.value !== null)
      .map((result) => result.value.spawn.mock.calls[0][0])
    expect(spawns).toHaveLength(6)
    for (const spawn of spawns) {
      expect(spawn.archetypeId).toBe("grunt")
      expect(inSpawnArea(spawn, STUB_VIEW)).toBe(true)
    }
  })

  it("spawns exactly count when there is room", () => {
    const { director } = makeDirector({ countAcquired: true })
    expect(director.spawnDebugType("grunt", 25)).toBe(25)
  })
})

// ─── Feature 016 T015 (research R4, R5; FR-004, FR-013, FR-014) ───────────────────────────────────

const MINUTE_MS = 60_000
const spawnsOf = (pool: ReturnType<typeof makeDirector>["pool"]) =>
  pool.acquire.mock.results
    .filter((result) => result.value !== null)
    .map((result) => result.value.spawn.mock.calls[0][0])

/** A random source that returns `scripted[n]` on call n and 0.5 after that. */
const scriptedRandom = (scripted: readonly number[]) => {
  let calls = 0
  return () => {
    const value = calls < scripted.length ? scripted[calls] : 0.5
    calls += 1
    return value
  }
}

/** Stage 3 at 06:00 (after boss 1) with nothing due, so the next update draws one stream spawn. */
const atStage3Entry = (random: () => number, extra: Partial<MakeOpts> = {}) => {
  const stageTimeMs = 6 * MINUTE_MS
  return makeDirector({
    stageNumber: 3,
    random,
    initialState: {
      stageTimeMs,
      bossIndex: 1,
      bossesKilled: 1,
      spawnedRegular: scheduledSpawnsBy(3, "normal", stageTimeMs + 1_000) - 1,
    },
    ...extra,
  })
}

describe("StageDirector - swarmer groups", () => {
  // Feature 043 (research R8): the draw order of one stream spawn was edge (2 draws), type (1),
  // group size (1). The spawn point of a swarmer group keeps the group radius clear (keepOut), so
  // the type is drawn first: type (1), area point (1 + 2 per try), group size (1).
  const SWARMER_TYPE_DRAW = 0.999
  const SIZE_12_DRAW = 0.99
  // A screen try at (300, 0): 300 px from the hero, clear of 220 + the 40 px group radius.
  const SCREEN_POINT_DRAWS = [0.125, 0.875, 0.5]
  const GROUP_DRAWS = [SWARMER_TYPE_DRAW, ...SCREEN_POINT_DRAWS, SIZE_12_DRAW]

  it("spawns one group at one area point, drawing the size after the point", () => {
    const { director, pool } = atStage3Entry(scriptedRandom(GROUP_DRAWS))
    const dueBefore = scheduledSpawnsBy(3, "normal", 6 * MINUTE_MS + 1_000)

    director.update(1_000)

    const spawns = spawnsOf(pool)
    expect(spawns).toHaveLength(12)
    expect(spawns.every((spawn) => spawn.archetypeId === "swarmer")).toBe(true)
    // The group exceeds MAX_BATCH and still spawns whole.
    expect(spawns.length).toBeGreaterThan(MAX_BATCH)
    const offsetX = new Float32Array(SWARMER_GROUP_MAX)
    const offsetY = new Float32Array(SWARMER_GROUP_MAX)
    swarmerOffsets(12, offsetX, offsetY)
    // The group sits around the area point (300, 0).
    expect(spawns[0].x - offsetX[0]).toBeCloseTo(300, 3)
    expect(spawns[0].y - offsetY[0]).toBeCloseTo(0, 3)
    spawns.forEach((spawn, member) => {
      expect(spawn.x - spawns[0].x).toBeCloseTo(offsetX[member] - offsetX[0], 3)
      expect(spawn.y - spawns[0].y).toBeCloseTo(offsetY[member] - offsetY[0], 3)
    })
    // The group took 12 slots: one past the schedule's 1 pending slot.
    expect(director.spawnedRegular).toBe(dueBefore - 1 + 12)
  })

  it("then waits until the schedule has caught up with the slots the group used", () => {
    const { director, pool } = atStage3Entry(scriptedRandom(GROUP_DRAWS))
    director.update(1_000)
    const acquiredAfterGroup = pool.acquire.mock.calls.length

    // 11 slots ahead of the schedule at about 0.7 x the stage multiplier a second at this point (feature 041: it was 1.2 x): still waiting.
    runFor(director, 4_000)
    expect(pool.acquire.mock.calls.length).toBe(acquiredAfterGroup)
    expect(director.spawnedRegular).toBeGreaterThan(
      scheduledSpawnsBy(3, "normal", director.stageTimeMs)
    )

    runFor(director, 30_000)
    expect(pool.acquire.mock.calls.length).toBeGreaterThan(acquiredAfterGroup)
  })

  it("spawns only the members that fit and keeps every slot consumed", () => {
    const { director, pool } = atStage3Entry(scriptedRandom(GROUP_DRAWS), {
      capacity: 4,
      countAcquired: true,
    })
    const dueBefore = scheduledSpawnsBy(3, "normal", 6 * MINUTE_MS + 1_000)

    director.update(1_000)

    expect(spawnsOf(pool)).toHaveLength(4)
    expect(director.spawnedRegular).toBe(dueBefore - 1 + 12)
  })

  it("a swarmer drawn in an event is one swarmer (events place their own positions)", () => {
    const timeline = stageTimeline(3, "normal")
    const event = timeline.find(
      (candidate) =>
        (candidate.kind === "ring" || candidate.kind === "swarm") &&
        candidate.archetype === "mix" &&
        candidate.startMs >= 6 * MINUTE_MS
    )
    expect(event).toBeDefined()
    if (!event) return
    const bossesPassed = bossTimesMs(3).filter((bossTime) => bossTime <= event.startMs).length
    // A draw of 0.99999 picks the last entry of the mix, which is the swarmer on stage 3.
    const { director, pool } = makeDirector({
      stageNumber: 3,
      random: () => 0.99999,
      initialState: {
        stageTimeMs: event.startMs - 100,
        bossIndex: bossesPassed,
        bossesKilled: bossesPassed,
        spawnedRegular: scheduledSpawnsBy(3, "normal", event.startMs + 200),
        firedEventCount: timeline.indexOf(event),
        forcedEntryCount: 1,
      },
    })

    director.update(200)

    const spawns = spawnsOf(pool)
    expect(spawns).toHaveLength(event.count)
    expect(spawns.every((spawn) => spawn.archetypeId === "swarmer")).toBe(true)
  })
})

describe("StageDirector - featured types in events", () => {
  it("ring and swarm events draw featured types after the entry minute", () => {
    const events = stageTimeline(9, "normal").filter(
      (event) => (event.kind === "ring" || event.kind === "swarm") && event.archetype === "mix"
    )
    const late = events.filter((event) => event.startMs >= 6 * MINUTE_MS)
    expect(late.length).toBeGreaterThan(0)
    const featured = new Set(["swarmer", "shaman", "bomber"])
    const seen = new Set<string>()
    for (const event of late) {
      const eventIndex = stageTimeline(9, "normal").indexOf(event)
      const { director, pool } = makeDirector({
        stageNumber: 9,
        initialState: {
          stageTimeMs: event.startMs - 100,
          bossIndex: 1,
          bossesKilled: 1,
          spawnedRegular: scheduledSpawnsBy(9, "normal", event.startMs + 200),
          firedEventCount: eventIndex,
          forcedEntryCount: 3,
        },
      })
      director.update(200)
      const allowed = new Set(compositionAt(9, event.startMs).map((entry) => entry.archetype))
      for (const spawn of spawnsOf(pool)) {
        expect(allowed.has(spawn.archetypeId)).toBe(true)
        if (featured.has(spawn.archetypeId)) seen.add(spawn.archetypeId)
      }
    }
    expect(seen.size).toBeGreaterThan(0)
  })

  it("gives the same types and positions for the same seed", () => {
    const run = () => {
      const { director, pool } = makeDirector({
        stageNumber: 9,
        withEvents: true,
        initialState: {
          stageTimeMs: 118_000,
          spawnedRegular: scheduledSpawnsBy(9, "normal", 118_000),
        },
      })
      runFor(director, 100_000)
      return spawnsOf(pool)
    }
    const first = run()
    expect(first.some((spawn) => spawn.archetypeId === "swarmer")).toBe(true)
    expect(run()).toEqual(first)
  })
})

describe("StageDirector - guaranteed first spawn of a featured type (FR-013, SC-001)", () => {
  /** Runs 16 ms frames from `fromMs` until the first spawn at or after `entryMs`; returns it. */
  const firstSpawnFrom = (
    stageNumber: number,
    entryMs: number,
    forcedEntryCount: number,
    boss: { bossIndex: number } = { bossIndex: 0 }
  ) => {
    const { director, pool, draws } = makeDirector({
      stageNumber,
      initialState: {
        stageTimeMs: entryMs - 500,
        bossIndex: boss.bossIndex,
        bossesKilled: boss.bossIndex,
        spawnedRegular: scheduledSpawnsBy(stageNumber, "normal", entryMs - 500),
        forcedEntryCount,
      },
    })
    for (let frame = 0; frame < 200; frame++) {
      const acquiredBefore = pool.acquire.mock.calls.length
      const drawsBefore = draws.count
      director.update(FRAME_MS)
      if (pool.acquire.mock.calls.length > acquiredBefore && director.stageTimeMs >= entryMs) {
        return {
          director,
          archetype: pool.acquire.mock.results[acquiredBefore].value.spawn.mock.calls[0][0]
            .archetypeId as string,
          spawned: pool.acquire.mock.calls.length - acquiredBefore,
          drawsOfThatFrame: draws.count - drawsBefore,
        }
      }
    }
    throw new Error("no spawn after the entry minute")
  }

  it("spawns a swarmer group first on stage 3 at 06:00", () => {
    const first = firstSpawnFrom(3, 6 * MINUTE_MS, 0, { bossIndex: 1 })
    expect(first.archetype).toBe("swarmer")
    expect(first.spawned).toBeGreaterThanOrEqual(8)
    expect(first.director.forcedEntryCount).toBe(1)
  })

  it("spawns swarmer, shaman and bomber first at 02:00, 03:00 and 06:00 on stage 9", () => {
    expect(firstSpawnFrom(9, 2 * MINUTE_MS, 0).archetype).toBe("swarmer")
    expect(firstSpawnFrom(9, 3 * MINUTE_MS, 1).archetype).toBe("shaman")
    expect(firstSpawnFrom(9, 6 * MINUTE_MS, 2, { bossIndex: 1 }).archetype).toBe("bomber")
  })

  // Feature 043 (research R8): the spawn point now draws 1 + 2 per try (was 2), so the frame draws
  // type (1) + part (1) + 2 per try: an even count from 4 to 2 + 2 x SPAWN_AREA_TRIES. Without the
  // pickArchetype number the count would be odd.
  it("still consumes one pickArchetype number: type (1) + area point (1 + 2 per try) for a forced shaman", () => {
    const first = firstSpawnFrom(9, 3 * MINUTE_MS, 1)
    expect(first.spawned).toBe(1)
    expect(first.drawsOfThatFrame % 2).toBe(0)
    expect(first.drawsOfThatFrame).toBeGreaterThanOrEqual(4)
    expect(first.drawsOfThatFrame).toBeLessThanOrEqual(2 + 2 * SPAWN_AREA_TRIES)
  })

  it("leaves the entry pending while the pool is full", () => {
    const aliveRef = { current: 5_000 }
    const entryMs = 2 * MINUTE_MS
    const { director, pool } = makeDirector({
      stageNumber: 9,
      aliveRef,
      initialState: {
        stageTimeMs: entryMs - 500,
        spawnedRegular: scheduledSpawnsBy(9, "normal", entryMs - 500),
      },
    })
    runFor(director, 4_000)
    expect(director.forcedEntryCount).toBe(0)
    expect(spawnsOf(pool)).toHaveLength(0)

    aliveRef.current = 0
    runFor(director, 3_000)
    expect(spawnsOf(pool)[0].archetypeId).toBe("swarmer")
    expect(director.forcedEntryCount).toBe(1)
  })

  it("forces the type of an entry minute inside a boss quiet window after the fight", () => {
    // Stage 4: the swarmer started on stage 3, so its entry is 06:00 - 1 min = 05:00 = boss 1.
    expect(featuredEntries(4)[0]).toEqual({ archetype: "swarmer", entryMs: 5 * MINUTE_MS })
    const onBossStart = vi.fn()
    const { director, pool } = makeDirector({
      stageNumber: 4,
      onBossStart,
      initialState: {
        stageTimeMs: 5 * MINUTE_MS - 2_000,
        spawnedRegular: scheduledSpawnsBy(4, "normal", 5 * MINUTE_MS - 2_000),
      },
    })
    runFor(director, 3_000)
    expect(onBossStart).toHaveBeenCalledTimes(1)
    const spawnedBeforeBoss = spawnsOf(pool).length
    expect(director.forcedEntryCount).toBe(0)

    director.notifyBossKilled()
    runFor(director, 3_000)

    const after = spawnsOf(pool).slice(spawnedBeforeBoss)
    expect(after.length).toBeGreaterThanOrEqual(8)
    expect(after[0].archetypeId).toBe("swarmer")
    expect(director.forcedEntryCount).toBe(1)
  })

  it("round-trips forcedEntryCount through the initial state and jumpTo", () => {
    const { director } = makeDirector({
      stageNumber: 9,
      initialState: { stageTimeMs: 200_000, forcedEntryCount: 2 },
    })
    expect(director.forcedEntryCount).toBe(2)

    director.jumpTo(2 * MINUTE_MS)
    expect(director.forcedEntryCount).toBe(0)
    director.jumpTo(2 * MINUTE_MS + 1)
    expect(director.forcedEntryCount).toBe(1)
    director.jumpTo(150_000)
    expect(director.forcedEntryCount).toBe(1)
    director.jumpTo(400_000)
    expect(director.forcedEntryCount).toBe(3)
  })
})

// ─── Feature 016 T026 (research R13; FR-027, FR-028): the dev spawn and the feature override ──────

describe("StageDirector - spawnDebugType", () => {
  // Feature 043 (research R8): "at edge points ... outside the view" became "in the spawn area".
  it("spawns count of the type in the spawn area with the current stage-time stats", () => {
    const { director, pool } = makeDirector({
      stageNumber: 12,
      countAcquired: true,
      initialState: { stageTimeMs: 4 * MINUTE_MS },
    })

    expect(director.spawnDebugType("shaman", 10)).toBe(10)

    const spawns = spawnsOf(pool)
    expect(spawns).toHaveLength(10)
    const stats = scaleEnemyStats("shaman", 4 * MINUTE_MS, 12)
    for (const spawn of spawns) {
      expect(spawn).toMatchObject({ archetypeId: "shaman", ...stats })
      expect(inSpawnArea(spawn, STUB_VIEW)).toBe(true)
    }
  })

  it("stops at the cap and leaves the schedule untouched", () => {
    const { director, pool } = makeDirector({
      stageNumber: 3,
      capacity: 4,
      countAcquired: true,
      initialState: { stageTimeMs: 30_000, spawnedRegular: 7 },
    })

    expect(director.spawnDebugType("bomber", 50)).toBe(4)

    expect(spawnsOf(pool)).toHaveLength(4)
    expect(director.spawnedRegular).toBe(7)
  })

  it("spawns a swarmer request as single swarmers (the count is the count)", () => {
    const { director, pool } = makeDirector({ stageNumber: 3, countAcquired: true })
    expect(director.spawnDebugType("swarmer", 10)).toBe(10)
    const spawns = spawnsOf(pool)
    expect(spawns).toHaveLength(10)
    expect(spawns.every((spawn) => spawn.archetypeId === "swarmer")).toBe(true)
  })

  it("gives a splitterCopy 30% of the splitter's current HP and the share of index 0", () => {
    const { director, pool } = makeDirector({
      stageNumber: 20,
      countAcquired: true,
      initialState: { stageTimeMs: 7 * MINUTE_MS },
    })

    director.spawnDebugType("splitterCopy", 1)

    const splitter = scaleEnemyStats("splitter", 7 * MINUTE_MS, 20)
    const copy = spawnsOf(pool)[0]
    expect(copy.archetypeId).toBe("splitterCopy")
    expect(copy.hp).toBe(Math.round(SPLITTER_COPY_HP_SHARE * splitter.hp))
    expect(copy.xpValue).toBe(splitShare(splitter.xpValue, SPLITTER_COPIES, 0))
    expect(copy.goldValue).toBe(splitShare(splitter.goldValue, SPLITTER_COPIES, 0))
  })
})

describe("StageDirector - feature override", () => {
  /** Runs a stage 9 stretch from 118 s (the swarmer enters at 02:00) with every event firing. */
  const runStage9 = (override: Parameters<StageDirector["setOverride"]>[0]) => {
    const { director, pool } = makeDirector({
      stageNumber: 9,
      withEvents: true,
      initialState: {
        stageTimeMs: 118_000,
        spawnedRegular: scheduledSpawnsBy(9, "normal", 118_000),
      },
    })
    director.setOverride(override)
    runFor(director, 150_000)
    return { director, spawns: spawnsOf(pool) }
  }

  it("makes every stream draw and event slot that type, with the same count and positions", () => {
    const plain = runStage9(null)
    const forced = runStage9("grunt")

    // The plain run has swarmer groups, so the override must keep their slots (FR-028).
    expect(plain.spawns.some((spawn) => spawn.archetypeId === "swarmer")).toBe(true)
    expect(forced.spawns.length).toBe(plain.spawns.length)
    expect(forced.director.spawnedRegular).toBe(plain.director.spawnedRegular)
    expect(forced.spawns.map((spawn) => [spawn.x, spawn.y])).toEqual(
      plain.spawns.map((spawn) => [spawn.x, spawn.y])
    )
    for (let index = 0; index < forced.spawns.length; index++) {
      const expected = plain.spawns[index].archetypeId === "elite" ? "elite" : "grunt"
      expect(forced.spawns[index].archetypeId).toBe(expected)
    }
  })

  it("keeps mini-bosses elites", () => {
    const forced = runStage9("shaman")
    const plain = runStage9(null)
    const elitesOf = (spawns: ReturnType<typeof spawnsOf>) =>
      spawns.filter((spawn) => spawn.archetypeId === "elite").length
    expect(elitesOf(plain.spawns)).toBeGreaterThan(0)
    expect(elitesOf(forced.spawns)).toBe(elitesOf(plain.spawns))
  })

  it("restores the mix on setOverride(null)", () => {
    const plain = runStage9(null)
    const { director, pool } = makeDirector({
      stageNumber: 9,
      withEvents: true,
      initialState: {
        stageTimeMs: 118_000,
        spawnedRegular: scheduledSpawnsBy(9, "normal", 118_000),
      },
    })
    director.setOverride("grunt")
    director.setOverride(null)
    runFor(director, 150_000)
    expect(spawnsOf(pool)).toEqual(plain.spawns)
  })

  it("spawns swarmer groups for a swarmer override: they draw a size and consume slots", () => {
    // Stage 1 draws grunts only; the override turns the first stream draw into a whole group.
    const { director, pool } = makeDirector({ stageNumber: 1 })
    director.setOverride("swarmer")
    // feature 041 (research R3): the first stream draw is due at about 1.43 s at 0.7 enemies a
    // second (none by 1 s), so the director runs 2 s
    const dueBefore = scheduledSpawnsBy(1, "normal", 2_000)

    director.update(2_000)

    const spawns = spawnsOf(pool)
    expect(spawns.length).toBeGreaterThanOrEqual(8)
    expect(spawns.length).toBeLessThanOrEqual(SWARMER_GROUP_MAX)
    expect(spawns.every((spawn) => spawn.archetypeId === "swarmer")).toBe(true)
    // Only the group spawned (it is larger than what was due): it consumed one slot per member.
    expect(dueBefore).toBeLessThan(spawns.length)
    expect(director.spawnedRegular).toBe(spawns.length)
  })

  it("lets a pending guaranteed entry advance on its draw while the override decides the type", () => {
    // Stage 9: the shaman entry (03:00) is pending (forcedEntryCount 1); the override is a grunt.
    const entryMs = 3 * MINUTE_MS
    const { director, pool } = makeDirector({
      stageNumber: 9,
      initialState: {
        stageTimeMs: entryMs - 500,
        spawnedRegular: scheduledSpawnsBy(9, "normal", entryMs - 500),
        forcedEntryCount: 1,
      },
    })
    director.setOverride("grunt")

    runFor(director, 3_000)

    expect(director.forcedEntryCount).toBe(2)
    expect(spawnsOf(pool)[0].archetypeId).toBe("grunt")
  })
})

// Feature 034 T012 (research R7; SC-002): the spawn sequence of today's code, pinned before the
// spawn clamp. Fixed seed, hero at (0, 0) in the middle of the map, stages 1 and 50, normal and
// hard: (1) the regular stream up to the first boss minute, (2) every timeline event fired on its
// own. Each record is [stage time ms, archetype, x, y] (an event record also keeps the shared
// charge heading of a rush); the fixture stores the count, a digest of all records and the first
// records, which is enough to see what moved. The committed test only compares; regenerate with
// UPDATE_FIXTURE=1 on the code you want to pin. Regenerating now needs code that clamps: the bounds
// check in `harvest` fails on pre-034 code.
// Feature 041 (research R3, R5): regenerated with UPDATE_FIXTURE=1 twice. T002, the new arrival
// rate (0.7 a second for 30 s, 2 a second at 2:00): the stream records up to the first boss minute
// moved (stage 1 normal 479 -> 526), the event records did not. T003, the first mini-boss at 3:00:
// only the mini-boss records moved (stage 1 from 60, 150, ... 871 s to 180, 270, ... 810 s); the
// stream and the rush, ring and swarm records did not.
// Feature 043 T011 (research R8): regenerated once with UPDATE_FIXTURE=1 after T010 and T011.
// Enemies now start on screen or up to 100 px off it (areaSpawnPoint, 1 + 2 draws per try instead
// of 2, the type drawn before the point), the ring is an oval following the view, long rushes are
// packed in rows and the swarm sits 20 px outside the edge: the positions and the spawn-stream
// draws moved. The times and kinds of the records are those of feature 041.
describe("StageDirector - spawn sequence fixture (feature 034)", () => {
  const FIXTURE_PATH = "tests/unit/systems/fixtures/stageDirectorSpawns034.json"
  const HEAD_RECORDS = 200
  const EVENT_HEAD_RECORDS = 3
  const RUNS = [
    { stage: 1, difficulty: "normal" },
    { stage: 1, difficulty: "hard" },
    { stage: 50, difficulty: "normal" },
    { stage: 50, difficulty: "hard" },
  ] as const

  type SpawnRecord = (string | number)[]
  interface Summary {
    count: number
    digest: string
    head: SpawnRecord[]
  }
  type PoolStub = ReturnType<typeof makeDirector>["pool"]

  const summarise = (records: SpawnRecord[], headLength: number): Summary => ({
    count: records.length,
    digest: createHash("sha1").update(JSON.stringify(records)).digest("hex"),
    head: records.slice(0, headLength),
  })

  // A coordinate outside the spawn area or on its margin is recorded as "out": the old rush and
  // swarm shapes did start enemies outside the map (spec FR-001), and the clamp rightly moves
  // those onto the margin. Every coordinate strictly inside must stay bit for bit the same (FR-004).
  // The test director's world is -1000..1000 (see makeDirector).
  const FIXTURE_WORLD_MAX_PX = 1_000
  const SPAWN_LIMIT = FIXTURE_WORLD_MAX_PX - SPAWN_WORLD_PAD_PX
  const insideOrMarked = (value: number): number | string =>
    Math.abs(value) < SPAWN_LIMIT ? value : "out"

  /** The spawns made since `from` (an index into the acquire results), tagged with the stage time. */
  const harvest = (
    pool: PoolStub,
    from: number,
    stageTimeMs: number,
    records: SpawnRecord[]
  ): number => {
    const results = pool.acquire.mock.results
    for (let index = from; index < results.length; index++) {
      const enemy = results[index].value
      if (enemy === null) continue
      const options = enemy.spawn.mock.calls[0][0]
      expect(Math.abs(options.x)).toBeLessThanOrEqual(SPAWN_LIMIT)
      expect(Math.abs(options.y)).toBeLessThanOrEqual(SPAWN_LIMIT)
      const record: SpawnRecord = [
        stageTimeMs,
        options.archetypeId,
        insideOrMarked(options.x),
        insideOrMarked(options.y),
      ]
      const charge = enemy.startCharge.mock.calls[0]
      if (charge) record.push(charge[0], charge[1])
      records.push(record)
    }
    return results.length
  }

  const recordStream = (stage: number, difficulty: "normal" | "hard"): Summary => {
    const { director, pool } = makeDirector({ stageNumber: stage, difficulty })
    const records: SpawnRecord[] = []
    let harvested = 0
    const endMs = bossTimesMs(stage)[0] - FRAME_MS
    for (let elapsed = 0; elapsed < endMs; elapsed += FRAME_MS) {
      director.update(Math.min(FRAME_MS, endMs - elapsed))
      harvested = harvest(pool, harvested, director.stageTimeMs, records)
    }
    return summarise(records, HEAD_RECORDS)
  }

  const recordEvents = (stage: number, difficulty: "normal" | "hard") =>
    stageTimeline(stage, difficulty).map((event, eventIndex) => {
      const startMs = event.startMs
      const { director, pool } = makeDirector({
        stageNumber: stage,
        difficulty,
        initialState: {
          stageTimeMs: startMs - 8,
          spawnedRegular: scheduledSpawnsBy(stage, difficulty, startMs + FRAME_MS),
          firedEventCount: eventIndex,
        },
      })
      director.update(FRAME_MS)
      const records: SpawnRecord[] = []
      harvest(pool, 0, director.stageTimeMs, records)
      return { kind: event.kind, startMs, ...summarise(records, EVENT_HEAD_RECORDS) }
    })

  const recordAll = () => {
    const runs: Record<string, { stream: Summary; events: ReturnType<typeof recordEvents> }> = {}
    for (const { stage, difficulty } of RUNS) {
      runs[`stage${stage}-${difficulty}`] = {
        stream: recordStream(stage, difficulty),
        events: recordEvents(stage, difficulty),
      }
    }
    return runs
  }

  it("matches the spawn sequence recorded before the spawn clamp", () => {
    const recorded = recordAll()
    if (process.env.UPDATE_FIXTURE) {
      if (!existsSync(dirname(FIXTURE_PATH))) mkdirSync(dirname(FIXTURE_PATH), { recursive: true })
      writeFileSync(FIXTURE_PATH, JSON.stringify(recorded))
    }
    const pinned = JSON.parse(readFileSync(FIXTURE_PATH, "utf8"))
    for (const name of Object.keys(pinned)) {
      expect(recorded[name].stream, `${name} stream`).toEqual(pinned[name].stream)
      expect(recorded[name].events, `${name} events`).toEqual(pinned[name].events)
    }
    expect(Object.keys(recorded)).toEqual(Object.keys(pinned))
    expect(recorded["stage1-normal"].stream.count).toBeGreaterThan(200)
  })
})

// Feature 034 T013 (research R7; FR-001..FR-003): with the hero 100 px from the borders (at each
// corner and each edge midpoint) and the camera view centred on him, no spawn kind may start an
// enemy outside the spawn area. The push-out to 220 px from the hero only leaves the map when the
// hero is between about 48 and 268 px from a border, so 100 px exercises it.
describe("StageDirector - spawns near the map border (feature 034)", () => {
  const WORLD_MIN = -1_000
  const WORLD_MAX = 1_000
  const SPAWN_MIN = WORLD_MIN + 48
  const SPAWN_MAX = WORLD_MAX - 48
  const NEAR = 900
  const HEROES = [
    { name: "top-left corner", x: -NEAR, y: -NEAR },
    { name: "top-right corner", x: NEAR, y: -NEAR },
    { name: "bottom-left corner", x: -NEAR, y: NEAR },
    { name: "bottom-right corner", x: NEAR, y: NEAR },
    { name: "top edge", x: 0, y: -NEAR },
    { name: "bottom edge", x: 0, y: NEAR },
    { name: "left edge", x: -NEAR, y: 0 },
    { name: "right edge", x: NEAR, y: 0 },
  ]
  const timeline = stageTimeline(1, "normal")
  type SpawnPoint = { x: number; y: number }

  const centreView = (scene: ReturnType<typeof makeDirector>["scene"], hero: SpawnPoint) => {
    Object.assign(scene.cameras.main.worldView, {
      x: hero.x - 400,
      y: hero.y - 300,
      left: hero.x - 400,
      right: hero.x + 400,
      top: hero.y - 300,
      bottom: hero.y + 300,
    })
  }

  const spawnPointsOf = (pool: ReturnType<typeof makeDirector>["pool"]): SpawnPoint[] =>
    pool.acquire.mock.results
      .filter((result) => result.value !== null)
      .map((result) => result.value.spawn.mock.calls[0][0] as SpawnPoint)

  const expectInsideSpawnArea = (points: SpawnPoint[]) => {
    expect(points.length).toBeGreaterThan(0)
    for (const point of points) {
      expect(point.x).toBeGreaterThanOrEqual(SPAWN_MIN)
      expect(point.x).toBeLessThanOrEqual(SPAWN_MAX)
      expect(point.y).toBeGreaterThanOrEqual(SPAWN_MIN)
      expect(point.y).toBeLessThanOrEqual(SPAWN_MAX)
    }
  }

  /** Fires only the first event of `kind`, one frame before it is due. */
  const fireEvent = (kind: string, hero: SpawnPoint) => {
    const eventIndex = timeline.findIndex((event) => event.kind === kind)
    const startMs = timeline[eventIndex].startMs
    const made = makeDirector({
      hero,
      initialState: {
        stageTimeMs: startMs - 8,
        spawnedRegular: scheduledSpawnsBy(1, "normal", startMs + FRAME_MS),
        firedEventCount: eventIndex,
      },
    })
    centreView(made.scene, hero)
    made.director.update(FRAME_MS)
    return made
  }

  for (const hero of HEROES) {
    describe(`hero at the ${hero.name}`, () => {
      it("keeps the regular stream inside the spawn area", () => {
        const { director, pool, scene } = makeDirector({ hero })
        centreView(scene, hero)
        runFor(director, 20_000)
        expectInsideSpawnArea(spawnPointsOf(pool))
      })

      it("keeps a swarmer group inside the spawn area", () => {
        const { director, pool, scene } = makeDirector({ hero })
        centreView(scene, hero)
        director.setOverride("swarmer")
        runFor(director, 20_000)
        expectInsideSpawnArea(spawnPointsOf(pool))
      })

      it("keeps a mini-boss inside the spawn area", () => {
        expectInsideSpawnArea(spawnPointsOf(fireEvent("miniBoss", hero).pool))
      })

      it("keeps a rush inside the spawn area", () => {
        expectInsideSpawnArea(spawnPointsOf(fireEvent("rush", hero).pool))
      })

      it("keeps a swarm inside the spawn area", () => {
        expectInsideSpawnArea(spawnPointsOf(fireEvent("swarm", hero).pool))
      })

      it("keeps a ring inside the spawn area", () => {
        expectInsideSpawnArea(spawnPointsOf(fireEvent("ring", hero).pool))
      })

      it("keeps DEV spawns inside the spawn area", () => {
        const { director, pool, scene } = makeDirector({ hero })
        centreView(scene, hero)
        director.spawnDebugType("grunt", 200)
        expectInsideSpawnArea(spawnPointsOf(pool))
      })
    })
  }
})

// Feature 043 T010 (research R8; FR-022, SC-007): on a phone view (390 x 844) and a desktop view
// (1920 x 1080) centred on a hero away from the border, every regular spawn (swarmer group members
// included), mini-boss and DEV spawn lies inside the view grown by 100 px and at least 220 px from
// the hero. The 1,000-seed check of the rule itself is in spawnPoints.spec.ts.
describe("StageDirector - spawns start in view or just off it (feature 043)", () => {
  const WORLD_MIN = -1_500
  const WORLD_MAX = 1_500
  const HERO = { x: 140, y: -60 }
  const VIEWS = [
    { name: "phone", width: 390, height: 844 },
    { name: "desktop", width: 1_920, height: 1_080 },
  ]
  type SpawnPoint = { x: number; y: number }

  const viewAroundHero = (width: number, height: number): ViewRect => ({
    left: HERO.x - width / 2,
    top: HERO.y - height / 2,
    right: HERO.x + width / 2,
    bottom: HERO.y + height / 2,
  })

  const setView = (scene: ReturnType<typeof makeDirector>["scene"], view: ViewRect) => {
    Object.assign(scene.cameras.main.worldView, {
      ...view,
      x: view.left,
      y: view.top,
      width: view.right - view.left,
      height: view.bottom - view.top,
    })
  }

  const pointsOf = (pool: ReturnType<typeof makeDirector>["pool"]): SpawnPoint[] =>
    pool.acquire.mock.results
      .filter((result) => result.value !== null)
      .map((result) => result.value.spawn.mock.calls[0][0] as SpawnPoint)

  const outsideArea = (points: SpawnPoint[], view: ViewRect): SpawnPoint[] =>
    points.filter((point) => !inSpawnArea(point, view, HERO))

  for (const { name, width, height } of VIEWS) {
    const view = viewAroundHero(width, height)

    it(`keeps the regular stream and its swarmer groups in the area on a ${name} view`, () => {
      // Stage 9 from 1:58: the swarmer enters at 2:00, so the stream holds groups and singles.
      const { director, pool, scene } = makeDirector({
        stageNumber: 9,
        hero: HERO,
        worldMin: WORLD_MIN,
        worldMax: WORLD_MAX,
        initialState: {
          stageTimeMs: 118_000,
          spawnedRegular: scheduledSpawnsBy(9, "normal", 118_000),
        },
      })
      setView(scene, view)
      runFor(director, 120_000)
      const points = pointsOf(pool)
      const swarmers = pool.acquire.mock.results.filter(
        (result) => result.value?.spawn.mock.calls[0][0].archetypeId === "swarmer"
      )
      expect(swarmers.length).toBeGreaterThan(SWARMER_GROUP_MAX)
      expect(points.length).toBeGreaterThan(100)
      expect(outsideArea(points, view)).toEqual([])
    })

    it(`keeps every swarmer group of a swarmer override in the area on a ${name} view`, () => {
      const { director, pool, scene } = makeDirector({
        stageNumber: 9,
        hero: HERO,
        worldMin: WORLD_MIN,
        worldMax: WORLD_MAX,
      })
      setView(scene, view)
      director.setOverride("swarmer")
      runFor(director, 120_000)
      const points = pointsOf(pool)
      expect(points.length).toBeGreaterThan(100)
      expect(outsideArea(points, view)).toEqual([])
    })

    it(`keeps every mini-boss in the area on a ${name} view`, () => {
      const timeline = stageTimeline(1, "normal")
      const points: SpawnPoint[] = []
      timeline.forEach((event, eventIndex) => {
        if (event.kind !== "miniBoss") return
        // Bosses before the event are passed, so the clock does not start a fight first.
        const bossesPassed = bossTimesMs(1).filter((bossTime) => bossTime < event.startMs).length
        const { director, pool, scene } = makeDirector({
          hero: HERO,
          worldMin: WORLD_MIN,
          worldMax: WORLD_MAX,
          initialState: {
            bossIndex: bossesPassed,
            bossesKilled: bossesPassed,
            stageTimeMs: event.startMs - 8,
            spawnedRegular: scheduledSpawnsBy(1, "normal", event.startMs + FRAME_MS),
            firedEventCount: eventIndex,
          },
        })
        setView(scene, view)
        director.update(FRAME_MS)
        points.push(...pointsOf(pool))
      })
      expect(points.length).toBe(timeline.filter((event) => event.kind === "miniBoss").length)
      expect(outsideArea(points, view)).toEqual([])
    })

    it(`keeps DEV spawns in the area on a ${name} view`, () => {
      const { director, pool, scene } = makeDirector({
        hero: HERO,
        worldMin: WORLD_MIN,
        worldMax: WORLD_MAX,
        countAcquired: true,
      })
      setView(scene, view)
      expect(director.spawnDebugType("grunt", 500)).toBe(500)
      expect(outsideArea(pointsOf(pool), view)).toEqual([])
    })
  }

  // T011 (FR-022, FR-023): every rush, ring and swarm of stage 1 normal and stage 50 hard, each
  // fired on its own with the view centred on the hero.
  for (const { name, width, height } of VIEWS) {
    const view = viewAroundHero(width, height)
    for (const [stage, difficulty] of [
      [1, "normal"],
      [50, "hard"],
    ] as const) {
      it(`keeps every rush, ring and swarm in the area on a ${name} view (stage ${stage} ${difficulty})`, () => {
        const timeline = stageTimeline(stage, difficulty)
        const points: SpawnPoint[] = []
        let expected = 0
        timeline.forEach((event, eventIndex) => {
          if (event.kind === "miniBoss") return
          const bossesPassed = bossTimesMs(stage).filter(
            (bossTime) => bossTime < event.startMs
          ).length
          const { director, pool, scene } = makeDirector({
            stageNumber: stage,
            difficulty,
            hero: HERO,
            worldMin: WORLD_MIN,
            worldMax: WORLD_MAX,
            initialState: {
              bossIndex: bossesPassed,
              bossesKilled: bossesPassed,
              stageTimeMs: event.startMs - 8,
              spawnedRegular: scheduledSpawnsBy(stage, difficulty, event.startMs + FRAME_MS),
              firedEventCount: eventIndex,
            },
          })
          setView(scene, view)
          director.update(FRAME_MS)
          expected += event.count
          points.push(...pointsOf(pool))
        })
        expect(points.length).toBe(expected)
        expect(outsideArea(points, view).slice(0, 10)).toEqual([])
      })
    }

    it(`places the ring as an oval following the ${name} view`, () => {
      const timeline = stageTimeline(1, "normal")
      const eventIndex = timeline.findIndex((event) => event.kind === "ring")
      const event = timeline[eventIndex]
      const { director, pool, scene } = makeDirector({
        hero: HERO,
        worldMin: WORLD_MIN,
        worldMax: WORLD_MAX,
        initialState: {
          stageTimeMs: event.startMs - 8,
          spawnedRegular: scheduledSpawnsBy(1, "normal", event.startMs + FRAME_MS),
          firedEventCount: eventIndex,
        },
      })
      setView(scene, view)
      director.update(FRAME_MS)
      const semiAxisX = Math.max(MIN_SPAWN_DIST_PX, width / 2 + RING_VIEW_MARGIN_PX)
      const semiAxisY = Math.max(MIN_SPAWN_DIST_PX, height / 2 + RING_VIEW_MARGIN_PX)
      for (const point of pointsOf(pool)) {
        const across = (point.x - HERO.x) / semiAxisX
        const down = (point.y - HERO.y) / semiAxisY
        expect(Math.hypot(across, down)).toBeCloseTo(1, 4)
      }
    })
  }

  it("passes keepOut 0 for a single enemy (feature 043)", () => {
    const { director, scene } = makeDirector({
      stageNumber: 9,
      hero: HERO,
      worldMin: WORLD_MIN,
      worldMax: WORLD_MAX,
    })
    setView(scene, viewAroundHero(390, 844))
    director.setOverride("grunt")
    // Pass-through spy on the rule: it reads the keepOut the director hands over.
    const areaSpawnPointSpy = vi.spyOn(spawnPointRules, "areaSpawnPoint")
    runFor(director, 20_000)
    expect(areaSpawnPointSpy.mock.calls.length).toBeGreaterThan(0)
    for (const call of areaSpawnPointSpy.mock.calls) expect(call[6]).toBe(0)
    areaSpawnPointSpy.mockRestore()
  })

  it("keeps a swarmer group 40 px clear: a group never starts in the 220-260 px ring", () => {
    // Group members sit up to SWARMER_GROUP_RADIUS_PX from the group's point.
    const { director, pool, scene } = makeDirector({
      stageNumber: 9,
      hero: HERO,
      worldMin: WORLD_MIN,
      worldMax: WORLD_MAX,
    })
    setView(scene, viewAroundHero(390, 844))
    director.setOverride("swarmer")
    // Pass-through spy on the rule: it reads the keepOut the director hands over.
    const areaSpawnPointSpy = vi.spyOn(spawnPointRules, "areaSpawnPoint")
    runFor(director, 60_000)
    // Seed-independent: every group draw passes the group radius as keepOut (argument 7).
    expect(areaSpawnPointSpy.mock.calls.length).toBeGreaterThan(0)
    for (const call of areaSpawnPointSpy.mock.calls) expect(call[6]).toBe(SWARMER_GROUP_RADIUS_PX)
    areaSpawnPointSpy.mockRestore()
    const points = pointsOf(pool)
    for (const point of points) {
      expect(Math.hypot(point.x - HERO.x, point.y - HERO.y)).toBeGreaterThanOrEqual(
        MIN_SPAWN_DIST_PX - DISTANCE_EPSILON
      )
    }
    // The group's centre (the point the director picked) must itself clear 220 + 40 = 260 px, so the
    // members-only check above cannot pass with a keep-out of 0. Split the spawns into groups by
    // matching each size's offsets, then read the centre as the first member minus its offset.
    const offsetX = new Float32Array(SWARMER_GROUP_MAX)
    const offsetY = new Float32Array(SWARMER_GROUP_MAX)
    let groups = 0
    let start = 0
    while (start < points.length) {
      let matchedSize = 0
      for (let size = SWARMER_GROUP_MAX; size >= 2 && matchedSize === 0; size--) {
        if (start + size > points.length) continue
        swarmerOffsets(size, offsetX, offsetY)
        let fits = true
        for (let member = 1; member < size && fits; member++) {
          fits =
            Math.abs(points[start + member].x - points[start].x - (offsetX[member] - offsetX[0])) < 0.01 &&
            Math.abs(points[start + member].y - points[start].y - (offsetY[member] - offsetY[0])) < 0.01
        }
        if (fits) matchedSize = size
      }
      expect(matchedSize).toBeGreaterThan(0)
      swarmerOffsets(matchedSize, offsetX, offsetY)
      const centreX = points[start].x - offsetX[0]
      const centreY = points[start].y - offsetY[0]
      expect(Math.hypot(centreX - HERO.x, centreY - HERO.y)).toBeGreaterThanOrEqual(
        MIN_SPAWN_DIST_PX + SWARMER_GROUP_RADIUS_PX - DISTANCE_EPSILON
      )
      groups += 1
      start += matchedSize
    }
    expect(groups).toBeGreaterThan(0)
    expect(SWARMER_GROUP_RADIUS_PX).toBe(40)
  })
})
