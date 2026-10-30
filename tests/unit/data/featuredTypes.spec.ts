import { describe, expect, it } from "vitest"
import {
  featuredEntries,
  featuredTypes,
  forcedTypeAt,
  isTypeActive,
} from "@/data/featuredTypes.rules"
import { ENEMY_START_STAGE, SPECIAL_ARCHETYPES } from "@/data/enemies.config"
import type { SpecialArchetype } from "@/data/enemies.config"
import { FEATURED_SLOTS } from "@/data/enemyTypes.config"

// Feature 016 T011 (research R4; FR-011-FR-013, FR-015).
const MINUTE_MS = 60_000
const LAST_STAGE = 50

const described = (stageNumber: number): string[] =>
  featuredTypes(stageNumber).map((entry) => `${entry.archetype}@${entry.entryMs / MINUTE_MS}`)

describe("featuredTypes table of research R4", () => {
  it.each([
    [1, []],
    [2, []],
    [3, ["swarmer@6"]],
    [6, ["swarmer@3", "shaman@6"]],
    [9, ["swarmer@2", "shaman@3", "bomber@6"]],
    [13, ["shaman@2", "bomber@2", "shieldbearer@6"]],
    [14, ["swarmer@2", "bomber@2", "shieldbearer@5"]],
    [16, ["swarmer@2", "shaman@2", "splitter@6"]],
  ])("stage %i", (stageNumber, expected) => {
    expect(described(stageNumber)).toEqual(expected)
  })
})

describe("featuredTypes rules on every stage", () => {
  it("holds at most 3 types, all unlocked, with the debut type at 06:00", () => {
    for (let stageNumber = 1; stageNumber <= LAST_STAGE; stageNumber++) {
      const featured = featuredTypes(stageNumber)
      expect(featured.length).toBeLessThanOrEqual(FEATURED_SLOTS)
      expect(new Set(featured.map((entry) => entry.archetype)).size).toBe(featured.length)
      for (const entry of featured) {
        expect(ENEMY_START_STAGE[entry.archetype]).toBeLessThanOrEqual(stageNumber)
      }
      const debut = SPECIAL_ARCHETYPES.find(
        (archetype) => ENEMY_START_STAGE[archetype] === stageNumber
      )
      if (debut) {
        const debutEntry = featured.find((entry) => entry.archetype === debut)
        expect(debutEntry?.entryMs).toBe(6 * MINUTE_MS)
      }
    }
  })

  it("computes entryMs as 60 s x max(2, 6 - (s - start))", () => {
    for (let stageNumber = 1; stageNumber <= LAST_STAGE; stageNumber++) {
      for (const entry of featuredTypes(stageNumber)) {
        const age = stageNumber - ENEMY_START_STAGE[entry.archetype]
        expect(entry.entryMs).toBe(MINUTE_MS * Math.max(2, 6 - age))
      }
    }
  })

  it("changes at least one type between neighbouring stages from 14 on", () => {
    for (let stageNumber = 14; stageNumber < LAST_STAGE; stageNumber++) {
      const current = new Set(featuredTypes(stageNumber).map((entry) => entry.archetype))
      const next = new Set(featuredTypes(stageNumber + 1).map((entry) => entry.archetype))
      const same = current.size === next.size && [...current].every((type) => next.has(type))
      expect(same, `stages ${stageNumber} and ${stageNumber + 1}`).toBe(false)
    }
  })

  it("features every unlocked type in every 5 consecutive stages from 16 to 50", () => {
    for (let from = 16; from + 4 <= LAST_STAGE; from++) {
      const seen = new Set<SpecialArchetype>()
      for (let stageNumber = from; stageNumber < from + 5; stageNumber++) {
        for (const entry of featuredTypes(stageNumber)) seen.add(entry.archetype)
      }
      expect([...seen].sort()).toEqual([...SPECIAL_ARCHETYPES].sort())
    }
  })

  it("returns the same array on repeated calls", () => {
    for (const stageNumber of [1, 9, 20, 50]) {
      expect(featuredTypes(stageNumber)).toBe(featuredTypes(stageNumber))
      expect(featuredEntries(stageNumber)).toBe(featuredEntries(stageNumber))
      expect(Object.isFrozen(featuredTypes(stageNumber))).toBe(true)
    }
  })
})

describe("isTypeActive", () => {
  it("is false before the entry minute and true from it", () => {
    expect(isTypeActive(3, "swarmer", 6 * MINUTE_MS - 1)).toBe(false)
    expect(isTypeActive(3, "swarmer", 6 * MINUTE_MS)).toBe(true)
    expect(isTypeActive(9, "shaman", 3 * MINUTE_MS - 1)).toBe(false)
    expect(isTypeActive(9, "shaman", 3 * MINUTE_MS)).toBe(true)
  })

  it("is false for a type that is not featured on the stage", () => {
    expect(isTypeActive(1, "swarmer", 800_000)).toBe(false)
    expect(isTypeActive(14, "shaman", 800_000)).toBe(false)
  })

  it("is always true for grunt, runner and brute", () => {
    for (const archetype of ["grunt", "runner", "brute"] as const) {
      expect(isTypeActive(1, archetype, 0)).toBe(true)
      expect(isTypeActive(50, archetype, 0)).toBe(true)
    }
  })
})

describe("featuredEntries and forcedTypeAt", () => {
  it("sorts by entry minute, ties in start-stage order", () => {
    expect(featuredEntries(9).map((entry) => entry.archetype)).toEqual([
      "swarmer",
      "shaman",
      "bomber",
    ])
    // Stage 13: shaman and bomber at 02:00 (tie, start order), shieldbearer at 06:00.
    expect(featuredEntries(13).map((entry) => entry.archetype)).toEqual([
      "shaman",
      "bomber",
      "shieldbearer",
    ])
    // Stage 20: everything enters at 02:00, so the start-stage order decides.
    const stage20 = featuredEntries(20)
    for (let index = 1; index < stage20.length; index++) {
      expect(stage20[index].entryMs).toBeGreaterThanOrEqual(stage20[index - 1].entryMs)
      if (stage20[index].entryMs === stage20[index - 1].entryMs) {
        expect(ENEMY_START_STAGE[stage20[index].archetype]).toBeGreaterThan(
          ENEMY_START_STAGE[stage20[index - 1].archetype]
        )
      }
    }
    // Stage 16: swarmer and shaman (02:00) come before the splitter (06:00).
    expect(featuredEntries(16).map((entry) => entry.archetype)).toEqual([
      "swarmer",
      "shaman",
      "splitter",
    ])
  })

  it("returns entry n once the time has come, else null", () => {
    expect(forcedTypeAt(9, 2 * MINUTE_MS - 1, 0)).toBeNull()
    expect(forcedTypeAt(9, 2 * MINUTE_MS, 0)).toBe("swarmer")
    expect(forcedTypeAt(9, 2 * MINUTE_MS, 1)).toBeNull()
    expect(forcedTypeAt(9, 3 * MINUTE_MS, 1)).toBe("shaman")
    expect(forcedTypeAt(9, 6 * MINUTE_MS, 2)).toBe("bomber")
  })

  it("returns null once every entry is forced, and on stages with none", () => {
    expect(forcedTypeAt(9, 800_000, 3)).toBeNull()
    expect(forcedTypeAt(1, 800_000, 0)).toBeNull()
  })
})
