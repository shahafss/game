import { describe, it, expect } from "vitest"
import {
  BALANCE_ARCHETYPES,
  BALANCE_HEROES,
  BASE_POWER,
  CARD_BUILD_TOLERANCE,
  CROWD_REPORT_SECONDS,
  DAMAGE_PASSIVE_ORDER,
  arrivalRate,
  balanceReport,
  killCapacity,
  REFERENCE_CARD_BUILDS,
  bandGearedPower,
  cardBuildPower,
  expectedSkillHit,
  buildGear,
  heroCombatStats,
  heroStats,
  hitsToKill,
  meanTimeToKill,
  timeToKillSeconds,
} from "@/data/combatBalance.rules"
import type { HeroPower } from "@/data/combatBalance.rules"
import {
  ENEMY_ARCHETYPES,
  REGULAR_STRENGTH_STEPS,
  balanceTier,
  scaleEnemyStats,
} from "@/data/enemies.config"
import { bossTimesMs, stageLengthMs } from "@/data/stages.config"
import { compositionAt } from "@/data/spawnSchedule.rules"
import { stageTimeline } from "@/data/timeline.rules"
import {
  BLINK_DAMAGE_MULT,
  CLEAVE_DAMAGE_MULT,
  STORM_BOW_DAMAGE_MULT,
  STORM_DAMAGE_MULT,
} from "@/data/specialSkills.config"
import { getItemClassHero } from "@/data/items.catalog"
import { RARITY_CONFIG } from "@/data/rarity.config"
import { SKILL_DEFINITIONS } from "@/data/skills.catalog"
import { critRollChance, damageTakenReduction } from "@/data/heroCombat.rules"
import type { PassiveStat } from "@/types/skills"
import { bandGearedLevel } from "./helpers/frontierModel"
import { smoothRiseStats } from "./helpers/smoothRiseStats"

// feature 016: hits to kill replaced by time to kill; the 3 / 6 hit targets (feature 014 FR-013,
// FR-014) are superseded by FR-024 (the band-geared hero leads, the base hero is only reported).
// The old "hitsToKill 3 / 6 on stages 1 / 20", "never needs fewer than one hit" and "mid-game case"
// tests are replaced by the tests below; the 014 hit damage test is replaced by heroCombatStats.
const START = 0

describe("heroCombatStats (base hero: level 1, common +0 class weapon, no passives, no cards)", () => {
  it("Warrior: atk 22 (hit 33), speed 1.25, crit 5% x1.5, sword cooldown 700 ms", () => {
    const stats = heroCombatStats("warrior", BASE_POWER)
    expect(stats.nonCritHit).toBe(33)
    expect(stats.expectedHit).toBeCloseTo(33 * (1 + 0.05 * 0.5), 9)
    expect(stats.attacksPerSecond).toBeCloseTo((1.25 * 1000) / 700, 9)
  })

  // Feature 040 FR-016: slower, harder Archer shots (old: hit 22, bow cooldown 1000 ms, 1.75/s).
  it("Archer: atk 22 (hit 42), speed 1.75, crit 5% x1.5, bow cooldown 1600 ms", () => {
    const stats = heroCombatStats("archer", BASE_POWER)
    expect(stats.nonCritHit).toBe(Math.round(22 * 1.9))
    expect(stats.expectedHit).toBeCloseTo(Math.round(22 * 1.9) * (1 + 0.05 * 0.5), 9)
    expect(stats.attacksPerSecond).toBeCloseTo((1.75 * 1000) / 1600, 9)
  })

  it("Mage: atk 32 (hit 54), speed 1.25, crit 15% x2.0, staff cooldown 1100 ms", () => {
    const stats = heroCombatStats("mage", BASE_POWER)
    expect(stats.nonCritHit).toBe(54)
    expect(stats.expectedHit).toBeCloseTo(54 * (1 + 0.15 * 1.0), 9)
    expect(stats.attacksPerSecond).toBeCloseTo((1.25 * 1000) / 1100, 9)
  })

  it("hero level adds the class growth (Warrior: HP and defense only; Mage: attack) and passives add attack", () => {
    expect(heroCombatStats("warrior", { ...BASE_POWER, level: 25 }).nonCritHit).toBe(33)
    expect(heroCombatStats("mage", { ...BASE_POWER, level: 25 }).nonCritHit).toBeGreaterThan(54)
    expect(
      heroCombatStats("warrior", { ...BASE_POWER, skillTree: { strength: 5 } }).nonCritHit
    ).toBe(Math.round(32 * 1.5))
  })

  it("expectedHit uses the crit cap, min(0.5, critChance)", () => {
    // Feature 028: Critical Eye is +3% crit chance a level; 5 levels cannot overshoot 100%, so the
    // clamp is checked with a huge level count (reason: the old card was +5% a pick).
    // Feature 036 (research R8): crit chance is capped at 50% with no compensation, so the clamp
    // is the cap (was min(1, critChance): 54 x 2.0 = 108; now 54 x (1 + 0.5 x 1.0) = 81).
    const power: HeroPower = { ...BASE_POWER, cards: { critical_eye: 40 } }
    const stats = heroCombatStats("mage", power)
    expect(stats.nonCritHit).toBe(54)
    expect(stats.expectedHit).toBeCloseTo(81, 9)
  })

  it("applies the passives as applyRunPassives does (feature 028: Might + Haste on the base hero)", () => {
    const power: HeroPower = { ...BASE_POWER, cards: { might: 2, haste: 1 } }
    const plain = heroCombatStats("archer", BASE_POWER)
    const stats = heroCombatStats("archer", power)
    // atk 22 x 1.12 x the bow's 1.9 (rounded by the hit formula; feature 040 FR-016: the bow was
    // x1.0); attack speed x 1.05.
    expect(stats.nonCritHit).toBe(Math.round(22 * 1.12 * 1.9))
    expect(stats.attacksPerSecond).toBeCloseTo(plain.attacksPerSecond * 1.05, 9)
  })
})

describe("timeToKillSeconds and hitsToKill", () => {
  it("timeToKillSeconds = hp / (expectedHit x attacksPerSecond)", () => {
    for (const hero of BALANCE_HEROES) {
      const stats = heroCombatStats(hero, BASE_POWER)
      const hp = scaleEnemyStats("brute", 120_000, 7).hp
      expect(timeToKillSeconds(hero, BASE_POWER, "brute", 7, 120_000)).toBeCloseTo(
        hp / (stats.expectedHit * stats.attacksPerSecond),
        9
      )
    }
  })

  it("meanTimeToKill is the mean of the three classes", () => {
    const mean =
      BALANCE_HEROES.reduce(
        (sum, hero) => sum + timeToKillSeconds(hero, BASE_POWER, "grunt", 1, START),
        0
      ) / BALANCE_HEROES.length
    expect(meanTimeToKill(BASE_POWER, "grunt", 1, START)).toBeCloseTo(mean, 9)
  })

  it("hitsToKill = ceil(hp / nonCritHit), never below 1", () => {
    for (const hero of BALANCE_HEROES) {
      for (const archetype of BALANCE_ARCHETYPES) {
        const hp = scaleEnemyStats(archetype, START, 1).hp
        const { nonCritHit } = heroCombatStats(hero, BASE_POWER)
        expect(hitsToKill(hero, BASE_POWER, archetype, 1, START)).toBe(
          Math.max(1, Math.ceil(hp / nonCritHit))
        )
      }
    }
  })
})

describe("bandGearedPower (FR-024, spec clarification: a full set of the balance tier's gear at +0)", () => {
  it.each([1, 8, 16, 30])("stage %i: 7 items of the balance tier at +0, one per slot", (stage) => {
    const power = bandGearedPower(stage, 10)
    expect(power.gear).toEqual({ rarity: balanceTier(stage), level: 0 })
    for (const hero of BALANCE_HEROES) {
      const items = buildGear(hero, power.gear)
      expect(items.map((item) => item.slot).sort()).toEqual(
        ["amulet", "armor", "boots", "gloves", "helmet", "ring", "weapon"].sort()
      )
      for (const item of items) {
        expect(item.rarity).toBe(balanceTier(stage))
        expect(item.level).toBe(0)
        // Weapon and the four armor-like slots are the hero's own class; amulet and ring have none.
        if (item.slot !== "amulet" && item.slot !== "ring") {
          expect(getItemClassHero(item.baseId)).toBe(hero)
        }
      }
    }
  })

  it("a rarer set hits harder than a common one", () => {
    const common = heroCombatStats("warrior", bandGearedPower(1, 1))
    const epic = heroCombatStats("warrior", bandGearedPower(30, 1))
    expect(epic.expectedHit).toBeGreaterThan(common.expectedHit)
    expect(RARITY_CONFIG.epic.statMultiplier).toBeGreaterThan(RARITY_CONFIG.common.statMultiplier)
  })

  it("spends level - 1 points along DAMAGE_PASSIVE_ORDER", () => {
    expect(DAMAGE_PASSIVE_ORDER.warrior).toEqual([
      ["vitality", 4],
      ["strength", 5],
      ["precision", 5],
      ["ferocity", 5],
      ["fury", 10],
      ["frenzy", 10],
      ["rampage", 10],
    ])
    expect(DAMAGE_PASSIVE_ORDER.archer).toEqual(DAMAGE_PASSIVE_ORDER.mage)
    expect(DAMAGE_PASSIVE_ORDER.archer.map(([nodeId]) => nodeId)).toEqual([
      "vitality",
      "strength",
      "precision",
      "ferocity",
      "deadeye",
      "lethality",
      "flurry",
    ])
    expect(bandGearedPower(1, 1).skillTree).toEqual({})
    // Level 14 = 13 points: vitality 4, strength 5, precision 4.
    expect(bandGearedPower(8, 14).skillTree).toEqual({ vitality: 4, strength: 5, precision: 4 })
    // Level 50 = all 49 points: the trunk and the whole fork of each class.
    const maxed = bandGearedPower(50, 50).skillTree
    expect(maxed.fury).toBe(10)
    expect(maxed.rampage).toBe(10)
    expect(maxed.flurry).toBe(10)
  })

  it("a class counts only its own fork's ranks", () => {
    const power = bandGearedPower(30, 23)
    const warriorOnly: HeroPower = {
      ...power,
      skillTree: { vitality: 4, strength: 5, precision: 5, ferocity: 5, fury: 3 },
    }
    expect(heroCombatStats("warrior", power)).toEqual(heroCombatStats("warrior", warriorOnly))
    const mageOnly: HeroPower = {
      ...power,
      skillTree: { vitality: 4, strength: 5, precision: 5, ferocity: 5, deadeye: 3 },
    }
    expect(heroCombatStats("mage", power)).toEqual(heroCombatStats("mage", mageOnly))
  })

  it("the band-geared hero is stronger than the base hero on stage 1", () => {
    expect(meanTimeToKill(bandGearedPower(1, bandGearedLevel(1)), "grunt", 1, START)).toBeLessThan(
      meanTimeToKill(BASE_POWER, "grunt", 1, START)
    )
  })
})

describe("balanceReport (reported for the play-test: FR-023, US4 AS5)", () => {
  it("lists the base hero, band-geared and card-build rows for every type, the elite and the boss", () => {
    const report = balanceReport([1, 20], bandGearedLevel)
    for (const stage of [1, 20]) expect(report).toContain(`Stage ${stage}`)
    for (const archetype of BALANCE_ARCHETYPES) expect(report).toContain(archetype)
    expect(report).toContain("base")
    expect(report).toContain("geared")
    for (const minute of ["03:00", "06:00", "09:00", "12:00"]) expect(report).toContain(minute)
    expect(report).toContain("swarmer hits")
  })
})

// Feature 028 T007 (research R15): the builds name passives of the new catalog (reason: the
// stat-bonus / stat-multiplier cards left with the card set rework).
describe("REFERENCE_CARD_BUILDS (T021, FR-025; feature 028)", () => {
  it("names only passives of SKILL_DEFINITIONS, each at level 1 to 5", () => {
    for (const minute of [3, 6, 9, 12] as const) {
      for (const [cardKey, level] of Object.entries(REFERENCE_CARD_BUILDS[minute])) {
        const definition = SKILL_DEFINITIONS.find((candidate) => candidate.cardKey === cardKey)
        expect(definition?.kind, cardKey).toBe("passive")
        expect(level).toBeGreaterThanOrEqual(1)
        expect(level).toBeLessThanOrEqual(5)
      }
    }
  })

  it("holds the table of research R15", () => {
    expect(REFERENCE_CARD_BUILDS[3]).toEqual({ might: 1, critical_eye: 1 })
    expect(REFERENCE_CARD_BUILDS[6]).toEqual({
      might: 2,
      critical_eye: 1,
      deadly_strikes: 1,
      haste: 1,
    })
    expect(REFERENCE_CARD_BUILDS[9]).toEqual({
      might: 3,
      critical_eye: 2,
      deadly_strikes: 2,
      haste: 2,
    })
    expect(REFERENCE_CARD_BUILDS[12]).toEqual({
      might: 4,
      critical_eye: 3,
      deadly_strikes: 3,
      haste: 2,
    })
  })

  it("CARD_BUILD_TOLERANCE is 5% (the user's tolerance)", () => {
    expect(CARD_BUILD_TOLERANCE).toBe(0.05)
  })

  it("cardBuildPower is the band-geared hero plus the minute's cards", () => {
    const geared = bandGearedPower(10, 15)
    expect(cardBuildPower(10, 15, 6)).toEqual({ ...geared, cards: REFERENCE_CARD_BUILDS[6] })
  })

  it("applies the cards as the catalog's perLevel numbers say (Might, Haste, Critical Eye, Deadly Strikes)", () => {
    // The expected factors come from the catalog's perLevel, not from applyRunPassives
    const totalOf = (stat: PassiveStat, cards: Readonly<Record<string, number>>): number =>
      SKILL_DEFINITIONS.reduce(
        (sum, definition) =>
          definition.kind === "passive" && definition.stat === stat
            ? sum + definition.perLevel * (cards[definition.cardKey] ?? 0)
            : sum,
        0
      )
    // Feature 036 (research R8): the crit factor uses the capped chance (was min(1, critChance));
    // crit chance is capped at 50% with no compensation, so the Mage's 3-minute ratio is lower.
    const critFactor = (critChance: number, critDmg: number): number =>
      1 + critRollChance(critChance) * (critDmg - 1)

    for (const hero of BALANCE_HEROES) {
      for (const minute of [3, 6, 9, 12] as const) {
        const power = cardBuildPower(10, 15, minute)
        const bare = { ...power, cards: {} }
        const base = heroStats(hero, bare)
        const cards = power.cards

        const expectedAtkFactor = 1 + totalOf("atk", cards)
        const expectedCritFactor =
          critFactor(
            base.critChance + totalOf("critChance", cards),
            base.critDmg + totalOf("critDmg", cards)
          ) / critFactor(base.critChance, base.critDmg)
        const hitRatio = expectedSkillHit(hero, power, 1) / expectedSkillHit(hero, bare, 1)
        expect(hitRatio, `${hero} ${minute} min hit`).toBeCloseTo(
          expectedAtkFactor * expectedCritFactor,
          9
        )

        const speedRatio =
          heroCombatStats(hero, power).attacksPerSecond /
          heroCombatStats(hero, bare).attacksPerSecond
        expect(speedRatio, `${hero} ${minute} min speed`).toBeCloseTo(
          1 + totalOf("attackSpeed", cards),
          9
        )
      }
      // The 12-minute build uses all four damage passives, so every factor above is above 1
      const late = cardBuildPower(10, 15, 12)
      expect(heroStats(hero, late).critChance).toBeGreaterThan(
        heroStats(hero, { ...late, cards: {} }).critChance
      )
      expect(heroStats(hero, late).critDmg).toBeGreaterThan(
        heroStats(hero, { ...late, cards: {} }).critDmg
      )
    }
  })

  it("throws on a card key that is not a passive skill (a typo must not pass silently)", () => {
    const power = cardBuildPower(10, 15, 6)

    expect(() => heroCombatStats("warrior", { ...power, cards: { might_typo: 2 } })).toThrow(
      /might_typo/
    )
    expect(() => heroCombatStats("warrior", { ...power, cards: { twin_fang: 1 } })).toThrow(
      /twin_fang/
    )
    expect(() => heroCombatStats("warrior", { ...power, cards: { fallback_heal: 1 } })).toThrow(
      /fallback_heal/
    )
    expect(() => heroCombatStats("warrior", { ...power, cards: { might: 2 } })).not.toThrow()
  })
})

// T022 (FR-024, FR-026; research R2): enemy HP is fitted so the band-geared hero kills boss 1 in
// 45 s +- 50%.
// Removed (old: "stage N: the stage's grunt at 00:00 takes 2.0 to 3.0 s", the 2.5 s +- 20% target
// of feature 016 FR-024). Reason: feature 041, research R2: superseded by spec FR-003, the one-hit
// opening; the "feature 041 FR-001" checks below replace it. The boss-1 window is kept unchanged
// (feature 041 FR-009, SC-008).
describe("FR-024: band-geared time to kill (T022)", () => {
  it.each([1, 10, 20, 30, 40, 50])(
    "stage %i: boss 1 takes 22.5 to 67.5 s (45 s +- 50%)",
    (stage) => {
      const power = bandGearedPower(stage, bandGearedLevel(stage))
      const seconds = meanTimeToKill(power, "boss", stage, bossTimesMs(stage)[0])
      expect(seconds).toBeGreaterThanOrEqual(22.5)
      expect(seconds).toBeLessThanOrEqual(67.5)
    }
  )
})

// T023 (FR-025; US4 AS3): the late minutes do not get easier as the card build grows.
// Feature 028: with the user's 5% tolerance (reason: the passives are percentages).
// Feature 041 (spec FR-010): kept unchanged and still passing with the strength steps; 06:00, 09:00
// and 12:00 fall in later steps than 03:00, so the grunt there takes longer (research R2).
describe("FR-025: the reference card build does not make the late minutes easier (T023)", () => {
  const stages = Array.from({ length: 50 }, (_, index) => index + 1)

  it.each(stages)(
    "stage %i: the grunt at 06:00, 09:00 and 12:00 takes at least 95% as long as at 03:00",
    (stage) => {
      const level = bandGearedLevel(stage)
      const at = (minute: 3 | 6 | 9 | 12): number =>
        meanTimeToKill(cardBuildPower(stage, level, minute), "grunt", stage, minute * 60_000)
      for (const minute of [6, 9, 12] as const) {
        expect(at(minute), `minute ${minute}`).toBeGreaterThanOrEqual(
          at(3) * (1 - CARD_BUILD_TOLERANCE)
        )
      }
    }
  )
})

// Feature 041 T001 (US1, US2; FR-001, FR-002, FR-006, FR-007, SC-005, SC-008; research R2): the
// one-hit opening and the strength steps, checked with the time-to-kill model's non-crit hits.
describe("feature 041: one-hit opening and strength steps", () => {
  const stages = Array.from({ length: 50 }, (_, index) => index + 1)
  const OPENING_TYPES = ["grunt", "runner"] as const
  const gearedOf = (stage: number): HeroPower => bandGearedPower(stage, bandGearedLevel(stage))

  it.each(stages)(
    "FR-001: stage %i: the band-geared hero kills a grunt and a runner with one hit at 0:00 and 1:59",
    (stage) => {
      const power = gearedOf(stage)
      for (const hero of BALANCE_HEROES) {
        for (const archetype of OPENING_TYPES) {
          for (const stageTimeMs of [0, 119_000]) {
            expect(
              hitsToKill(hero, power, archetype, stage, stageTimeMs),
              `${hero} ${archetype} ${stageTimeMs}`
            ).toBe(1)
          }
        }
      }
    }
  )

  // T006 review (FR-018): FR-001 covers every regular enemy the stage sends before 2:00, so the
  // composition and the timeline events must hold only the two types the checks above cover.
  it("FR-001: only grunts and runners are sent before 2:00 (stream and events, stages 1 to 50, both difficulties)", () => {
    const allowed = new Set<string>(OPENING_TYPES)
    for (const stage of stages) {
      for (const stageTimeMs of [0, 30_000, 60_000, 90_000, 119_999]) {
        for (const entry of compositionAt(stage, stageTimeMs)) {
          expect(allowed.has(entry.archetype), `stage ${stage} stream ${entry.archetype}`).toBe(
            true
          )
        }
      }
      for (const difficulty of ["normal", "hard"] as const) {
        for (const event of stageTimeline(stage, difficulty)) {
          if (event.startMs >= 120_000) continue
          const types =
            event.archetype === "mix"
              ? compositionAt(stage, event.startMs).map((entry) => entry.archetype)
              : [event.archetype]
          for (const type of types) {
            expect(
              allowed.has(type),
              `stage ${stage} ${difficulty} ${event.kind} at ${event.startMs}: ${type}`
            ).toBe(true)
          }
        }
      }
    }
  })

  it("FR-002: on stage 1 the base hero (level 1, starter weapon) kills a grunt and a runner with one hit at 0:00 and 1:59", () => {
    for (const hero of BALANCE_HEROES) {
      for (const archetype of OPENING_TYPES) {
        for (const stageTimeMs of [0, 119_000]) {
          expect(
            hitsToKill(hero, BASE_POWER, archetype, 1, stageTimeMs),
            `${hero} ${archetype} ${stageTimeMs}`
          ).toBe(1)
        }
      }
    }
  })

  it.each(stages)(
    "FR-006: stage %i: from 2:00 the band-geared hero needs at least 2 hits on a grunt and a runner",
    (stage) => {
      const power = gearedOf(stage)
      for (const hero of BALANCE_HEROES) {
        for (const archetype of OPENING_TYPES) {
          expect(
            hitsToKill(hero, power, archetype, stage, 120_000),
            `${hero} ${archetype}`
          ).toBeGreaterThanOrEqual(2)
        }
      }
    }
  )

  it.each(stages)(
    "SC-005: stage %i: each step makes the band-geared hero need more hits on a grunt than the step before",
    (stage) => {
      const power = gearedOf(stage)
      // 1 s after each step time
      const sampleTimes = REGULAR_STRENGTH_STEPS.map(
        (step) => Math.round(step.fromFraction * stageLengthMs(stage)) + 1_000
      )
      for (const hero of BALANCE_HEROES) {
        const hits = sampleTimes.map((stageTimeMs) =>
          hitsToKill(hero, power, "grunt", stage, stageTimeMs)
        )
        for (let index = 1; index < hits.length; index++) {
          expect(hits[index], `${hero} step ${index}: ${hits.join("/")}`).toBeGreaterThan(
            hits[index - 1]
          )
        }
      }
    }
  )

  it.each(stages)(
    "FR-007: stage %i: every regular type at 14:59.999 is within 10% of today's HP and damage at 15:00",
    (stage) => {
      const steppedTypes = ENEMY_ARCHETYPES.filter(
        (archetype) => archetype !== "boss" && archetype !== "elite"
      )
      for (const archetype of steppedTypes) {
        const stats = scaleEnemyStats(archetype, 899_999, stage)
        // Today's formula with its rounding: round(base x TIME_HP_DAMAGE_RISE x stage scale)
        const today = smoothRiseStats(archetype, 900_000, stage)
        expect(Math.abs(stats.hp - today.hp) / today.hp, `${archetype} HP`).toBeLessThanOrEqual(0.1)
        expect(
          Math.abs(stats.damage - today.damage) / today.damage,
          `${archetype} damage`
        ).toBeLessThanOrEqual(0.1)
      }
    }
  )

  it.each(stages)(
    "SC-008: stage %i: boss 1 at 5:00 takes the band-geared hero as long as with today's boss rule",
    (stage) => {
      const power = gearedOf(stage)
      const todayBossHp = smoothRiseStats("boss", 300_000, stage).hp
      for (const hero of BALANCE_HEROES) {
        const { expectedHit, attacksPerSecond } = heroCombatStats(hero, power)
        expect(timeToKillSeconds(hero, power, "boss", stage, 300_000), hero).toBe(
          todayBossHp / (expectedHit * attacksPerSecond)
        )
      }
    }
  )
})

// Feature 041 T005 (FR-016, FR-017, research R6): the crowd check. Basic attacks only, one target
// per attack, so the model is conservative for the Warrior's sweep.
describe("feature 041 FR-016: crowd check", () => {
  const CHECK_STAGES = [1, 10, 20, 30, 40, 50]
  const OPENING_TIMES_MS = [0, 10_000, 20_000, 30_000]

  it.each(CHECK_STAGES)(
    "stage %i: the band-geared hero kills at least as fast as enemies arrive in the first 30 s",
    (stage) => {
      const power = bandGearedPower(stage, bandGearedLevel(stage))
      for (const hero of BALANCE_HEROES) {
        for (const stageTimeMs of OPENING_TIMES_MS) {
          expect(
            killCapacity(hero, power, stage, stageTimeMs),
            `${hero} at ${stageTimeMs} ms`
          ).toBeGreaterThanOrEqual(arrivalRate(stage, "normal", stageTimeMs))
        }
      }
    }
  )

  it("stage 1: the base hero (no gear) also keeps up in the first 30 s", () => {
    for (const hero of BALANCE_HEROES) {
      for (const stageTimeMs of OPENING_TIMES_MS) {
        expect(
          killCapacity(hero, BASE_POWER, 1, stageTimeMs),
          `${hero} at ${stageTimeMs} ms`
        ).toBeGreaterThanOrEqual(arrivalRate(1, "normal", stageTimeMs))
      }
    }
  })

  it("kill capacity equals the attack rate in the opening and halves or more at 2:00", () => {
    for (const stage of [1, 20]) {
      const power = bandGearedPower(stage, bandGearedLevel(stage))
      for (const hero of BALANCE_HEROES) {
        const { attacksPerSecond } = heroCombatStats(hero, power)
        expect(killCapacity(hero, power, stage, 0)).toBeCloseTo(attacksPerSecond, 10)
        expect(killCapacity(hero, power, stage, 120_000)).toBeLessThanOrEqual(attacksPerSecond / 2)
      }
    }
  })

  it("the arrival rate is the spawn schedule's rate", () => {
    expect(arrivalRate(1, "normal", 0)).toBeCloseTo(0.7, 10)
    expect(arrivalRate(1, "normal", 120_000)).toBeCloseTo(2, 10)
  })

  it("the report lists one crowd line per stage, class and listed time, and six step rows", () => {
    // T006 (review of T005): pin the listed times and match whole lines so a time that merely
    // appears in another section of the report cannot satisfy the check.
    expect([...CROWD_REPORT_SECONDS]).toEqual([30, 60, 120, 180, 360, 540, 720])
    const report = balanceReport([1, 20], bandGearedLevel)
    const clockText = (seconds: number): string =>
      `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`
    for (const stage of [1, 20]) {
      const crowdStart = report.indexOf(`Crowd, stage ${stage} (normal)`)
      const stepStart = report.indexOf(`Steps, stage ${stage}:`)
      expect(crowdStart, `crowd section of stage ${stage}`).toBeGreaterThanOrEqual(0)
      expect(stepStart, `step section of stage ${stage}`).toBeGreaterThanOrEqual(0)
      const crowdLines = report.slice(crowdStart, stepStart > crowdStart ? stepStart : undefined)
      for (const hero of BALANCE_HEROES) {
        for (const seconds of CROWD_REPORT_SECONDS) {
          const line = new RegExp(
            `^${hero}\\s+${clockText(seconds)}\\s+\\d+\\.\\d{2}\\s+\\d+\\.\\d{2}$`,
            "m"
          )
          expect(crowdLines, `${hero} at ${clockText(seconds)} on stage ${stage}`).toMatch(line)
        }
      }
      const stepRows = report.slice(stepStart).split("\n").slice(2, 8)
      expect(stepRows).toHaveLength(6)
      for (const row of stepRows) expect(row).toMatch(/^\d\d:\d\d\s+\d+\s+\d+\s+\d+\/\d+\/\d+$/)
    }
  })
})

// T024 (FR-023, FR-026, SC-004): the play-test report for the task report and the quickstart.
describe("play-test report (T024)", () => {
  it("prints the balance report for stages 1, 10, 20, 30, 40 and 50", () => {
    const report = balanceReport([1, 10, 20, 30, 40, 50], bandGearedLevel)
    // FR-023: the base hero's time to kill a stage-1 grunt at 00:00 (mean of the three classes).
    const baseGruntSeconds = meanTimeToKill(BASE_POWER, "grunt", 1, START)
    expect(baseGruntSeconds).toBeGreaterThan(0)
    expect(report).toContain(
      `FR-023 base hero, stage-1 grunt at 00:00: ${baseGruntSeconds.toFixed(2)} s`
    )
    // The printout goes to the test log so the task report can quote it.
    console.log(report)
  })
})

// Feature 027 T007 (SC-001, research R7): the expected damage of one special-skill hit, crits
// included, at the band-geared hero of stage 10, level 15. Anchors re-recorded by feature 031 (reason:
// feature 031 removed the set bonus; old: Cleave 571, Blink 2,037, arrow 178, old multipliers 149 /
// 325 / 22).
describe("expectedSkillHit (feature 027, SC-001)", () => {
  const power = bandGearedPower(10, 15)
  const within5Percent = (actual: number, expected: number) =>
    expect(Math.abs(actual - expected) / expected).toBeLessThan(0.05)

  it("gives about 502 for the warrior's Cleave at 12x", () => {
    within5Percent(expectedSkillHit("warrior", power, CLEAVE_DAMAGE_MULT), 502)
  })

  // Feature 036 (research R8): crit chance is capped at 50% with no compensation, so the Mage's mean
  // crit factor drops (crit 67%, crit damage 296%); the anchor is the capped model's value, 1,440.45
  // (was 1,683 uncapped).
  it("gives about 1,440 for the mage's Blink at 10x", () => {
    within5Percent(expectedSkillHit("mage", power, BLINK_DAMAGE_MULT), 1440)
  })

  it("gives about 156 for one archer arrow at 4x", () => {
    within5Percent(expectedSkillHit("archer", power, STORM_DAMAGE_MULT), 156)
  })

  it("gives about 8 times one arrow for the thrown bow at 8x (play-test 2026-11-05)", () => {
    within5Percent(expectedSkillHit("archer", power, STORM_BOW_DAMAGE_MULT), 2 * 156)
  })

  it("gives about 131, 291 and 19 with the old multipliers (3.5, 4.0, 0.55) and no crit", () => {
    // The old model had no crit: atk x multiplier. expectedSkillHit includes the mean crit factor,
    // so divide it out. The factor comes from the model (expectedHit / nonCritHit of the same
    // hero), not from hand-tuned numbers.
    const withoutCrit = (heroId: "warrior" | "mage" | "archer", multiplier: number): number => {
      const { expectedHit, nonCritHit } = heroCombatStats(heroId, power)
      return expectedSkillHit(heroId, power, multiplier) / (expectedHit / nonCritHit)
    }
    within5Percent(withoutCrit("warrior", 3.5), 131)
    within5Percent(withoutCrit("mage", 4.0), 291)
    within5Percent(withoutCrit("archer", 0.55), 19)
  })

  it("scales linearly with the multiplier", () => {
    const single = expectedSkillHit("warrior", power, 1)
    expect(expectedSkillHit("warrior", power, 12)).toBeCloseTo(single * 12, 6)
  })
})

// Feature 036 T012 (FR-016, SC-005; research R3, R8): the balance model uses the crit cap. Only the
// Mage's band-geared crit chance passes 50%, so the Warrior's and the Archer's mean hits do not
// change; the Mage's mean hit is the capped one. The time-to-kill tests above still hold unchanged.
describe("crit cap in the balance model (feature 036, SC-005)", () => {
  const stages = Array.from({ length: 50 }, (_, index) => index + 1)
  const meanHit = (nonCritHit: number, critChance: number, critDmg: number): number =>
    nonCritHit * (1 + critChance * (critDmg - 1))

  it.each(stages)(
    "stage %i: the Warrior's and the Archer's crit chance is at most 50%, so their mean hit is unchanged",
    (stage) => {
      const power = bandGearedPower(stage, bandGearedLevel(stage))
      for (const hero of ["warrior", "archer"] as const) {
        const { critChance, critDmg } = heroStats(hero, power)
        const { expectedHit, nonCritHit } = heroCombatStats(hero, power)
        expect(critChance, hero).toBeLessThanOrEqual(0.5)
        // The uncapped mean hit (critChance itself), as before the cap
        expect(expectedHit, hero).toBeCloseTo(meanHit(nonCritHit, critChance, critDmg), 9)
      }
    }
  )

  it.each(stages)("stage %i: the Mage's mean hit uses min(0.5, crit chance)", (stage) => {
    const power = bandGearedPower(stage, bandGearedLevel(stage))
    const { critChance, critDmg } = heroStats("mage", power)
    const { expectedHit, nonCritHit } = heroCombatStats("mage", power)
    expect(expectedHit).toBeCloseTo(meanHit(nonCritHit, Math.min(0.5, critChance), critDmg), 9)
  })

  it("the Mage hits about 14% less on stage 10 and about 37% less on stage 50 than uncapped", () => {
    const changeAt = (stage: number): number => {
      const power = bandGearedPower(stage, bandGearedLevel(stage))
      const { critChance, critDmg } = heroStats("mage", power)
      const { expectedHit, nonCritHit } = heroCombatStats("mage", power)
      const uncapped = meanHit(nonCritHit, Math.min(1, critChance), critDmg)
      return Math.round((expectedHit / uncapped - 1) * 100)
    }
    expect(changeAt(10)).toBe(-14)
    expect(changeAt(50)).toBe(-37)
  })

  it("the special-skill hit uses the same capped chance", () => {
    const power = bandGearedPower(10, 15)
    const { atk, critChance, critDmg } = heroStats("mage", power)
    expect(critChance).toBeGreaterThan(0.5)
    expect(expectedSkillHit("mage", power, 1)).toBeCloseTo(atk * (1 + 0.5 * (critDmg - 1)), 9)
  })
})

// Feature 036 T012 (SC-002): with the band-geared gear, the Warrior takes 21% less damage on stage
// 10 and 30% less on stage 50; the Mage (cloth, no Defense) takes the same damage as before.
describe("damage taken by the band-geared hero (feature 036, SC-002)", () => {
  const reductionAt = (hero: "warrior" | "mage", stage: number): number =>
    damageTakenReduction(heroStats(hero, bandGearedPower(stage, bandGearedLevel(stage))).def)

  it("the Warrior takes 21% less on stage 10 and 30% less on stage 50", () => {
    expect(Math.round(reductionAt("warrior", 10) * 100) / 100).toBe(0.21)
    expect(Math.round(reductionAt("warrior", 50) * 100) / 100).toBe(0.3)
  })

  it.each(Array.from({ length: 50 }, (_, index) => index + 1))(
    "stage %i: the Mage's reduction is 0",
    (stage) => {
      expect(reductionAt("mage", stage)).toBe(0)
    }
  )
})
