import { describe, expect, it } from "vitest"
import { createRng, deriveSeed } from "@/data/rng"
import {
  dropNewestTier,
  gearRarityOdds,
  rollDropLevel,
  rollRarityFromOdds,
} from "@/data/gearRarity.rules"
import { DROP_LEVEL_WEIGHTS, DROP_UPGRADE_CHANCE } from "@/data/gearRarity.config"
import type { GearDropSource } from "@/data/gearRarity.rules"
import { RARITIES } from "@/types/item"
import type { Rarity } from "@/types/item"

// Feature 026 T003 (reason: "feature 026: unlock bands replace 013's two-tier bands"; research
// R1; FR-001-FR-005, SC-002): the rarity odds of a kill, a mini chest and a boss chest follow the
// unlock bands 1-14 (uncommon), 15-29 (rare), 30+ (epic).
const SOURCES: readonly GearDropSource[] = ["kill", "mini", "boss"]
const STAGES = Array.from({ length: 60 }, (_, index) => index + 1)

const meanRarityIndex = (source: GearDropSource, stage: number): number => {
  const odds = gearRarityOdds(source, stage)
  return RARITIES.reduce((sum, rarity, index) => sum + odds[rarity] * index, 0)
}

const expectOdds = (
  source: GearDropSource,
  stage: number,
  expected: Partial<Record<Rarity, number>>
): void => {
  const odds = gearRarityOdds(source, stage)
  for (const rarity of RARITIES) {
    expect(odds[rarity], `${source} stage ${stage} ${rarity}`).toBeCloseTo(expected[rarity] ?? 0, 9)
  }
}

describe("gearRarityOdds", () => {
  it("has five non-negative keys that sum to 1, memoized and frozen", () => {
    for (const source of SOURCES) {
      for (const stage of [...STAGES, 200, 1000]) {
        const odds = gearRarityOdds(source, stage)
        expect(Object.keys(odds).sort()).toEqual([...RARITIES].sort())
        let sum = 0
        for (const rarity of RARITIES) {
          expect(odds[rarity]).toBeGreaterThanOrEqual(0)
          sum += odds[rarity]
        }
        expect(Math.abs(sum - 1)).toBeLessThan(1e-12)
        expect(gearRarityOdds(source, stage)).toBe(odds)
        expect(Object.isFrozen(odds)).toBe(true)
      }
    }
  })

  it("names the band's newest tier: uncommon 1-14, rare 15-29, epic 30-60", () => {
    for (const stage of STAGES) {
      const expected = stage <= 14 ? "uncommon" : stage <= 29 ? "rare" : "epic"
      expect(dropNewestTier(stage), `stage ${stage}`).toBe(expected)
    }
    expect(dropNewestTier(1000)).toBe("epic")
  })

  it("has no tier above the newest, except the boss early tier and legendary on 41+", () => {
    for (const source of SOURCES) {
      for (const stage of STAGES) {
        const odds = gearRarityOdds(source, stage)
        const newestIndex = RARITIES.indexOf(dropNewestTier(stage))
        const earlyRare = source === "boss" && stage >= 10 && stage <= 14
        const earlyEpic = source === "boss" && stage >= 25 && stage <= 29
        for (const rarity of RARITIES) {
          const index = RARITIES.indexOf(rarity)
          if (index <= newestIndex) continue
          const allowed =
            (rarity === "rare" && earlyRare) ||
            (rarity === "epic" && earlyEpic) ||
            (rarity === "legendary" && source !== "kill" && stage >= 41)
          if (!allowed) expect(odds[rarity], `${source} ${stage} ${rarity}`).toBe(0)
        }
        // The early tier and legendary are really there where they are allowed.
        if (earlyRare) expect(odds.rare).toBeGreaterThan(0)
        if (earlyEpic) expect(odds.epic).toBeGreaterThan(0)
        if (source !== "kill" && stage >= 41) expect(odds.legendary).toBeGreaterThan(0)
      }
    }
  })

  it("never drops a legendary from a kill", () => {
    for (const stage of [...STAGES, 1000]) expect(gearRarityOdds("kill", stage).legendary).toBe(0)
  })

  it("has the exact table of research R1", () => {
    // Stage 1 and 14 (first band), 15 and 29 (second), 30 and 50 (third).
    expectOdds("kill", 1, { common: 0.9, uncommon: 0.1 })
    expectOdds("mini", 1, { common: 0.75, uncommon: 0.25 })
    expectOdds("boss", 1, { common: 0.6, uncommon: 0.4 })
    expectOdds("kill", 14, { common: 0.4, uncommon: 0.6 })
    expectOdds("mini", 14, { common: 0.25, uncommon: 0.75 })
    // The spec's "share" is a share of the remainder after legendary and the early tier (FR-003
    // build order): User Story 2 AS2's "Uncommon 90% (boss)" on stage 14 is 0.9 x 0.9 = 81% of
    // all pieces, next to the early Rare 10%.
    expectOdds("boss", 14, { common: 0.09, uncommon: 0.81, rare: 0.1 })
    expectOdds("kill", 15, { common: 0.3, uncommon: 0.6, rare: 0.1 })
    expectOdds("mini", 15, { common: 0.25, uncommon: 0.5, rare: 0.25 })
    expectOdds("boss", 15, { common: 0.2, uncommon: 0.4, rare: 0.4 })
    expectOdds("kill", 29, { common: 0.4 / 3 / 1, uncommon: 0.8 / 3, rare: 0.6 })
    expectOdds("mini", 29, { common: 0.25 / 3, uncommon: 0.5 / 3, rare: 0.75 })
    expectOdds("boss", 29, { common: 0.03, uncommon: 0.06, rare: 0.81, epic: 0.1 })
    expectOdds("kill", 30, {
      common: 0.9 / 7,
      uncommon: 1.8 / 7,
      rare: 3.6 / 7,
      epic: 0.1,
    })
    expectOdds("mini", 30, { common: 0.75 / 7, uncommon: 1.5 / 7, rare: 3 / 7, epic: 0.25 })
    expectOdds("boss", 30, { common: 0.6 / 7, uncommon: 1.2 / 7, rare: 2.4 / 7, epic: 0.4 })
    expectOdds("kill", 50, { common: 0.4 / 7, uncommon: 0.8 / 7, rare: 1.6 / 7, epic: 0.6 })
    const mini50 = gearRarityOdds("mini", 50)
    expect(mini50.legendary).toBeCloseTo(0.002, 12)
    expect(mini50.epic).toBeCloseTo(0.998 * 0.75, 9)
    expect(mini50.rare).toBeCloseTo(0.998 * 0.25 * (4 / 7), 9)
    const boss50 = gearRarityOdds("boss", 50)
    expect(boss50.legendary).toBeCloseTo(0.02, 12)
    expect(boss50.epic).toBeCloseTo(0.98 * 0.9, 9)
    expect(boss50.rare).toBeCloseTo(0.98 * 0.1 * (4 / 7), 9)
    expect(boss50.uncommon).toBeCloseTo(0.98 * 0.1 * (2 / 7), 9)
    expect(boss50.common).toBeCloseTo(0.98 * 0.1 * (1 / 7), 9)
  })

  it("gives the newest tier (0.10 + 0.50 x progress + bonus) of the remainder", () => {
    const bands = [
      { first: 1, last: 14 },
      { first: 15, last: 29 },
      { first: 30, last: 50 },
    ]
    const bonus: Record<GearDropSource, number> = { kill: 0, mini: 0.15, boss: 0.3 }
    for (const source of SOURCES) {
      for (const stage of STAGES) {
        const band = bands.find((entry) => stage <= entry.last) ?? bands[2]
        const progress = Math.min(1, (stage - band.first) / (band.last - band.first))
        const odds = gearRarityOdds(source, stage)
        const earlyShare =
          source !== "boss"
            ? 0
            : stage >= 10 && stage <= 14
              ? 0.02 * (stage - 9)
              : stage >= 25 && stage <= 29
                ? 0.02 * (stage - 24)
                : 0
        const remainder = 1 - odds.legendary - earlyShare
        const share = 0.1 + 0.5 * progress + bonus[source]
        expect(odds[dropNewestTier(stage)], `${source} ${stage}`).toBeCloseTo(share * remainder, 9)
      }
    }
  })

  it("holds the epic band's share above stage 50", () => {
    for (const source of SOURCES) {
      expect(gearRarityOdds(source, 51)).toEqual(gearRarityOdds(source, 50))
      expect(gearRarityOdds(source, 60)).toEqual(gearRarityOdds(source, 50))
    }
  })

  it("gives the boss chest an early Rare on 10-14 and an early Epic on 25-29 (2 to 10%)", () => {
    for (let stage = 10; stage <= 14; stage++) {
      expect(gearRarityOdds("boss", stage).rare).toBeCloseTo(0.02 * (stage - 9), 12)
      expect(gearRarityOdds("mini", stage).rare).toBe(0)
      expect(gearRarityOdds("kill", stage).rare).toBe(0)
    }
    for (let stage = 25; stage <= 29; stage++) {
      expect(gearRarityOdds("boss", stage).epic).toBeCloseTo(0.02 * (stage - 24), 12)
      expect(gearRarityOdds("mini", stage).epic).toBe(0)
      expect(gearRarityOdds("kill", stage).epic).toBe(0)
    }
    expect(gearRarityOdds("boss", 9).rare).toBe(0)
    expect(gearRarityOdds("boss", 24).epic).toBe(0)
  })

  it("makes each older tier half the tier above it", () => {
    for (const source of SOURCES) {
      for (const stage of STAGES) {
        const odds = gearRarityOdds(source, stage)
        const newestIndex = RARITIES.indexOf(dropNewestTier(stage))
        for (let index = newestIndex; index >= 1; index--) {
          const upper = odds[RARITIES[index]]
          const lower = odds[RARITIES[index - 1]]
          // The newest tier's own share is not part of the halving; start one tier below it.
          if (index === newestIndex) continue
          expect(lower, `${source} ${stage} ${RARITIES[index - 1]}`).toBeCloseTo(upper * 0.5, 12)
        }
      }
    }
  })
})

describe("legendary", () => {
  it("is 0 below stage 41 for every source", () => {
    for (const source of SOURCES) {
      for (let stage = 1; stage <= 40; stage++) {
        expect(gearRarityOdds(source, stage).legendary).toBe(0)
      }
    }
  })

  it("ramps linearly from stage 41 to 50 and holds beyond (mini and boss)", () => {
    expect(gearRarityOdds("mini", 41).legendary).toBeCloseTo(0.0005, 12)
    expect(gearRarityOdds("mini", 50).legendary).toBeCloseTo(0.002, 12)
    expect(gearRarityOdds("mini", 200).legendary).toBeCloseTo(0.002, 12)
    expect(gearRarityOdds("boss", 41).legendary).toBeCloseTo(0.005, 12)
    expect(gearRarityOdds("boss", 50).legendary).toBeCloseTo(0.02, 12)
    expect(gearRarityOdds("boss", 200).legendary).toBeCloseTo(0.02, 12)
    expect(gearRarityOdds("boss", 45).legendary).toBeCloseTo(0.005 + (0.015 * 4) / 9, 12)
    expect(gearRarityOdds("mini", 45).legendary).toBeCloseTo(0.0005 + (0.0015 * 4) / 9, 12)
  })
})

describe("the ladder", () => {
  it("has the newest tier's share kill < mini < boss on every stage", () => {
    for (const stage of STAGES) {
      const newest = dropNewestTier(stage)
      const kill = gearRarityOdds("kill", stage)[newest]
      const mini = gearRarityOdds("mini", stage)[newest]
      const boss = gearRarityOdds("boss", stage)[newest]
      expect(kill, `stage ${stage}`).toBeLessThan(mini)
      expect(mini, `stage ${stage}`).toBeLessThan(boss)
    }
  })

  it("never lowers a source's mean rarity index from stage N to N + 1 (stages 1-60)", () => {
    // Replaces 013's "the same draw never gives a lower rarity on a higher stage" (research R1):
    // that property does not hold at band edges any more, its intent (higher is never worse) does.
    for (const source of SOURCES) {
      for (let stage = 1; stage < 60; stage++) {
        expect(
          meanRarityIndex(source, stage + 1),
          `${source} ${stage} -> ${stage + 1}`
        ).toBeGreaterThanOrEqual(meanRarityIndex(source, stage) - 1e-12)
      }
    }
  })
})

describe("rollRarityFromOdds", () => {
  const odds = { legendary: 0.1, epic: 0.1, rare: 0.1, uncommon: 0.1, common: 0.6 }

  it("draws exactly one number and checks legendary first", () => {
    let drawn = 0
    rollRarityFromOdds(() => {
      drawn++
      return 0.5
    }, odds)
    expect(drawn).toBe(1)
    for (const [draw, rarity] of [
      [0.05, "legendary"],
      [0.15, "epic"],
      [0.25, "rare"],
      [0.35, "uncommon"],
      [0.5, "common"],
    ] as const) {
      expect(rollRarityFromOdds(() => draw, odds)).toBe(rarity)
    }
  })
})

// Feature 026 T004 (FR-009, SC-003; research R3): the drop level of a gear piece, one draw.
describe("rollDropLevel", () => {
  const levelFor = (source: GearDropSource, draw: number): number =>
    rollDropLevel(() => draw, source)
  it("keeps the constants of research R3", () => {
    expect(DROP_UPGRADE_CHANCE).toEqual({ kill: 0.3, mini: 0.5, boss: 0.8 })
    expect(DROP_LEVEL_WEIGHTS).toEqual([16, 8, 4, 2, 1])
  })

  it("draws exactly one number", () => {
    for (const source of SOURCES) {
      let drawn = 0
      rollDropLevel(() => {
        drawn++
        return 0.95
      }, source)
      expect(drawn).toBe(1)
    }
  })

  it("kill: 0.69 gives +0, 0.70 gives +1, 0.999999 gives +5", () => {
    expect(levelFor("kill", 0)).toBe(0)
    expect(levelFor("kill", 0.69)).toBe(0)
    expect(levelFor("kill", 0.7)).toBe(1)
    expect(levelFor("kill", 0.999999)).toBe(5)
  })

  it("kill: the cumulative weight boundaries 16/31, 24/31, 28/31, 30/31 step the level", () => {
    for (const [weightsBelow, level] of [
      [16, 2],
      [24, 3],
      [28, 4],
      [30, 5],
    ] as const) {
      const boundary = 0.7 + 0.3 * (weightsBelow / 31)
      expect(levelFor("kill", boundary - 1e-9), `just below ${weightsBelow}/31`).toBe(level - 1)
      expect(levelFor("kill", boundary + 1e-9), `at ${weightsBelow}/31`).toBe(level)
    }
  })

  it("mini upgrades from 0.5 and boss from 0.2; never above +5", () => {
    expect(levelFor("mini", 0.499)).toBe(0)
    expect(levelFor("mini", 0.5)).toBe(1)
    expect(levelFor("boss", 0.199)).toBe(0)
    expect(levelFor("boss", 0.2)).toBe(1)
    for (const source of SOURCES) {
      for (const draw of [0, 0.25, 0.5, 0.75, 0.9999999999]) {
        expect(levelFor(source, draw)).toBeLessThanOrEqual(5)
        expect(levelFor(source, draw)).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it("SC-003: upgraded share and the +1..+5 split match over 200 000 seeded draws", () => {
    const draws = 200_000
    const expectedSplit = [51.6, 25.8, 12.9, 6.5, 3.2]
    for (const source of SOURCES) {
      const rng = createRng(deriveSeed("0123456789abcdef0123456789abcdef", `sc003:${source}`)).next
      const counts = [0, 0, 0, 0, 0, 0]
      for (let draw = 0; draw < draws; draw++) counts[rollDropLevel(rng, source)]++
      const upgraded = draws - counts[0]
      expect(Math.abs((upgraded / draws) * 100 - DROP_UPGRADE_CHANCE[source] * 100)).toBeLessThan(1)
      for (let level = 1; level <= 5; level++) {
        expect(
          Math.abs((counts[level] / upgraded) * 100 - expectedSplit[level - 1]),
          `${source} +${level}`
        ).toBeLessThan(1)
      }
    }
  })
})
