import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  DEFAULT_HEAL_SCHEDULE,
  HEAL_BOSS_QUIET_MS,
  HEAL_TOUCH_RADIUS_PX,
  MAX_SCHEDULED_ELIXIRS,
  MAX_WAITING_MEAT,
  MEAT_HEAL_SHARE,
} from "@/data/healing.config"
import {
  entryDrops,
  healAmount,
  healCursorAfterJump,
  healCursorAt,
  healScheduleIsValid,
  nextDueEntry,
  touchesPickup,
} from "@/data/healing.rules"
import { HERO_BODY_RADIUS } from "@/data/crowd.config"
import { FALLBACK_HEAL_SHARE } from "@/data/fallbackCards.config"
import { MINI_BOSS_QUIET_MS } from "@/data/timeline.rules"
import type { HealEntry } from "@/types/healing"

// Feature 043 T001 (FR-001 to FR-006, FR-009, FR-014, FR-029): the pure healing rules.

const BOSS_TIMES = [300_000, 600_000, 900_000]
const STAGE_LENGTH = 900_000
const valid = (schedule: readonly HealEntry[]): boolean =>
  healScheduleIsValid(schedule, BOSS_TIMES, STAGE_LENGTH)

describe("healing config", () => {
  it("takes the meat share from the fallback heal share (FR-003)", () => {
    expect(MEAT_HEAL_SHARE).toBe(FALLBACK_HEAL_SHARE)
  })

  it("keeps the boss quiet window equal to the mini-boss one", () => {
    expect(HEAL_BOSS_QUIET_MS).toBe(MINI_BOSS_QUIET_MS)
  })

  it("has the default schedule of six meats", () => {
    expect(DEFAULT_HEAL_SCHEDULE.map((entry) => entry.atMs)).toEqual([
      120_000, 240_000, 420_000, 540_000, 720_000, 840_000,
    ])
    expect(DEFAULT_HEAL_SCHEDULE.every((entry) => entry.kind === "meat")).toBe(true)
    expect(Object.isFrozen(DEFAULT_HEAL_SCHEDULE)).toBe(true)
  })
})

describe("healAmount", () => {
  it("heals a meat share of max HP at half HP", () => {
    expect(healAmount("meat", 100, 50)).toBeCloseTo(30)
  })

  it("caps a meat at the missing HP", () => {
    expect(healAmount("meat", 100, 90)).toBe(10)
  })

  it("heals nothing at full HP", () => {
    expect(healAmount("meat", 100, 100)).toBe(0)
    expect(healAmount("elixir", 100, 100)).toBe(0)
  })

  it("heals an elixir to full", () => {
    expect(healAmount("elixir", 100, 12)).toBe(88)
  })
})

describe("healScheduleIsValid", () => {
  it("accepts the default schedule", () => {
    expect(valid(DEFAULT_HEAL_SCHEDULE)).toBe(true)
  })

  it("rejects an entry before 2:00", () => {
    expect(valid([{ atMs: 119_999, kind: "meat" }])).toBe(false)
  })

  it("rejects entries in the boss quiet window and at the boss", () => {
    expect(valid([{ atMs: 280_000, kind: "meat" }])).toBe(false)
    expect(valid([{ atMs: 300_000, kind: "meat" }])).toBe(false)
    expect(valid([{ atMs: 279_999, kind: "meat" }])).toBe(true)
  })

  it("rejects an unsorted list", () => {
    expect(
      valid([
        { atMs: 240_000, kind: "meat" },
        { atMs: 120_000, kind: "meat" },
      ])
    ).toBe(false)
  })

  it("rejects an entry at or past the stage length", () => {
    expect(
      healScheduleIsValid([{ atMs: 700_000, kind: "meat" }], [300_000, 600_000], 700_000)
    ).toBe(false)
    expect(
      healScheduleIsValid([{ atMs: 700_001, kind: "meat" }], [300_000, 600_000], 700_000)
    ).toBe(false)
  })

  it("allows at most three scheduled elixirs", () => {
    const elixirs = (count: number): HealEntry[] =>
      Array.from({ length: count }, (_, index) => ({
        atMs: 130_000 + index * 10_000,
        kind: "elixir" as const,
      }))
    expect(MAX_SCHEDULED_ELIXIRS).toBe(3)
    expect(valid(elixirs(3))).toBe(true)
    expect(valid(elixirs(4))).toBe(false)
  })
})

describe("schedule cursor", () => {
  it("returns the entry at exactly atMs and null 1 ms before", () => {
    expect(nextDueEntry(DEFAULT_HEAL_SCHEDULE, 0, 120_000)).toBe(DEFAULT_HEAL_SCHEDULE[0])
    expect(nextDueEntry(DEFAULT_HEAL_SCHEDULE, 0, 119_999)).toBeNull()
    expect(nextDueEntry(DEFAULT_HEAL_SCHEDULE, 6, 900_000)).toBeNull()
  })

  it("counts entries at or before the time on a resume", () => {
    expect(healCursorAt(DEFAULT_HEAL_SCHEDULE, 240_000)).toBe(2)
    expect(healCursorAt(DEFAULT_HEAL_SCHEDULE, 239_999)).toBe(1)
  })

  it("counts entries strictly before the target on a jump", () => {
    expect(healCursorAfterJump(DEFAULT_HEAL_SCHEDULE, 240_000)).toBe(1)
  })
})

describe("entryDrops", () => {
  it("skips a meat when three wait, never an elixir", () => {
    expect(MAX_WAITING_MEAT).toBe(3)
    expect(entryDrops("meat", 3)).toBe(false)
    expect(entryDrops("meat", 2)).toBe(true)
    expect(entryDrops("elixir", 3)).toBe(true)
  })
})

describe("touchesPickup", () => {
  it("touches within the hero body plus the pickup radius", () => {
    expect(HERO_BODY_RADIUS + HEAL_TOUCH_RADIUS_PX).toBe(25)
    expect(touchesPickup(0, 0, 25, 0)).toBe(true)
    expect(touchesPickup(0, 0, 25.5, 0)).toBe(false)
  })
})

describe("module shape", () => {
  it.each(["healing.config.ts", "healing.rules.ts", "../types/healing.ts"])(
    "%s imports only @/types and @/data",
    (file) => {
      const source = readFileSync(`${import.meta.dirname}/../../../src/data/${file}`, "utf8")
      const specifiers = [...source.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1])
      for (const specifier of specifiers) {
        expect(specifier.startsWith("@/types") || specifier.startsWith("@/data")).toBe(true)
      }
    }
  )
})
