import { describe, expect, expectTypeOf, it } from "vitest"
import { bossTimesMs } from "@/data/stages.config"
import {
  MINI_BOSS_QUIET_MS,
  eventEnemiesBy,
  miniBossIntervalSec,
  miniBossesBy,
  stageTimeline,
} from "@/data/timeline.rules"
import type { TimelineEvent, TimelineEventKind } from "@/data/timeline.rules"
import { stageCountMultiplier } from "@/data/enemies.config"

// Feature 015 T005 (research R4 and its table; FR-018..FR-021, FR-023, SC-002).
const STAGES = Array.from({ length: 50 }, (_, index) => index + 1)
const TABLE_STAGES = [1, 10, 20, 30, 40, 50]
const SEGMENT_MS = 300_000

const ofKind = (events: readonly TimelineEvent[], kind: TimelineEventKind): TimelineEvent[] =>
  events.filter((event) => event.kind === kind)

/** The six rows of the research R4 table: mini-bosses and the sizes in segments 0, 1 and 2. */
const TABLE: Record<
  number,
  {
    miniBosses: number
    perSegment: Record<string, number>
    swarm: number[]
    rush: number[]
    ring: number[]
  }
> = {
  1: {
    miniBosses: 10,
    perSegment: { swarm: 1, rush: 1, ring: 1 },
    swarm: [24, 36, 48],
    rush: [16, 24, 32],
    ring: [20, 30, 40],
  },
  10: {
    miniBosses: 10,
    perSegment: { swarm: 2, rush: 1, ring: 1 },
    swarm: [33, 49, 65],
    rush: [22, 33, 44],
    ring: [27, 41, 54],
  },
  20: {
    miniBosses: 11,
    perSegment: { swarm: 2, rush: 1, ring: 1 },
    swarm: [42, 63, 84],
    rush: [28, 42, 56],
    ring: [35, 53, 70],
  },
  30: {
    miniBosses: 12,
    perSegment: { swarm: 2, rush: 2, ring: 1 },
    swarm: [52, 78, 104],
    rush: [35, 52, 69],
    ring: [43, 65, 86],
  },
  40: {
    miniBosses: 13,
    perSegment: { swarm: 2, rush: 2, ring: 2 },
    swarm: [60, 90, 120],
    rush: [40, 60, 80],
    ring: [50, 75, 100],
  },
  50: {
    miniBosses: 14,
    perSegment: { swarm: 2, rush: 2, ring: 2 },
    swarm: [60, 90, 120],
    rush: [40, 60, 80],
    ring: [50, 75, 100],
  },
}

const segmentOf = (event: TimelineEvent): number => Math.floor(event.startMs / SEGMENT_MS)

describe("the research R4 table (normal)", () => {
  it.each(TABLE_STAGES)("stage %s: mini-boss count, event kinds and sizes", (stage) => {
    const expected = TABLE[stage]
    const events = stageTimeline(stage, "normal")
    expect(ofKind(events, "miniBoss")).toHaveLength(expected.miniBosses)
    for (const kind of ["swarm", "rush", "ring"] as const) {
      const ofThisKind = ofKind(events, kind)
      expect(ofThisKind, `${kind} events`).toHaveLength(expected.perSegment[kind] * 3)
      for (let segment = 0; segment < 3; segment++) {
        const sizes = ofThisKind.filter((event) => segmentOf(event) === segment)
        expect(sizes).toHaveLength(expected.perSegment[kind])
        for (const event of sizes)
          expect(event.count, `${kind} seg ${segment}`).toBe(expected[kind][segment])
      }
    }
  })

  it("gives hard 2.5 times every count except the mini-bosses, rounded once", () => {
    const baseOf: Record<string, number> = { swarm: 24, rush: 16, ring: 20 }
    for (const stage of TABLE_STAGES) {
      const events = stageTimeline(stage, "hard")
      for (const event of events) {
        if (event.kind === "miniBoss") {
          expect(event.count).toBe(1)
          continue
        }
        const expected = Math.round(
          baseOf[event.kind] * stageCountMultiplier(stage) * (1 + 0.5 * segmentOf(event)) * 2.5
        )
        expect(event.count, `stage ${stage} ${event.kind}`).toBe(expected)
      }
      expect(ofKind(events, "miniBoss")).toHaveLength(TABLE[stage].miniBosses)
    }
  })

  it("uses runners for rush, the stream mix for ring and swarm and elites for mini-bosses", () => {
    const events = stageTimeline(1, "normal")
    for (const event of events) {
      if (event.kind === "rush") expect(event.archetype).toBe("runner")
      if (event.kind === "ring" || event.kind === "swarm") expect(event.archetype).toBe("mix")
      if (event.kind === "miniBoss") expect(event.archetype).toBe("elite")
    }
  })
})

describe("timeline invariants", () => {
  it("is sorted by startMs", () => {
    for (const stage of STAGES) {
      for (const difficulty of ["normal", "hard"] as const) {
        const events = stageTimeline(stage, difficulty)
        for (let index = 1; index < events.length; index++) {
          expect(events[index].startMs).toBeGreaterThanOrEqual(events[index - 1].startMs)
        }
      }
    }
  })

  it("has no event in the 20 s before a boss or at the boss time", () => {
    expect(MINI_BOSS_QUIET_MS).toBe(20_000)
    for (const stage of STAGES) {
      for (const bossTime of bossTimesMs(stage)) {
        for (const event of stageTimeline(stage, "normal")) {
          const inQuietWindow =
            event.startMs >= bossTime - MINI_BOSS_QUIET_MS && event.startMs <= bossTime
          expect(inQuietWindow, `stage ${stage} @ ${event.startMs}`).toBe(false)
        }
      }
    }
  })

  it("gives stage 1 at least 7 mini-bosses and 3 other events (SC-002)", () => {
    const events = stageTimeline(1, "normal")
    expect(ofKind(events, "miniBoss").length).toBeGreaterThanOrEqual(7)
    expect(events.filter((event) => event.kind !== "miniBoss").length).toBeGreaterThanOrEqual(3)
  })

  it("puts stage 1's mini-bosses at the research R4 times", () => {
    const seconds = ofKind(stageTimeline(1, "normal"), "miniBoss").map(
      (event) => event.startMs / 1000
    )
    expect(seconds).toEqual([60, 150, 240, 330, 420, 510, 601, 691, 781, 871])
  })

  it("starts mini-bosses early and spaces them 60 to 120 s apart on every stage (FR-020)", () => {
    for (const stage of STAGES) {
      const times = ofKind(stageTimeline(stage, "normal"), "miniBoss").map((event) => event.startMs)
      expect(times[0], `stage ${stage} first`).toBeLessThan(120_000)
      for (let index = 1; index < times.length; index++) {
        const gap = times[index] - times[index - 1]
        expect(gap, `stage ${stage} gap ${index}`).toBeGreaterThanOrEqual(60_000)
        expect(gap, `stage ${stage} gap ${index}`).toBeLessThanOrEqual(120_000)
      }
    }
  })

  it("has the same mini-boss times on both difficulties", () => {
    for (const stage of STAGES) {
      const times = (difficulty: "normal" | "hard"): number[] =>
        ofKind(stageTimeline(stage, difficulty), "miniBoss").map((event) => event.startMs)
      expect(times("hard")).toEqual(times("normal"))
    }
  })

  it("is memoized: two calls return the same array", () => {
    expect(stageTimeline(7, "normal")).toBe(stageTimeline(7, "normal"))
    expect(stageTimeline(7, "hard")).not.toBe(stageTimeline(7, "normal"))
  })

  it("computes the mini-boss interval from 90 s on stage 1 to 60 s on stage 50", () => {
    expect(miniBossIntervalSec(1)).toBe(90)
    expect(miniBossIntervalSec(10)).toBe(84)
    expect(miniBossIntervalSec(50)).toBe(60)
  })
})

describe("counting helpers", () => {
  it("counts the non-mini-boss enemies fired up to t", () => {
    expect(eventEnemiesBy(1, "normal", 74_999)).toBe(0)
    expect(eventEnemiesBy(1, "normal", 75_000)).toBe(24)
    expect(eventEnemiesBy(1, "normal", 135_000)).toBe(24 + 16)
  })

  it("counts the mini-bosses fired up to t", () => {
    expect(miniBossesBy(1, "normal", 59_999)).toBe(0)
    expect(miniBossesBy(1, "normal", 60_000)).toBe(1)
    expect(miniBossesBy(1, "normal", 900_000)).toBe(10)
  })
})

describe("TimelineEventKind", () => {
  it("is a string union, so a later feature can add a kind", () => {
    expectTypeOf<TimelineEventKind>().toExtend<string>()
    const kinds: TimelineEventKind[] = ["rush", "ring", "swarm", "miniBoss"]
    expect(kinds).toHaveLength(4)
  })
})
