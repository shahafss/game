import { describe, it, expect, vi } from "vitest"
import type * as Phaser from "phaser"
import { StageDirector } from "@/game/systems/StageDirector"
import type { StageDirectorOptions } from "@/game/systems/StageDirector"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import { createSceneStub } from "tests/helpers/phaserStub"
import { makeTestRng } from "../../helpers/runRandomFixture"
import { compositionAt, MAX_BATCH, scheduledSpawnsBy } from "@/data/spawnSchedule.rules"
import { scaleEnemyStats } from "@/data/enemies.config"
import { bossTimesMs, stageLengthMs } from "@/data/stages.config"
import { stageTimeline } from "@/data/timeline.rules"
import { RING_RADIUS_PX, RUSH_SPACING_PX, SWARM_RADIUS_PX } from "@/data/eventShapes.rules"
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
  /** Fire the timeline events; by default they are consumed so the tests see the regular stream. */
  withEvents?: boolean
}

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
    { container: { x: 0, y: 0 } } as unknown as Player,
    {
      worldMin: -1000,
      worldMax: 1000,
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
  return { director, pool, onBossStart, onVictory, draws }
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

  it("spawns on an edge outside the view with stats scaled by the stage time of the spawn", () => {
    const { director, pool } = makeDirector()
    director.update(1_000)
    const first = pool.acquire.mock.results[0].value.spawn.mock.calls[0][0]
    const expected = scaleEnemyStats("grunt", 1_000, 1)
    expect(first.archetypeId).toBe("grunt")
    expect(first.hp).toBe(expected.hp)
    expect(first.moveSpeed).toBe(expected.moveSpeed)
    // The view is -400..400 x -300..300 plus a 60 px margin: the point is on or beyond that edge.
    expect(Math.abs(first.x) >= 400 || Math.abs(first.y) >= 300).toBe(true)
  })

  it("picks archetypes by compositionAt (grunt only before 60 s, a mix later)", () => {
    const { director, pool } = makeDirector({ stageNumber: 20 })
    runFor(director, 50_000)
    const early = pool.acquire.mock.results.map((r) => r.value.spawn.mock.calls[0][0].archetypeId)
    expect(new Set(early)).toEqual(new Set(["grunt"]))
    runFor(director, 250_000 - 50_000)
    const all = pool.acquire.mock.results.map((r) => r.value.spawn.mock.calls[0][0].archetypeId)
    const allowed = new Set(
      [0, 60_000, 180_000].flatMap((t) => compositionAt(20, t).map((e) => e.archetype))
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
    expect(director.firedEventCount).toBe(timeline.filter((event) => event.startMs < 290_000).length)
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
    expect(clockSpy).toHaveBeenLastCalledWith({ stageTimeMs: 65_000, display: "playing", bossIndex: 1 })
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

  it("places a ring on a circle around the hero", () => {
    const index = indexOfKind("ring")
    const { pool } = directorBefore(index)
    const placed = spawned(pool)
    expect(placed.length).toBe(timeline[index].count)
    for (const { options } of placed) {
      expect(Math.hypot(options.x, options.y)).toBeCloseTo(RING_RADIUS_PX, 1)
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

  it("places a swarm as a cluster outside the view", () => {
    const index = indexOfKind("swarm")
    const { pool } = directorBefore(index)
    const placed = spawned(pool)
    expect(placed.length).toBe(timeline[index].count)
    for (const { options } of placed) {
      expect(Math.abs(options.x) > 400 || Math.abs(options.y) > 300).toBe(true)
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

// Feature 015 T026 (research R14): the dev crowd command spawns grunts at the edge points.
describe("StageDirector - debug crowd", () => {
  it("spawns min(count, free slots) grunts outside the view and returns how many", () => {
    const { director, pool } = makeDirector({ capacity: 6, countAcquired: true })

    const spawnedCount = director.spawnDebugGrunts(10)

    expect(spawnedCount).toBe(6)
    const spawns = pool.acquire.mock.results
      .filter((result) => result.value !== null)
      .map((result) => result.value.spawn.mock.calls[0][0])
    expect(spawns).toHaveLength(6)
    for (const spawn of spawns) {
      expect(spawn.archetypeId).toBe("grunt")
      expect(Math.abs(spawn.x) >= 400 || Math.abs(spawn.y) >= 300).toBe(true)
    }
  })

  it("spawns exactly count when there is room", () => {
    const { director } = makeDirector({ countAcquired: true })
    expect(director.spawnDebugGrunts(25)).toBe(25)
  })
})
