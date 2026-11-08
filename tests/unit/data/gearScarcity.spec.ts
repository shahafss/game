import { describe, expect, it } from "vitest"
import { DROP_UPGRADE_CHANCE } from "@/data/gearRarity.config"
import { dropNewestTier } from "@/data/gearRarity.rules"
import { expectedChestGear, GEAR_DROP_CHANCE_REGULAR } from "@/data/loot.rules"
import { MODEL_KILL_SHARE } from "@/data/pacing.config"
import { maxRegularKillsBy } from "@/data/runLimits"
import { BOSS_COUNT, bossTimesMs, stageLengthMs } from "@/data/stages.config"
import { stageTimeline } from "@/data/timeline.rules"
import { RARITIES } from "@/types/item"
import { PACING_BASELINE } from "./fixtures/pacingBaseline"
import { chestRewardsPerHour, gearPerHour, totalOf, wonRun } from "./helpers/frontierModel"

// Feature 013 T009 (research R3, R5; FR-010, FR-011, SC-002, SC-006): the gear progression on the
// frontier model (helpers/frontierModel.ts). The scarcity numbers are reported, not asserted.
// Feature 015 T013 (research R9 "Gear"; FR-046; reason: "feature 015: waves replaced by stage
// time"): the model is time-based; hard gives exactly 1.5x normal's items; the "never more than 5
// bosses in a wave" case is gone with the waves (hard has one boss per boss minute, FR-015).
const STAGES = Array.from({ length: 50 }, (_, index) => index + 1)
const SLOT_COUNT = 7
// H7 = 1 + 1/2 + ... + 1/7: the expected number of drops to see all 7 equally likely slots is 7 x H7.
const HARMONIC_7 = Array.from({ length: SLOT_COUNT }, (_, index) => 1 / (index + 1)).reduce(
  (sum, term) => sum + term,
  0
)
const DROPS_TO_FILL_SET = SLOT_COUNT * HARMONIC_7
const REPORT_STAGES = [1, 8, 15, 20, 30, 41, 50]
/** The share of +5 among the upgraded drops (weights 16/8/4/2/1 over 31). */
const PLUS_FIVE_SHARE = 1 / 31
const MINUTES_PER_HOUR = 60

/**
 * Today's values (before feature 026), fixed from research R12: total gear pieces per full normal
 * run, and the hours to a full 7-slot set of the new band's newest tier (never = no such tier).
 */
const TODAY_R12: Record<number, { kills: number; mini: number; boss: number; hoursToSet: string }> =
  {
    1: { kills: 24.3, mini: 0.5, boss: 1.5, hoursToSet: "never" },
    8: { kills: 31.1, mini: 0.5, boss: 1.5, hoursToSet: "1.09" },
    15: { kills: 39.6, mini: 0.55, boss: 1.5, hoursToSet: "0.92" },
    20: { kills: 44.6, mini: 0.55, boss: 1.5, hoursToSet: "0.27" },
    30: { kills: 56.4, mini: 0.6, boss: 1.5, hoursToSet: "0.71" },
    41: { kills: 67.5, mini: 0.65, boss: 1.5, hoursToSet: "0.14" },
    50: { kills: 67.5, mini: 0.7, boss: 1.5, hoursToSet: "0.08" },
  }

/** Total rarity index of the drops of an hour: sum of items per hour x the tier's index. */
const rarityIndexPerHour = (stageNumber: number): number => {
  const perHour = gearPerHour(stageNumber)
  return RARITIES.reduce((sum, rarity, index) => sum + perHour[rarity] * index, 0)
}

describe("gear progression on the frontier (SC-002)", () => {
  // feature 026: unlock bands replace 013's entry stages (research R1): an hour of drops has no
  // tier above the band's newest, except the boss chest's early tier and legendary on 41+.
  it("has no item above the band's newest tier, except the boss early tier and legendary", () => {
    for (const stage of STAGES) {
      const perHour = gearPerHour(stage)
      const newestIndex = RARITIES.indexOf(dropNewestTier(stage))
      const earlyRare = stage >= 10 && stage <= 14
      const earlyEpic = stage >= 25 && stage <= 29
      for (const rarity of RARITIES) {
        if (RARITIES.indexOf(rarity) <= newestIndex) continue
        const allowed =
          (rarity === "rare" && earlyRare) ||
          (rarity === "epic" && earlyEpic) ||
          (rarity === "legendary" && stage >= 41)
        if (!allowed) expect(perHour[rarity], `stage ${stage} ${rarity}`).toBe(0)
      }
      expect(perHour.common, `stage ${stage}`).toBeGreaterThan(0)
    }
  })

  // feature 026: kept as the mean rarity index of an hour of drops (research R1: "higher is never worse").
  it("never lowers the expected rarity index of an hour of drops from stage N to N+1", () => {
    for (let stage = 1; stage < 50; stage++) {
      expect(
        rarityIndexPerHour(stage + 1),
        `stage ${stage} -> ${stage + 1}`
      ).toBeGreaterThanOrEqual(rarityIndexPerHour(stage) - 1e-9)
    }
  })

  it("reports items per hour, hours to a full set of the newest tier and hours per legendary", () => {
    const lines = REPORT_STAGES.map((stage) => {
      const perHour = gearPerHour(stage)
      const tiers = RARITIES.filter((rarity) => perHour[rarity] > 0.0005)
        .map((rarity) => `${rarity} ${perHour[rarity].toFixed(1)}`)
        .join(", ")
      const newest = dropNewestTier(stage)
      const hoursToSet = DROPS_TO_FILL_SET / perHour[newest]
      const hoursPerLegendary = perHour.legendary > 0 ? 1 / perHour.legendary : Infinity
      return (
        `stage ${stage}: newest ${newest}; items/h: ${tiers}; ` +
        `hours to a full ${newest} set ${hoursToSet.toFixed(2)}; ` +
        `hours per legendary ${Number.isFinite(hoursPerLegendary) ? hoursPerLegendary.toFixed(1) : "-"}`
      )
    })
    console.info(
      `gear scarcity (frontier model, 7 x H7 = ${DROPS_TO_FILL_SET.toFixed(2)})\n${lines.join("\n")}`
    )
    expect(lines).toHaveLength(REPORT_STAGES.length)
  })
})

// feature 026 T015 (SC-007, research R12): information only; the only assertion is "finite".
describe("SC-007 information: gear per full normal run and the time to a full set", () => {
  it("prints gear pieces by source, upgraded and +5 pieces, and hours to a full newest-tier set", () => {
    const lines = REPORT_STAGES.map((stage) => {
      const length = stageLengthMs(stage)
      const kills = maxRegularKillsBy(stage, "normal", length) * MODEL_KILL_SHARE
      const killPieces = kills * GEAR_DROP_CHANCE_REGULAR
      let miniPieces = 0
      for (const event of stageTimeline(stage, "normal")) {
        if (event.kind === "miniBoss") {
          miniPieces += expectedChestGear({ kind: "mini" }, stage, event.startMs)
        }
      }
      let bossPieces = 0
      bossTimesMs(stage).forEach((bossTime, index) => {
        bossPieces += expectedChestGear({ kind: "boss", bossIndex: index + 1 }, stage, bossTime)
      })
      expect(bossTimesMs(stage)).toHaveLength(BOSS_COUNT)
      const upgraded =
        killPieces * DROP_UPGRADE_CHANCE.kill +
        miniPieces * DROP_UPGRADE_CHANCE.mini +
        bossPieces * DROP_UPGRADE_CHANCE.boss
      const total = killPieces + miniPieces + bossPieces
      const newest = dropNewestTier(stage)
      const won = wonRun(stage)
      const newestPerHour = (won.items[newest] * MINUTES_PER_HOUR) / won.minutes
      const hoursToSet = DROPS_TO_FILL_SET / newestPerHour
      const today = TODAY_R12[stage]
      const todayTotal = today.kills + today.mini + today.boss
      const frontier = gearPerHour(stage)[newest]
      expect(Number.isFinite(total)).toBe(true)
      expect(Number.isFinite(hoursToSet) || newestPerHour === 0).toBe(true)
      return (
        `stage ${stage}: kills ${killPieces.toFixed(1)} (${today.kills}), mini ${miniPieces.toFixed(1)} (${today.mini}), ` +
        `boss ${bossPieces.toFixed(1)} (${today.boss}), total ${total.toFixed(1)} (${todayTotal.toFixed(1)}), ` +
        `upgraded ${upgraded.toFixed(1)}, +5 ${(upgraded * PLUS_FIVE_SHARE).toFixed(2)}; ` +
        `newest ${newest}: won-run ${newestPerHour.toFixed(1)}/h, hours to set ${hoursToSet.toFixed(2)} ` +
        `(today ${today.hoursToSet}), frontier ${frontier.toFixed(1)}/h, hours ${(DROPS_TO_FILL_SET / frontier).toFixed(2)}`
      )
    })
    console.info(`SC-007 gear per full normal run (today in brackets)\n${lines.join("\n")}`)
    expect(lines).toHaveLength(REPORT_STAGES.length)
  })
})

// feature 026 T012 (reason: "SC-006 of 013 is SC-005 of 026"): the hard supply is checked through the
// frontier model, which now reads chest gear from `expectedChestGear` and the derived hard factor.
describe("hard gear supply against normal (SC-005)", () => {
  it("gives a full hard run 1.5 times a full normal run's gear items, on every stage", () => {
    for (const stage of STAGES) {
      const normal = totalOf(wonRun(stage, "normal").items)
      const hard = totalOf(wonRun(stage, "hard").items)
      expect(hard / normal, `stage ${stage}`).toBeCloseTo(1.5, 9)
    }
  })

  it("keeps the gear tiers of the baseline within the same order of magnitude (information)", () => {
    for (const stage of [1, 10, 20, 30, 40, 50]) {
      const modelled = totalOf(gearPerHour(stage))
      const baseline = totalOf(PACING_BASELINE[stage].gearPerHour)
      console.info(
        `gear per hour, stage ${stage}: time model ${modelled.toFixed(1)}, baseline ${baseline.toFixed(1)}`
      )
      expect(modelled).toBeGreaterThan(0)
    }
  })
})

describe("boss-chest gold and diamonds per hour (information, plan review W5)", () => {
  it("prints the time model next to the baseline", () => {
    for (const stage of [1, 10, 20, 30, 40, 50]) {
      for (const difficulty of ["normal", "hard"] as const) {
        const model = chestRewardsPerHour(stage, difficulty)
        const baseline = PACING_BASELINE[stage].chestPerHour[difficulty]
        console.info(
          `boss chests per hour, stage ${stage} ${difficulty}: gold ${model.gold.toFixed(0)} / ${baseline.gold}, ` +
            `diamonds ${model.diamonds.toFixed(1)} / ${baseline.diamonds}`
        )
        expect(model.gold).toBeGreaterThan(0)
      }
    }
  })
})
