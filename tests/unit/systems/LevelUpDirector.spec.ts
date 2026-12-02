// Feature 028: rewritten for the new rules (replaces the old stat-card and weapon-table tests).
import { describe, it, expect, vi, type Mock } from "vitest"
import { readFileSync, readdirSync } from "node:fs"
import { resolve } from "node:path"
import { LevelUpDirector } from "@/game/systems/LevelUpDirector"
import { phaserBridge } from "@/game/PhaserBridge"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import { createSceneStub } from "tests/helpers/phaserStub"
import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { ActiveSkillRegistry } from "@/game/systems/ActiveSkillSystem"
import type { Rng } from "@/data/rng"
import type { ActiveSkillId, BasicCardId } from "@/types/skills"
import { runXpRequired } from "@/data/runLevel.rules"
import { MEGA_OFFER_CHANCE } from "@/data/skills.catalog"
import { FALLBACK_HEAL_SHARE } from "@/data/fallbackCards.config"
import { PauseReasons } from "@/game/systems/PauseReasons"
import type { PauseReason } from "@/game/systems/PauseReasons"
import { makeTestRng } from "../../helpers/runRandomFixture"

// The run level curve (scale 1). feature 041 T004 (research R4, FR-011): 6 XP for level 1 and 14
// for level 2 (6 + 8 a level up to level 6); feature 028's curve needed 30 and 45.
const XP_L1 = 6
const XP_L2 = 14

/** Picks the first offerable card of the pool every time (pool order: actives, then passives). */
const FIRST: Rng = () => 0
/** Picks the last offerable card of the pool every time. */
const LAST: Rng = () => 0.999999

const FIVE = (key: string): string[] => [key, key, key, key, key]
const FOUR = (key: string): string[] => [key, key, key, key]
const ALL_ACTIVES: ActiveSkillId[] = [
  "twin_fang",
  "fireball",
  "shuriken",
  "toxic_pool",
  "wind_boomerang",
  "golden_ward",
]
const ALL_PASSIVES = [
  "might",
  "haste",
  "swift_feet",
  "vitality",
  "critical_eye",
  "deadly_strikes",
  "focus",
]

// ─── Stub factories ───────────────────────────────────────────────────────────

type PlayerStub = Player & {
  setRunPassives: ReturnType<typeof vi.fn>
  heal: ReturnType<typeof vi.fn>
}

/** Full player stub with all properties LevelUpDirector reads. */
const createLevelUpPlayerStub = (): PlayerStub =>
  ({
    atk: 100,
    maxHp: 500,
    def: 10,
    moveSpeed: 220,
    attackSpeed: 1,
    critChance: 0.05,
    critDmg: 1.5,
    pickupRadius: 80,
    setRunPassives: vi.fn(),
    heal: vi.fn(() => true),
    hp: 500,
  }) as unknown as PlayerStub

interface RegistryStub extends ActiveSkillRegistry {
  addSkill: Mock<(skillId: ActiveSkillId) => void>
  setSkillLevel: Mock<(skillId: ActiveSkillId, level: number) => void>
}

/** An ActiveSkillRegistry stub whose methods are plain mocks, so tests assert on the calls. */
const createRegistryStub = (): RegistryStub => ({
  addSkill: vi.fn<(skillId: ActiveSkillId) => void>(),
  setSkillLevel: vi.fn<(skillId: ActiveSkillId, level: number) => void>(),
})

/**
 * The real pause reasons on the scene stub, logging every set and clear in call order (feature
 * 036), so a test can see that "levelUp" is set before "skillChest" is cleared and never cleared
 * between chained offers. `onTransition` is the scene's hook: it runs on every pause and resume.
 */
class RecordingPauseReasons extends PauseReasons {
  readonly log: string[] = []

  override set(reason: PauseReason): void {
    this.log.push(`set ${reason}`)
    super.set(reason)
  }

  override clear(reason: PauseReason): void {
    this.log.push(`clear ${reason}`)
    super.clear(reason)
  }
}

interface MakeDirectorOpts {
  initialState?: ConstructorParameters<typeof LevelUpDirector>[8]
  random?: Rng
  xpScale?: number
  /** Feature 040: the run's basic-attack card. Absent: no options object (the default, null). */
  basicCardKey?: BasicCardId | null
}

const makeDirector = (opts: MakeDirectorOpts = {}) => {
  const scene = createSceneStub()
  const player = createLevelUpPlayerStub()
  const registry = createRegistryStub()
  const onBeforeResume = vi.fn()
  const onLevelUpTriggered = vi.fn()
  const onGoldGranted = vi.fn()
  const onHealed = vi.fn()
  const onTransition = vi.fn()
  const pauseReasons = new RecordingPauseReasons(scene as unknown as Phaser.Scene, {
    onTransition,
  })

  const director = new LevelUpDirector(
    scene as unknown as Phaser.Scene,
    player,
    registry,
    opts.random ?? makeTestRng("levelup"),
    opts.xpScale ?? 1,
    onGoldGranted,
    onHealed,
    onBeforeResume,
    opts.initialState,
    onLevelUpTriggered,
    pauseReasons,
    "basicCardKey" in opts ? { basicCardKey: opts.basicCardKey } : undefined
  )

  return {
    director,
    scene,
    player,
    registry,
    onBeforeResume,
    onGoldGranted,
    onHealed,
    onLevelUpTriggered,
    pauseReasons,
    onTransition,
  }
}

/**
 * Opens an offer and returns the card keys it shows. It grants exactly the XP the level still
 * needs (feature 036: XP above the need is kept, so a larger grant would chain more offers after
 * the pick; before 036 this helper added 1,000,000 XP and the surplus was dropped).
 */
const openOffer = (director: LevelUpDirector): string[] => {
  const offerSpy = spyOnBridge("run:levelup-offer")
  director.grantXp()
  const { cards } = offerSpy.mock.calls[offerSpy.mock.calls.length - 1][0]
  return cards.map((card) => card.cardKey)
}

/** The keys of the offer a fresh director shows with the given upgrades and random. */
const offerWith = (upgrades: string[], random: Rng): string[] =>
  openOffer(makeDirector({ initialState: { level: 2, xp: 0, upgrades }, random }).director)

/** Trigger a level-up with a scripted pick of the first card and select `cardKey`. */
const pickCard = (director: LevelUpDirector, cardKey: string) => {
  openOffer(director)
  phaserBridge.emit("cmd:select-levelup-card", { cardKey })
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("LevelUpDirector — XP threshold and scene pause", () => {
  it("emits run:levelup-offer and pauses the scene when XP threshold is met", () => {
    const { director, scene } = makeDirector()
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.addXp(XP_L1)

    expect(scene.scene.pause).toHaveBeenCalledTimes(1)
    expect(offerSpy).toHaveBeenCalledTimes(1)
    const { cards } = offerSpy.mock.calls[0][0]
    expect(cards.length).toBe(3)
    expect(cards[0].cardKey).toBeTruthy()
    expect(cards[0].level).toBeGreaterThanOrEqual(1)
  })

  it("does NOT emit an offer when XP falls below threshold", () => {
    const { director } = makeDirector()
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.addXp(XP_L1 - 1)

    expect(offerSpy).not.toHaveBeenCalled()
  })

  // feature 041 T004 (research R4): level 1 needs 6 XP at scale 1, so 12 at scale 2 (was 60)
  it("uses runXpRequired(level, xpScale): scale 2 needs 12 XP for level 1", () => {
    const { director } = makeDirector({ xpScale: 2 })
    const offerSpy = spyOnBridge("run:levelup-offer")
    const xpSpy = spyOnBridge("run:xp-changed")

    director.addXp(11)
    expect(offerSpy).not.toHaveBeenCalled()
    director.addXp(1)

    expect(offerSpy).toHaveBeenCalledTimes(1)
    expect(runXpRequired(1, 2)).toBe(12)
    expect(xpSpy).toHaveBeenLastCalledWith(expect.objectContaining({ needed: 12, level: 1 }))
  })

  it("getCurrentXp() and getCurrentLevel() report correct values after XP add", () => {
    const { director } = makeDirector()

    director.addXp(5)
    expect(director.getCurrentXp()).toBe(5)
    expect(director.getCurrentLevel()).toBe(1)
  })

  // Feature 036 (FR-007): XP collected while an offer waits used to be dropped; it now counts
  // toward the next level, and the next offer (if due) follows the pick.
  it("addXp while waiting for a card choice adds the XP but opens no second offer", () => {
    const { director } = makeDirector()
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.addXp(XP_L1) // triggers first level-up — modal now open
    offerSpy.mockClear()

    director.addXp(7)
    expect(offerSpy).not.toHaveBeenCalled()
    expect(director.getCurrentXp()).toBe(XP_L1 + 7)
  })

  it("isWaitingForChoice follows the offer", () => {
    const { director } = makeDirector({ random: FIRST })
    expect(director.isWaitingForChoice).toBe(false)

    director.addXp(XP_L1)
    expect(director.isWaitingForChoice).toBe(true)

    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "twin_fang" })
    expect(director.isWaitingForChoice).toBe(false)
  })
})

describe("LevelUpDirector — card selection and scene resume", () => {
  it("resumes the scene after a card is selected via cmd:select-levelup-card", () => {
    const { director, scene } = makeDirector({ random: FIRST })

    pickCard(director, "twin_fang")

    expect(scene.scene.resume).toHaveBeenCalledTimes(1)
  })

  it("calls onBeforeResume BEFORE scene.resume()", () => {
    const callOrder: string[] = []
    const { director, scene, onBeforeResume } = makeDirector({ random: FIRST })
    onBeforeResume.mockImplementation(() => callOrder.push("before"))
    scene.scene.resume.mockImplementation(() => callOrder.push("resume"))

    pickCard(director, "twin_fang")

    expect(callOrder).toEqual(["before", "resume"])
  })

  it("emits run:levelup-applied with the chosen cardKey", () => {
    const { director } = makeDirector({ random: FIRST })
    const appliedSpy = spyOnBridge("run:levelup-applied")

    pickCard(director, "twin_fang")

    expect(appliedSpy).toHaveBeenCalledWith({ cardKey: "twin_fang" })
  })

  // Feature 036 (FR-006): the pick spends exactly the level's need. The offer here took exactly
  // the need, so nothing is carried (the XP is no longer reset to 0 regardless).
  it("increments level and keeps no XP when the offer took exactly the need", () => {
    const { director } = makeDirector({ random: FIRST })

    pickCard(director, "twin_fang")

    expect(director.getCurrentLevel()).toBe(2)
    expect(director.getCurrentXp()).toBe(0)
  })

  // feature 041 T004 (research R4): level 2 needs 14 XP (was 45)
  it("allows another level-up after the first is resolved (level 2 needs 14 XP)", () => {
    const { director } = makeDirector({ random: FIRST })
    const offerSpy = spyOnBridge("run:levelup-offer")

    pickCard(director, "twin_fang")
    offerSpy.mockClear()

    director.addXp(XP_L2 - 1)
    expect(offerSpy).not.toHaveBeenCalled()
    director.addXp(1)
    expect(offerSpy).toHaveBeenCalledTimes(1)
  })

  it("ignores a selected key that is not in the pending offer", () => {
    const { director, scene, registry } = makeDirector({ random: FIRST })
    const appliedSpy = spyOnBridge("run:levelup-applied")
    const offered = openOffer(director)
    expect(offered).toEqual(["twin_fang", "fireball", "shuriken"])

    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "might" })
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "nonexistent_zxq" })

    expect(appliedSpy).not.toHaveBeenCalled()
    expect(registry.addSkill).not.toHaveBeenCalled()
    expect(scene.scene.resume).not.toHaveBeenCalled()
    expect(director.isWaitingForChoice).toBe(true)
  })
})

describe("LevelUpDirector — offers come from rollOffer (US1)", () => {
  it("a scripted levelup stream gives the expected keys", () => {
    expect(offerWith([], FIRST)).toEqual(["twin_fang", "fireball", "shuriken"])
    expect(offerWith([], LAST)).toEqual(["focus", "deadly_strikes", "critical_eye"])
  })

  it("never offers Blade Fury (twin_fang level 5) without Swift Feet", () => {
    for (const random of [FIRST, LAST, () => 0.5, () => 0.2]) {
      expect(offerWith(FOUR("twin_fang"), random)).not.toContain("twin_fang")
    }
  })

  it("offers Blade Fury once Swift Feet is owned", () => {
    // Feature 040 Revision 2 (FR-005a): Twin Fang at 4 with Swift Feet is a Mega candidate, so
    // FIRST's first draw (0, below MEGA_OFFER_CHANCE) puts Blade Fury first by the Mega rule.
    expect(offerWith([...FOUR("twin_fang"), "swift_feet"], FIRST)[0]).toBe("twin_fang")
  })

  it("never offers a 7th passive, whatever the draws", () => {
    const sixPassives = ALL_PASSIVES.slice(0, 6)
    for (const random of [FIRST, LAST, () => 0.5, () => 0.2, () => 0.8]) {
      expect(offerWith(sixPassives, random)).not.toContain("focus")
    }
  })

  it("never offers a skill at level 5", () => {
    const upgrades = [...FIVE("might"), ...FIVE("haste")]
    for (const random of [FIRST, LAST, () => 0.5, () => 0.2, () => 0.8]) {
      const offer = offerWith(upgrades, random)
      expect(offer).not.toContain("might")
      expect(offer).not.toContain("haste")
    }
  })

  it("fills the offer with fallbacks when nothing is left to offer", () => {
    const everything = [...ALL_ACTIVES.flatMap(FIVE), ...ALL_PASSIVES.flatMap(FIVE)]

    expect(offerWith(everything, FIRST)).toEqual([
      "fallback_heal",
      "fallback_gold",
      "fallback_heal",
    ])
  })

  it("builds cards with skillKind, effect, title and Mega flag from the rules", () => {
    const { director } = makeDirector({
      initialState: { level: 2, xp: 0, upgrades: [...FOUR("twin_fang"), "swift_feet"] },
      random: FIRST,
    })
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.addXp(1_000_000)

    // Feature 040 Revision 2 (FR-005a): FIRST's Mega draw (0) puts the Mega first; the other two
    // cards come from the non-Mega cards (Fireball, Shuriken).
    const [mega, ...rest] = offerSpy.mock.calls[0][0].cards
    expect(mega).toMatchObject({
      cardKey: "twin_fang",
      skillKind: "active",
      level: 5,
      maxLevel: 5,
      isMega: true,
      rarity: "legendary",
      effect: { kind: "active-skill", skillId: "twin_fang", level: 5 },
    })
    expect(rest.map((card) => card.skillKind)).toEqual(["active", "active"])
  })

  it("SkillCard objects no longer carry pairedActiveTitle", () => {
    // feature 030: the card face derives the pair from the catalog (research R2)
    const everythingButMight = [
      ...ALL_ACTIVES.flatMap(FIVE),
      ...ALL_PASSIVES.filter((key) => key !== "might" && key !== "focus").flatMap(FIVE),
    ]
    const { director } = makeDirector({
      initialState: { level: 2, xp: 0, upgrades: everythingButMight },
      random: FIRST,
    })
    const offerSpy = spyOnBridge("run:levelup-offer")
    director.addXp(1_000_000)
    const cards = offerSpy.mock.calls[0][0].cards
    expect(cards.find((card) => card.cardKey === "might")).toBeDefined()
    for (const card of cards) expect(card).not.toHaveProperty("pairedActiveTitle")

    const activeDirector = makeDirector({ random: FIRST })
    const activeOffer = spyOnBridge("run:levelup-offer")
    activeDirector.director.addXp(XP_L1)
    for (const card of activeOffer.mock.calls[0][0].cards) {
      expect(card).not.toHaveProperty("pairedActiveTitle")
    }
  })

  it("builds passive and fallback cards with their own effect kinds", () => {
    const passiveDirector = makeDirector({ random: LAST })
    const passiveOffer = spyOnBridge("run:levelup-offer")
    passiveDirector.director.addXp(XP_L1)
    expect(passiveOffer.mock.calls[0][0].cards[0]).toMatchObject({
      cardKey: "focus",
      skillKind: "passive",
      effect: { kind: "passive-skill", skillId: "focus", level: 1 },
    })

    const everything = [...ALL_ACTIVES.flatMap(FIVE), ...ALL_PASSIVES.flatMap(FIVE)]
    const fallbackDirector = makeDirector({
      initialState: { level: 2, xp: 0, upgrades: everything },
      random: FIRST,
    })
    const fallbackOffer = spyOnBridge("run:levelup-offer")
    fallbackDirector.director.addXp(1_000_000)
    expect(fallbackOffer.mock.calls[0][0].cards.map((card) => card.effect)).toEqual([
      { kind: "fallback", reward: "heal" },
      { kind: "fallback", reward: "gold" },
      { kind: "fallback", reward: "heal" },
    ])
  })
})

describe("LevelUpDirector — picking skills", () => {
  it("an active pick calls addSkill then setSkillLevel", () => {
    const { director, registry } = makeDirector({ random: FIRST })

    pickCard(director, "twin_fang")

    expect(registry.addSkill).toHaveBeenCalledWith("twin_fang")
    expect(registry.setSkillLevel).toHaveBeenCalledWith("twin_fang", 1)
    expect(registry.addSkill.mock.invocationCallOrder[0]).toBeLessThan(
      registry.setSkillLevel.mock.invocationCallOrder[0]
    )
  })

  it("a later pick of the same active only raises its level", () => {
    const { director, registry } = makeDirector({
      initialState: { level: 2, xp: 0, upgrades: ["twin_fang"] },
      random: FIRST,
    })
    registry.addSkill.mockClear()

    pickCard(director, "twin_fang")

    expect(registry.addSkill).not.toHaveBeenCalled()
    expect(registry.setSkillLevel).toHaveBeenLastCalledWith("twin_fang", 2)
  })

  it("reaching level 5 emits run:skill-mega", () => {
    const { director, registry } = makeDirector({
      initialState: { level: 2, xp: 0, upgrades: [...FOUR("twin_fang"), "swift_feet"] },
      random: FIRST,
    })
    const megaSpy = spyOnBridge("run:skill-mega")

    pickCard(director, "twin_fang")

    expect(registry.setSkillLevel).toHaveBeenLastCalledWith("twin_fang", 5)
    expect(megaSpy).toHaveBeenCalledWith({ weaponId: "twin_fang" })
  })

  it("a passive pick calls player.setRunPassives with the new levels and emits run:stats-changed", () => {
    const { director, player } = makeDirector({ random: LAST })
    const statsSpy = spyOnBridge("run:stats-changed")

    pickCard(director, "focus")

    expect(player.setRunPassives).toHaveBeenLastCalledWith({ focus: 1 })
    expect(statsSpy).toHaveBeenCalledTimes(1)
    expect(statsSpy.mock.calls[0][0].stats).toMatchObject({ atk: 100, hp: 500 })
  })

  it("run:stats-changed keeps the uncapped critChance of a hero at 0.67 (feature 036, FR-015)", () => {
    const { director, player } = makeDirector({ random: LAST })
    // The player stub has no capped roll chance of its own: the event must send the stat.
    Object.assign(player, { critChance: 0.67, critRollChance: 0.5 })
    const statsSpy = spyOnBridge("run:stats-changed")

    pickCard(director, "focus")

    expect(statsSpy).toHaveBeenCalledTimes(1)
    expect(statsSpy.mock.calls[0][0].stats.critChance).toBe(0.67)
  })

  it("passive levels accumulate across picks", () => {
    const { director, player } = makeDirector({
      // Every active is maxed, so the first card of the pool is a passive.
      initialState: { level: 2, xp: 0, upgrades: [...ALL_ACTIVES.flatMap(FIVE), "might"] },
      random: FIRST,
    })
    player.setRunPassives.mockClear()

    pickCard(director, "might")

    expect(player.setRunPassives).toHaveBeenCalledTimes(1)
    expect(player.setRunPassives).toHaveBeenLastCalledWith(expect.objectContaining({ might: 2 }))
  })

  it("an active pick does not touch the player stats", () => {
    const { director, player } = makeDirector({ random: FIRST })
    const statsSpy = spyOnBridge("run:stats-changed")

    pickCard(director, "twin_fang")

    expect(player.setRunPassives).not.toHaveBeenCalled()
    expect(statsSpy).not.toHaveBeenCalled()
  })
})

describe("LevelUpDirector — fallback cards", () => {
  const everything = [...ALL_ACTIVES.flatMap(FIVE), ...ALL_PASSIVES.flatMap(FIVE)]
  const makeMaxedDirector = () =>
    makeDirector({ initialState: { level: 5, xp: 0, upgrades: everything }, random: FIRST })

  it("fallback_heal heals 30% of max HP and changes no skill", () => {
    const { director, player, registry } = makeMaxedDirector()
    player.setRunPassives.mockClear()
    registry.addSkill.mockClear()
    registry.setSkillLevel.mockClear()
    const appliedSpy = spyOnBridge("run:levelup-applied")

    pickCard(director, "fallback_heal")

    expect(player.heal).toHaveBeenCalledTimes(1)
    expect(player.heal).toHaveBeenCalledWith(500 * FALLBACK_HEAL_SHARE)
    expect(player.setRunPassives).not.toHaveBeenCalled()
    expect(registry.addSkill).not.toHaveBeenCalled()
    expect(registry.setSkillLevel).not.toHaveBeenCalled()
    expect(appliedSpy).toHaveBeenCalledWith({ cardKey: "fallback_heal" })
    expect(director.getCurrentLevel()).toBe(6)
  })

  // T013 review: the HP bar must refresh at once; Player.heal says whether the integer HP changed.
  it("fallback_heal calls onHealed() when the heal changed HP", () => {
    const { director, onHealed } = makeMaxedDirector()

    pickCard(director, "fallback_heal")

    expect(onHealed).toHaveBeenCalledTimes(1)
  })

  it("fallback_heal does not call onHealed() when HP did not change (already full)", () => {
    const { director, player, onHealed } = makeMaxedDirector()
    player.heal.mockReturnValue(false)

    pickCard(director, "fallback_heal")

    expect(player.heal).toHaveBeenCalledTimes(1)
    expect(onHealed).not.toHaveBeenCalled()
  })

  it("fallback_gold and skill picks never call onHealed()", () => {
    const { director, onHealed } = makeMaxedDirector()
    pickCard(director, "fallback_gold")
    expect(onHealed).not.toHaveBeenCalled()

    const fresh = makeDirector({ random: FIRST })
    const [firstKey] = openOffer(fresh.director)
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: firstKey })
    expect(fresh.director.getCurrentLevel()).toBe(2)
    expect(fresh.onHealed).not.toHaveBeenCalled()
  })

  it("fallback_gold calls onGoldGranted() once and advances the run level", () => {
    const { director, player, onGoldGranted } = makeMaxedDirector()
    const appliedSpy = spyOnBridge("run:levelup-applied")

    pickCard(director, "fallback_gold")

    expect(onGoldGranted).toHaveBeenCalledTimes(1)
    expect(player.heal).not.toHaveBeenCalled()
    expect(appliedSpy).toHaveBeenCalledWith({ cardKey: "fallback_gold" })
    expect(director.getCurrentLevel()).toBe(6)
  })

  it("a fallback pick never enters the snapshot or the skill levels", () => {
    const { director } = makeMaxedDirector()
    const before = director.getRunSkillLevels()

    pickCard(director, "fallback_heal")

    expect(director.getActiveUpgradesSnapshot()).not.toContain("fallback_heal")
    expect(director.getActiveUpgradesSnapshot()).toHaveLength(everything.length)
    expect(director.getRunSkillLevels()).toBe(before)
  })
})

describe("LevelUpDirector — restore (R14)", () => {
  it("skips unknown keys and levels above 5, then applies the passives once", () => {
    const { player, registry, director } = makeDirector({
      initialState: {
        level: 3,
        xp: 0,
        upgrades: [
          "arcane_orb",
          "sharper_strikes",
          "iron_skin",
          ...FIVE("twin_fang"),
          "twin_fang", // a 6th level is ignored
          "swift_feet",
          "fallback_heal",
        ],
      },
    })

    expect(director.getActiveUpgradesSnapshot()).toEqual([...FIVE("twin_fang"), "swift_feet"])
    expect(registry.setSkillLevel).toHaveBeenLastCalledWith("twin_fang", 5)
    expect(player.setRunPassives).toHaveBeenCalledTimes(1)
    // The levels of the actives travel along; the rules read only the passives.
    expect(player.setRunPassives).toHaveBeenCalledWith({ twin_fang: 5, swift_feet: 1 })
  })

  it("restores [twin_fang x5, swift_feet] as Twin Fang level 5 (no pair or slot check)", () => {
    const { registry } = makeDirector({
      initialState: { level: 3, xp: 0, upgrades: [...FIVE("twin_fang"), "swift_feet"] },
    })

    expect(registry.setSkillLevel).toHaveBeenLastCalledWith("twin_fang", 5)
  })

  it("does not check slots on restore: seven passives are all restored", () => {
    const { director } = makeDirector({
      initialState: { level: 3, xp: 0, upgrades: ALL_PASSIVES },
    })

    expect(director.getActiveUpgradesSnapshot()).toEqual(ALL_PASSIVES)
  })

  it("restores silently: no offer, no mega event", () => {
    const offerSpy = spyOnBridge("run:levelup-offer")
    const megaSpy = spyOnBridge("run:skill-mega")

    makeDirector({
      initialState: { level: 3, xp: 0, upgrades: [...FIVE("twin_fang"), "swift_feet"] },
    })

    expect(offerSpy).not.toHaveBeenCalled()
    expect(megaSpy).not.toHaveBeenCalled()
  })

  it("applies the restored loadout to the registry and broadcasts the stats once", () => {
    const statsSpy = spyOnBridge("run:stats-changed")

    const { registry } = makeDirector({
      initialState: { level: 3, xp: 0, upgrades: ["twin_fang", "might"] },
    })

    expect(registry.setSkillLevel).toHaveBeenLastCalledWith("twin_fang", 1)
    expect(statsSpy).toHaveBeenCalledTimes(1)
  })

  it("restores level and XP, with the stage scale for the threshold", () => {
    const { director } = makeDirector({
      initialState: { level: 5, xp: 8, upgrades: [] },
      xpScale: 2,
    })
    const xpSpy = spyOnBridge("run:xp-changed")

    director.forceEmitCurrentState()

    expect(director.getCurrentLevel()).toBe(5)
    expect(director.getCurrentXp()).toBe(8)
    expect(xpSpy).toHaveBeenLastCalledWith({ xp: 8, needed: runXpRequired(5, 2), level: 5 })
  })
})

describe("LevelUpDirector — Focus and cached levels", () => {
  it("Focus lowers the cooldown factor but touches nothing of the hero special skill (FR-016)", () => {
    const { director } = makeDirector({ random: LAST })
    expect(director.cooldownFactor).toBe(1)

    pickCard(director, "focus")

    expect(director.cooldownFactor).toBeCloseTo(0.94, 10)
    // The special skills never read the factor: it only reaches ActiveSkillSystem.
    const skillsDir = resolve("src/game/systems/skills")
    for (const file of readdirSync(skillsDir)) {
      expect(readFileSync(resolve(skillsDir, file), "utf8")).not.toMatch(/cooldownFactor/i)
    }
  })

  it("restores the factor from the saved Focus levels", () => {
    const { director } = makeDirector({
      initialState: { level: 3, xp: 0, upgrades: FIVE("focus") },
    })

    expect(director.cooldownFactor).toBeCloseTo(0.7, 10)
  })

  it("getRunSkillLevels() returns the same object until a level changes", () => {
    const { director } = makeDirector({ random: FIRST })
    const first = director.getRunSkillLevels()
    expect(director.getRunSkillLevels()).toBe(first)
    expect(first).toEqual({})

    pickCard(director, "twin_fang")

    const second = director.getRunSkillLevels()
    expect(second).not.toBe(first)
    expect(second).toEqual({ twin_fang: 1 })
    expect(director.getRunSkillLevels()).toBe(second)
  })
})

describe("LevelUpDirector — getActiveUpgradesSnapshot", () => {
  it("returns empty array before any picks", () => {
    const { director } = makeDirector()
    expect(director.getActiveUpgradesSnapshot()).toEqual([])
  })

  it("returns picked cardKeys in insertion order", () => {
    const { director } = makeDirector({ random: FIRST })

    pickCard(director, "twin_fang")

    expect(director.getActiveUpgradesSnapshot()).toEqual(["twin_fang"])
  })

  it("repeats a key for each additional pick of the same card", () => {
    const { director } = makeDirector({ random: FIRST })

    pickCard(director, "twin_fang")
    pickCard(director, "twin_fang")

    expect(director.getActiveUpgradesSnapshot()).toEqual(["twin_fang", "twin_fang"])
  })
})

describe("LevelUpDirector — restoreOffer", () => {
  it("restoreOffer with valid pendingChoiceKeys re-emits run:levelup-offer", () => {
    const { director } = makeDirector({
      initialState: {
        level: 2,
        xp: 0,
        upgrades: [],
        pendingChoiceKeys: ["might", "swift_feet", "fireball"],
      },
    })
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.restoreOffer()

    expect(offerSpy).toHaveBeenCalledTimes(1)
    const { cards } = offerSpy.mock.calls[0][0]
    expect(cards.map((c: { cardKey: string }) => c.cardKey)).toEqual([
      "might",
      "swift_feet",
      "fireball",
    ])
    expect(director.isWaitingForChoice).toBe(true)
  })

  it("a pending offer with an unknown key is dropped whole, silently", () => {
    const { director } = makeDirector({
      initialState: {
        level: 2,
        xp: 0,
        upgrades: [],
        pendingChoiceKeys: ["might", "iron_skin", "fireball"],
      },
    })
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.restoreOffer()

    expect(offerSpy).not.toHaveBeenCalled()
    expect(director.getPendingChoiceKeys()).toBeNull()
    expect(director.isWaitingForChoice).toBe(false)
  })

  it("restoreOffer is a no-op when there are no pending choices", () => {
    const { director } = makeDirector()
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.restoreOffer() // nothing pending

    expect(offerSpy).not.toHaveBeenCalled()
  })
})

describe("LevelUpDirector — destroy", () => {
  it("destroy() unsubscribes from cmd:select-levelup-card so no further handling occurs", () => {
    const { director, scene } = makeDirector({ random: FIRST })

    director.addXp(XP_L1) // open modal
    director.destroy() // unsubscribe

    scene.scene.resume.mockClear()
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "twin_fang" })

    // After destroy, the handler should not resume the scene
    expect(scene.scene.resume).not.toHaveBeenCalled()
  })
})

describe("LevelUpDirector — grantXp", () => {
  it("grantXp() with no amount emits exactly one offer with 3 cards and pauses the scene", () => {
    const { director, scene } = makeDirector()
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.grantXp()

    expect(offerSpy).toHaveBeenCalledTimes(1)
    expect(offerSpy.mock.calls[0][0].cards.length).toBe(3)
    expect(scene.scene.pause).toHaveBeenCalledTimes(1)
  })

  it("applies the first offered card after grantXp() and resumes the scene", () => {
    const { director, scene } = makeDirector()
    const offerSpy = spyOnBridge("run:levelup-offer")
    const appliedSpy = spyOnBridge("run:levelup-applied")

    director.grantXp()
    const firstOfferedKey = offerSpy.mock.calls[0][0].cards[0].cardKey
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: firstOfferedKey })

    expect(appliedSpy).toHaveBeenCalledWith({ cardKey: firstOfferedKey })
    expect(director.getActiveUpgradesSnapshot()).toContain(firstOfferedKey)
    expect(scene.scene.resume).toHaveBeenCalledTimes(1)
  })

  it("grantXp(3) below the threshold raises XP without an offer", () => {
    const { director } = makeDirector()
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.grantXp(3)

    expect(offerSpy).not.toHaveBeenCalled()
    expect(director.getCurrentXp()).toBe(3)
  })

  // Feature 036 (FR-007): the grant is no longer dropped while an offer waits. With no amount
  // nothing is missing for the level (the offer is already due), so it grants nothing; an amount
  // is added and counts after the pick, with no second offer.
  it("grantXp() grants nothing while an offer is pending, and grantXp(n) adds without a second offer", () => {
    const { director } = makeDirector()
    const offerSpy = spyOnBridge("run:levelup-offer")
    const xpSpy = spyOnBridge("run:xp-changed")

    director.grantXp()
    const xpWhilePending = director.getCurrentXp()
    const offered = offerSpy.mock.calls[0][0].cards[0].cardKey
    offerSpy.mockClear()

    director.grantXp()
    expect(director.getCurrentXp()).toBe(xpWhilePending)

    director.grantXp(5)
    expect(offerSpy).not.toHaveBeenCalled()
    expect(director.getCurrentXp()).toBe(xpWhilePending + 5)

    phaserBridge.emit("cmd:select-levelup-card", { cardKey: offered })
    expect(xpSpy).toHaveBeenLastCalledWith({ xp: 5, needed: XP_L2, level: 2 })
  })

  it("grantXp(0) and grantXp(-5) change nothing", () => {
    const { director } = makeDirector()
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.grantXp(0)
    director.grantXp(-5)

    expect(offerSpy).not.toHaveBeenCalled()
    expect(director.getCurrentXp()).toBe(0)
  })

  it.each([NaN, Infinity, -Infinity])("grantXp(%s) changes nothing", (nonFiniteAmount) => {
    const { director } = makeDirector()
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.grantXp(nonFiniteAmount)

    expect(offerSpy).not.toHaveBeenCalled()
    expect(director.getCurrentXp()).toBe(0)
  })
})

// Feature 028 T023 (FR-021, FR-022; research R9; plan review C1): the boss skill chest.
describe("LevelUpDirector — skill chest", () => {
  const CHEST_STATE = {
    level: 4,
    xp: 7,
    upgrades: ["twin_fang", "twin_fang", "fireball", "might"],
  }
  const openChestWith = (opts: MakeDirectorOpts = {}) => {
    const made = makeDirector({ initialState: CHEST_STATE, random: FIRST, ...opts })
    const openedSpy = spyOnBridge("run:skill-chest-opened")
    made.director.openSkillChest()
    const upgrades = openedSpy.mock.calls[openedSpy.mock.calls.length - 1][0].upgrades
    return { ...made, upgrades, openedSpy }
  }

  it("canOpenSkillChest is true when nothing is open", () => {
    expect(makeDirector().director.canOpenSkillChest).toBe(true)
  })

  it("canOpenSkillChest is false while an offer is waiting", () => {
    const { director } = makeDirector()
    director.addXp(1_000_000)
    expect(director.canOpenSkillChest).toBe(false)
  })

  it("canOpenSkillChest is false while the chest screen is open, and true after it closes", () => {
    const { director } = openChestWith()
    expect(director.canOpenSkillChest).toBe(false)

    phaserBridge.emit("cmd:close-skill-chest", {})

    expect(director.canOpenSkillChest).toBe(true)
  })

  it("applies 3 upgrades of owned skills, each at its new level, and emits them together", () => {
    const { upgrades, director, registry, player } = openChestWith()

    expect(upgrades).toHaveLength(3)
    expect(upgrades.map((card) => [card.cardKey, card.level]).sort()).toEqual([
      ["fireball", 2],
      ["might", 2],
      ["twin_fang", 3],
    ])
    expect(director.getRunSkillLevels()).toMatchObject({ twin_fang: 3, fireball: 2, might: 2 })
    expect(registry.setSkillLevel).toHaveBeenCalledWith("twin_fang", 3)
    expect(registry.setSkillLevel).toHaveBeenCalledWith("fireball", 2)
    expect(player.setRunPassives).toHaveBeenLastCalledWith(expect.objectContaining({ might: 2 }))
  })

  // Feature 036: the chest itself still changes neither; XP collected while it is open now
  // counts (see "addXp while the chest screen is open adds the XP" below).
  it("the chest itself does not change the run level or the XP", () => {
    const { director } = openChestWith()

    expect(director.getCurrentLevel()).toBe(CHEST_STATE.level)
    expect(director.getCurrentXp()).toBe(CHEST_STATE.xp)
  })

  it("emits one run:levelup-applied per upgrade", () => {
    const made = makeDirector({ initialState: CHEST_STATE, random: FIRST })
    const appliedSpy = spyOnBridge("run:levelup-applied")

    made.director.openSkillChest()

    expect(appliedSpy.mock.calls.map(([payload]) => payload.cardKey).sort()).toEqual([
      "fireball",
      "might",
      "twin_fang",
    ])
  })

  it("raises the registry level when an active rose and emits run:stats-changed when a passive rose", () => {
    const made = makeDirector({ initialState: CHEST_STATE, random: FIRST })
    const statsSpy = spyOnBridge("run:stats-changed")
    // The constructor already restored levels; only the chest's own calls count here.
    made.registry.setSkillLevel.mockClear()

    made.director.openSkillChest()

    expect(made.registry.setSkillLevel).toHaveBeenCalled()
    expect(statsSpy).toHaveBeenCalled()
  })

  it("an owned active at level 4 with its pair becomes the Mega and emits run:skill-mega", () => {
    const made = makeDirector({
      initialState: { level: 4, xp: 0, upgrades: [...FOUR("twin_fang"), "swift_feet"] },
      random: FIRST,
    })
    const megaSpy = spyOnBridge("run:skill-mega")
    const openedSpy = spyOnBridge("run:skill-chest-opened")

    made.director.openSkillChest()
    // Feature 032: chest Megas arrive on close.
    phaserBridge.emit("cmd:close-skill-chest", {})

    expect(megaSpy).toHaveBeenCalledWith({ weaponId: "twin_fang" })
    const { upgrades } = openedSpy.mock.calls[0][0]
    expect(upgrades.find((card) => card.cardKey === "twin_fang")).toMatchObject({
      level: 5,
      isMega: true,
    })
  })

  it("fills the missing places with fallback rewards", () => {
    const made = makeDirector({
      initialState: { level: 2, xp: 0, upgrades: ["twin_fang"] },
      random: FIRST,
    })
    const openedSpy = spyOnBridge("run:skill-chest-opened")

    made.director.openSkillChest()

    const { upgrades } = openedSpy.mock.calls[0][0]
    expect(upgrades).toHaveLength(3)
    expect(upgrades.filter((card) => card.skillKind === "fallback")).toHaveLength(2)
    expect(made.director.getRunSkillLevels()).toEqual({ twin_fang: 2 })
  })

  it("a fallback upgrade grants its reward", () => {
    const made = makeDirector({
      initialState: { level: 2, xp: 0, upgrades: ["twin_fang"] },
      random: FIRST,
    })

    made.director.openSkillChest()

    const rewards = made.player.heal.mock.calls.length + made.onGoldGranted.mock.calls.length
    expect(rewards).toBe(2)
  })

  it("calls the snapshot hook once, after the upgrades are applied", () => {
    const made = makeDirector({ initialState: CHEST_STATE, random: FIRST })
    const seen: string[][] = []
    made.onLevelUpTriggered.mockImplementation(() => {
      seen.push(made.director.getActiveUpgradesSnapshot())
    })

    made.director.openSkillChest()

    expect(made.onLevelUpTriggered).toHaveBeenCalledTimes(1)
    expect(seen[0].filter((key) => key === "twin_fang")).toHaveLength(3)
    expect(seen[0].filter((key) => key === "fireball")).toHaveLength(2)
    expect(seen[0].filter((key) => key === "might")).toHaveLength(2)
  })

  it("pauses the scene with the skillChest reason, and the close command resumes it", () => {
    const { scene } = openChestWith()
    expect(scene.scene.pause).toHaveBeenCalledTimes(1)

    phaserBridge.emit("cmd:close-skill-chest", {})

    expect(scene.scene.resume).toHaveBeenCalledTimes(1)
  })

  it("closing twice is harmless", () => {
    const { scene } = openChestWith()

    phaserBridge.emit("cmd:close-skill-chest", {})
    phaserBridge.emit("cmd:close-skill-chest", {})

    expect(scene.scene.resume).toHaveBeenCalledTimes(1)
  })

  // Feature 036 (FR-007, spec edge case): XP collected while the chest screen is open used to be
  // dropped; it now counts, and a level-up it makes due opens when the chest screen closes.
  it("addXp while the chest screen is open adds the XP without an offer, and the close opens it", () => {
    const { director } = openChestWith()
    const offerSpy = spyOnBridge("run:levelup-offer")
    const need = runXpRequired(CHEST_STATE.level, 1)

    director.addXp(need)
    expect(director.getCurrentXp()).toBe(CHEST_STATE.xp + need)
    expect(director.isWaitingForChoice).toBe(false)
    expect(offerSpy).not.toHaveBeenCalled()

    phaserBridge.emit("cmd:close-skill-chest", {})

    expect(offerSpy).toHaveBeenCalledTimes(1)
    expect(director.isWaitingForChoice).toBe(true)
    expect(director.getCurrentXp()).toBe(CHEST_STATE.xp + need)
  })

  it("without enough XP the chest close opens no offer and resumes the scene", () => {
    const { director, scene } = openChestWith()
    const offerSpy = spyOnBridge("run:levelup-offer")
    const need = runXpRequired(CHEST_STATE.level, 1)

    director.addXp(need - CHEST_STATE.xp - 1)
    phaserBridge.emit("cmd:close-skill-chest", {})

    expect(offerSpy).not.toHaveBeenCalled()
    expect(director.isWaitingForChoice).toBe(false)
    expect(director.getCurrentXp()).toBe(need - 1)
    expect(scene.scene.resume).toHaveBeenCalledTimes(1)
  })

  it("does nothing when it cannot open (an offer is waiting)", () => {
    const made = makeDirector({ initialState: CHEST_STATE, random: FIRST })
    made.director.addXp(1_000_000)
    const openedSpy = spyOnBridge("run:skill-chest-opened")

    made.director.openSkillChest()

    expect(openedSpy).not.toHaveBeenCalled()
  })

  it("the run-level up path is unchanged after a chest", () => {
    const made = makeDirector({ initialState: CHEST_STATE, random: FIRST })
    made.director.openSkillChest()
    phaserBridge.emit("cmd:close-skill-chest", {})

    pickCard(made.director, "shuriken")

    expect(made.director.getCurrentLevel()).toBe(CHEST_STATE.level + 1)
  })

  it("destroy() removes the close listener", () => {
    const { director, scene } = openChestWith()
    director.destroy()

    phaserBridge.emit("cmd:close-skill-chest", {})

    expect(scene.scene.resume).not.toHaveBeenCalled()
  })
})

// Feature 032 (FR-005; research R4.1; data-model "Chest Megas held until the chest screen
// closes"): a Mega reached through a skill chest is announced when the chest screen closes, so
// its flash is not hidden behind the chest screen.
describe("LevelUpDirector — chest Megas held until the chest screen closes (feature 032)", () => {
  /** twin_fang at level 4 with its pair: a chest with FIRST takes it to level 5 (the Mega). */
  const ONE_MEGA_STATE = { level: 4, xp: 0, upgrades: [...FOUR("twin_fang"), "swift_feet"] }

  it("(a) emits no run:skill-mega while the chest opens, and exactly one on close", () => {
    const { director } = makeDirector({ initialState: ONE_MEGA_STATE, random: FIRST })
    const megaSpy = spyOnBridge("run:skill-mega")

    director.openSkillChest()
    expect(megaSpy).not.toHaveBeenCalled()

    phaserBridge.emit("cmd:close-skill-chest", {})

    expect(megaSpy).toHaveBeenCalledTimes(1)
    expect(megaSpy).toHaveBeenCalledWith({ weaponId: "twin_fang" })
  })

  it("(b) a chest that makes two Megas emits both on close, in the order the chest applied them", () => {
    // Both actives at level 4 with their pairs maxed, so the chest can only raise the two actives.
    // LAST takes fireball first, so the order differs from the catalogue order.
    const { director } = makeDirector({
      initialState: {
        level: 4,
        xp: 0,
        upgrades: [...FOUR("twin_fang"), ...FOUR("fireball"), ...FIVE("swift_feet"), ...FIVE("might")],
      },
      random: LAST,
    })
    const megaSpy = spyOnBridge("run:skill-mega")
    const appliedSpy = spyOnBridge("run:levelup-applied")

    director.openSkillChest()
    expect(megaSpy).not.toHaveBeenCalled()
    const appliedActives = appliedSpy.mock.calls
      .map(([payload]) => payload.cardKey)
      .filter((cardKey) => cardKey === "twin_fang" || cardKey === "fireball")

    phaserBridge.emit("cmd:close-skill-chest", {})

    const megaOrder = megaSpy.mock.calls.map(([payload]) => payload.weaponId)
    expect(megaOrder).toEqual(["fireball", "twin_fang"])
    expect(megaOrder).toEqual(appliedActives)
  })

  it("(c) a second close emits nothing more", () => {
    const { director } = makeDirector({ initialState: ONE_MEGA_STATE, random: FIRST })
    const megaSpy = spyOnBridge("run:skill-mega")
    director.openSkillChest()
    phaserBridge.emit("cmd:close-skill-chest", {})
    const afterFirstClose = megaSpy.mock.calls.length

    phaserBridge.emit("cmd:close-skill-chest", {})

    expect(megaSpy).toHaveBeenCalledTimes(afterFirstClose)
  })

  it("(d) a close after destroy() with the chest open emits nothing", () => {
    const { director } = makeDirector({ initialState: ONE_MEGA_STATE, random: FIRST })
    const megaSpy = spyOnBridge("run:skill-mega")
    director.openSkillChest()
    director.destroy()
    const beforeClose = megaSpy.mock.calls.length

    phaserBridge.emit("cmd:close-skill-chest", {})

    expect(megaSpy).toHaveBeenCalledTimes(beforeClose)
  })

  it("(e) a Mega reached through a level-up card after a chest is emitted at the pick", () => {
    // The chest takes twin_fang from 3 to 4 (no Mega); the card then takes it to 5.
    const { director } = makeDirector({
      initialState: { level: 4, xp: 0, upgrades: ["twin_fang", "twin_fang", "twin_fang", "swift_feet"] },
      random: FIRST,
    })
    const megaSpy = spyOnBridge("run:skill-mega")
    director.openSkillChest()
    phaserBridge.emit("cmd:close-skill-chest", {})
    expect(director.getRunSkillLevels()).toMatchObject({ twin_fang: 4 })
    expect(megaSpy).not.toHaveBeenCalled()

    pickCard(director, "twin_fang")

    expect(megaSpy).toHaveBeenCalledTimes(1)
    expect(megaSpy).toHaveBeenCalledWith({ weaponId: "twin_fang" })
  })
})

// Feature 030 (research R1, contracts/bridge-events.md): the run build travels with the events.
describe("LevelUpDirector — run build in the payloads", () => {
  // Feature 036: the grants give exactly the XP each level needs (grantXp()); 1,000,000 XP would
  // now be kept and chain an offer straight after the pick.
  it("the offer carries the build before the pick, split by kind, in first-pick order", () => {
    const { director } = makeDirector({ random: FIRST })
    const firstOffer = spyOnBridge("run:levelup-offer")
    director.grantXp()
    expect(firstOffer.mock.calls[0][0].build).toEqual({
      actives: [],
      passives: [],
      // Feature 040: the build carries the run's basic card key (null: built without one).
      basicCardKey: null,
    })

    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "twin_fang" })
    const offer = spyOnBridge("run:levelup-offer")
    director.grantXp()
    expect(offer.mock.calls[0][0].build).toEqual({
      actives: [{ cardKey: "twin_fang", level: 1 }],
      passives: [],
      basicCardKey: null,
    })
  })

  it("fallback picks never appear in the build", () => {
    const everything = [
      ...ALL_ACTIVES.flatMap(FIVE),
      ...ALL_PASSIVES.filter((key) => key !== "focus").flatMap(FIVE),
    ]
    const { director } = makeDirector({
      initialState: { level: 2, xp: 0, upgrades: everything },
      random: FIRST,
    })
    const offer = spyOnBridge("run:levelup-offer")
    // Feature 036: exact grants, so the second offer comes from the second grant, not a chain.
    director.grantXp()
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "fallback_heal" })
    director.grantXp()
    const { build } = offer.mock.calls[offer.mock.calls.length - 1][0]
    expect(build.actives).toHaveLength(6)
    expect(build.passives).toHaveLength(6)
    const keys = [...build.actives, ...build.passives].map((slot) => slot.cardKey)
    expect(keys.some((key) => key.startsWith("fallback"))).toBe(false)
  })

  it("restoreOffer emits the restored build in the order of the saved list", () => {
    const { director } = makeDirector({
      initialState: {
        level: 3,
        xp: 0,
        upgrades: ["might", "fireball", "fireball", "twin_fang"],
        pendingChoiceKeys: ["haste", "shuriken", "fireball"],
      },
    })
    const offer = spyOnBridge("run:levelup-offer")
    director.restoreOffer()
    expect(offer.mock.calls[0][0].build).toEqual({
      actives: [
        { cardKey: "fireball", level: 2 },
        { cardKey: "twin_fang", level: 1 },
      ],
      passives: [{ cardKey: "might", level: 1 }],
      basicCardKey: null,
    })
  })

  it("the chest event carries the build after the chest's upgrades", () => {
    const state = { level: 4, xp: 7, upgrades: ["twin_fang", "twin_fang", "fireball", "might"] }
    const { director } = makeDirector({ initialState: state, random: FIRST })
    const opened = spyOnBridge("run:skill-chest-opened")
    director.openSkillChest()
    const { upgrades, build } = opened.mock.calls[0][0]
    const levelOf = (key: string): number | undefined =>
      [...build.actives, ...build.passives].find((slot) => slot.cardKey === key)?.level
    const before: Record<string, number> = { twin_fang: 2, fireball: 1, might: 1 }
    expect(upgrades.length).toBeGreaterThan(0)
    for (const card of upgrades) {
      if (card.skillKind === "fallback") continue
      // each upgraded skill is one level higher than before the chest
      expect(levelOf(card.cardKey)).toBe(card.level)
      expect(card.level).toBe((before[card.cardKey] ?? 0) + 1)
    }
  })

  it("each emit gets a fresh object that a later level change does not mutate", () => {
    const { director } = makeDirector({ random: FIRST })
    const offer = spyOnBridge("run:levelup-offer")
    pickCard(director, "twin_fang")
    // Feature 036: exact grants, so each offer comes from its own grant, not a chain.
    director.grantXp()
    const firstBuild = offer.mock.calls[offer.mock.calls.length - 1][0].build
    const snapshot = JSON.parse(JSON.stringify(firstBuild))
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "twin_fang" })
    director.grantXp()
    const secondBuild = offer.mock.calls[offer.mock.calls.length - 1][0].build
    expect(secondBuild).not.toBe(firstBuild)
    expect(secondBuild.actives[0]).toEqual({ cardKey: "twin_fang", level: 2 })
    expect(firstBuild).toEqual(snapshot)
  })
})

// Feature 036 (T005; US2; FR-006–FR-008, FR-010, SC-003; research R6; data-model "state
// transitions"): XP above the need and XP collected before the pick count toward the next level,
// and offers chain one at a time while the scene stays paused.
describe("LevelUpDirector — XP carry-over and chained offers (feature 036)", () => {
  /** The card keys of the latest offer. */
  const latestOfferKeys = (offerSpy: ReturnType<typeof spyOnBridge<"run:levelup-offer">>) =>
    offerSpy.mock.calls[offerSpy.mock.calls.length - 1][0].cards.map((card) => card.cardKey)

  /** Picks the first card of the latest offer. */
  const pickFirstOffered = (offerSpy: ReturnType<typeof spyOnBridge<"run:levelup-offer">>) => {
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: latestOfferKeys(offerSpy)[0] })
  }

  // feature 041 T004 (research R4): level 1 needs 6 XP (was 30), so the grants are 5 and 6 (were
  // 25 and 10); the carried 5 XP stays below level 2's need of 14
  it("5 of 6 XP plus 6 gives one offer, and 5 XP toward level 3 after the pick (US2 AS1)", () => {
    const { director } = makeDirector({ random: FIRST })
    const offerSpy = spyOnBridge("run:levelup-offer")
    const xpSpy = spyOnBridge("run:xp-changed")

    director.addXp(5)
    expect(offerSpy).not.toHaveBeenCalled()
    director.addXp(6)

    expect(offerSpy).toHaveBeenCalledTimes(1)
    expect(director.getCurrentXp()).toBe(11)
    // The trigger no longer cuts the XP to the need minus 1.
    expect(xpSpy).toHaveBeenLastCalledWith({ xp: 11, needed: XP_L1, level: 1 })

    pickFirstOffered(offerSpy)

    expect(xpSpy).toHaveBeenLastCalledWith({ xp: 5, needed: runXpRequired(2, 1), level: 2 })
    expect(director.getCurrentXp()).toBe(5)
    expect(director.getCurrentLevel()).toBe(2)
    expect(offerSpy).toHaveBeenCalledTimes(1)
  })

  it("XP added while the offer waits opens no second offer and shows after the pick (FR-007, US2 AS2)", () => {
    const { director, scene } = makeDirector({ random: FIRST })
    const offerSpy = spyOnBridge("run:levelup-offer")
    const xpSpy = spyOnBridge("run:xp-changed")

    director.addXp(XP_L1)
    director.addXp(4)
    director.addXp(6)

    expect(offerSpy).toHaveBeenCalledTimes(1)
    expect(director.getCurrentXp()).toBe(XP_L1 + 10)

    pickFirstOffered(offerSpy)

    expect(offerSpy).toHaveBeenCalledTimes(1)
    expect(xpSpy).toHaveBeenLastCalledWith({ xp: 10, needed: XP_L2, level: 2 })
    expect(scene.scene.resume).toHaveBeenCalledTimes(1)
  })

  it("a grant covering levels 1, 2 and 3 chains the offers one at a time while the scene stays paused (FR-008, US2 AS3)", () => {
    const { director, scene, pauseReasons, onTransition, onBeforeResume, onLevelUpTriggered } =
      makeDirector({ random: FIRST })
    const offerSpy = spyOnBridge("run:levelup-offer")
    const appliedSpy = spyOnBridge("run:levelup-applied")
    const needs = [1, 2, 3].map((level) => runXpRequired(level, 1))
    const surplus = 10

    director.addXp(needs[0] + needs[1] + needs[2] + surplus)

    expect(offerSpy).toHaveBeenCalledTimes(1)
    expect(onLevelUpTriggered).toHaveBeenCalledTimes(1)

    for (let pickIndex = 0; pickIndex < 2; pickIndex++) {
      pickFirstOffered(offerSpy)
      // The next offer follows at once, one at a time, while "levelUp" stays set.
      expect(appliedSpy).toHaveBeenCalledTimes(pickIndex + 1)
      expect(offerSpy).toHaveBeenCalledTimes(pickIndex + 2)
      expect(onLevelUpTriggered).toHaveBeenCalledTimes(pickIndex + 2)
      expect(director.isWaitingForChoice).toBe(true)
      expect(pauseReasons.has("levelUp")).toBe(true)
      expect(pauseReasons.log).not.toContain("clear levelUp")
      expect(scene.scene.resume).not.toHaveBeenCalled()
      expect(onBeforeResume).not.toHaveBeenCalled()
      // The chained offer was sent after the pick that made it due.
      expect(appliedSpy.mock.invocationCallOrder[pickIndex]).toBeLessThan(
        offerSpy.mock.invocationCallOrder[pickIndex + 1]
      )
    }
    // The chained offer shows the build with the picks so far.
    expect(offerSpy.mock.calls[2][0].build.actives.length).toBeGreaterThan(0)

    pickFirstOffered(offerSpy)

    expect(offerSpy).toHaveBeenCalledTimes(3)
    expect(director.getCurrentLevel()).toBe(4)
    expect(director.getCurrentXp()).toBe(surplus)
    expect(director.getCurrentXp()).toBeLessThan(runXpRequired(4, 1))
    expect(pauseReasons.log.filter((entry) => entry === "clear levelUp")).toHaveLength(1)
    expect(pauseReasons.log[pauseReasons.log.length - 1]).toBe("clear levelUp")
    expect(onBeforeResume).toHaveBeenCalledTimes(1)
    expect(scene.scene.pause).toHaveBeenCalledTimes(1)
    expect(scene.scene.resume).toHaveBeenCalledTimes(1)
    // One pause and one resume of the scene for the whole chain.
    expect(onTransition).toHaveBeenCalledTimes(2)
  })

  it("a pick emits run:xp-changed once, with and without a chained offer (feature 036 T005 review)", () => {
    const { director } = makeDirector({ random: FIRST })
    const offerSpy = spyOnBridge("run:levelup-offer")
    const xpSpy = spyOnBridge("run:xp-changed")
    director.addXp(runXpRequired(1, 1) + runXpRequired(2, 1) + 10)
    xpSpy.mockClear()

    // Chained: level 2 is due again, so the pick's one emit comes from the next offer.
    pickFirstOffered(offerSpy)
    expect(xpSpy).toHaveBeenCalledTimes(1)
    expect(xpSpy).toHaveBeenLastCalledWith({ xp: runXpRequired(2, 1) + 10, needed: runXpRequired(2, 1), level: 2 })
    xpSpy.mockClear()

    // Not chained: the pick's one emit shows the carried XP.
    pickFirstOffered(offerSpy)
    expect(xpSpy).toHaveBeenCalledTimes(1)
    expect(xpSpy).toHaveBeenLastCalledWith({ xp: 10, needed: runXpRequired(3, 1), level: 3 })
  })

  it("a chest close with no chest open opens no offer, even when the XP is above the need", () => {
    const { director } = makeDirector({
      initialState: {
        level: 2,
        xp: 50,
        upgrades: [],
        pendingChoiceKeys: ["might", "iron_skin", "fireball"],
      },
    })
    const offerSpy = spyOnBridge("run:levelup-offer")
    director.restoreOffer()

    phaserBridge.emit("cmd:close-skill-chest", {})

    expect(offerSpy).not.toHaveBeenCalled()
    expect(director.isWaitingForChoice).toBe(false)
  })

  it("chest close with a level-up due sets levelUp before clearing skillChest, so the scene never resumes", () => {
    const { director, scene, pauseReasons, onTransition } = makeDirector({
      initialState: { level: 4, xp: 7, upgrades: ["twin_fang", "twin_fang", "fireball", "might"] },
      random: FIRST,
    })
    const offerSpy = spyOnBridge("run:levelup-offer")
    director.openSkillChest()
    director.addXp(runXpRequired(4, 1))
    expect(offerSpy).not.toHaveBeenCalled()
    pauseReasons.log.length = 0

    phaserBridge.emit("cmd:close-skill-chest", {})

    expect(offerSpy).toHaveBeenCalledTimes(1)
    const setLevelUp = pauseReasons.log.indexOf("set levelUp")
    const clearChest = pauseReasons.log.indexOf("clear skillChest")
    expect(setLevelUp).toBeGreaterThanOrEqual(0)
    expect(clearChest).toBeGreaterThan(setLevelUp)
    expect(pauseReasons.has("levelUp")).toBe(true)
    expect(pauseReasons.has("skillChest")).toBe(false)
    // Only the chest's pause went through the scene hook: no resume in between.
    expect(onTransition).toHaveBeenCalledTimes(1)
    expect(scene.scene.pause).toHaveBeenCalledTimes(1)
    expect(scene.scene.resume).not.toHaveBeenCalled()
    expect(director.canOpenSkillChest).toBe(false)
  })

  it("chest close with a level-up due announces the held Megas before the offer", () => {
    const { director } = makeDirector({
      initialState: { level: 4, xp: 0, upgrades: [...FOUR("twin_fang"), "swift_feet"] },
      random: FIRST,
    })
    const megaSpy = spyOnBridge("run:skill-mega")
    const offerSpy = spyOnBridge("run:levelup-offer")
    director.openSkillChest()
    director.addXp(runXpRequired(4, 1))
    expect(megaSpy).not.toHaveBeenCalled()

    phaserBridge.emit("cmd:close-skill-chest", {})

    expect(megaSpy).toHaveBeenCalledWith({ weaponId: "twin_fang" })
    expect(offerSpy).toHaveBeenCalledTimes(1)
    expect(megaSpy.mock.invocationCallOrder[0]).toBeLessThan(offerSpy.mock.invocationCallOrder[0])
  })

  it("a second chest close after the offer opened changes nothing", () => {
    const { director, pauseReasons } = makeDirector({
      initialState: { level: 4, xp: 7, upgrades: ["twin_fang", "twin_fang", "fireball", "might"] },
      random: FIRST,
    })
    const offerSpy = spyOnBridge("run:levelup-offer")
    director.openSkillChest()
    director.addXp(runXpRequired(4, 1))
    phaserBridge.emit("cmd:close-skill-chest", {})

    phaserBridge.emit("cmd:close-skill-chest", {})

    expect(offerSpy).toHaveBeenCalledTimes(1)
    expect(pauseReasons.has("levelUp")).toBe(true)
  })

  it("after destroy() (run end) no offer follows a pick or a chest close", () => {
    const pending = makeDirector({ random: FIRST })
    const offerSpy = spyOnBridge("run:levelup-offer")
    pending.director.addXp(XP_L1 + XP_L2 * 3)
    const offered = latestOfferKeys(offerSpy)[0]
    pending.director.destroy()

    phaserBridge.emit("cmd:select-levelup-card", { cardKey: offered })
    pending.director.addXp(XP_L2)

    expect(offerSpy).toHaveBeenCalledTimes(1)

    const chest = makeDirector({
      initialState: { level: 4, xp: 7, upgrades: ["twin_fang", "twin_fang", "fireball", "might"] },
      random: FIRST,
    })
    offerSpy.mockClear()
    chest.director.openSkillChest()
    chest.director.addXp(runXpRequired(4, 1) * 3)
    chest.director.destroy()

    phaserBridge.emit("cmd:close-skill-chest", {})

    expect(offerSpy).not.toHaveBeenCalled()
  })

  it("SC-003: no XP is lost over grants, waits, chained offers, picks and a chest", () => {
    const { director } = makeDirector({ random: FIRST })
    const offerSpy = spyOnBridge("run:levelup-offer")
    let totalAdded = 0
    const addXp = (amount: number): void => {
      totalAdded += amount
      director.addXp(amount)
    }
    /** XP spent on the levels left so far plus the XP in the bar. */
    const accountedXp = (): number => {
      let spent = 0
      for (let level = 1; level < director.getCurrentLevel(); level++) {
        spent += runXpRequired(level, 1)
      }
      return spent + director.getCurrentXp()
    }
    // feature 041 T004 (research R4): the amounts follow the new needs 6, 14, 22, 30, 38, 46 (they
    // were picked for feature 028's 30, 45, 60, 75, 90); the same five offers and level 6 at the end
    const steps: Array<() => void> = [
      () => addXp(4),
      () => addXp(5), // offer (9 of 6)
      () => addXp(2), // while the offer waits
      () => pickFirstOffered(offerSpy), // 5 toward level 2
      () => addXp(60), // offer
      () => pickFirstOffered(offerSpy), // chained offer
      () => addXp(5), // while the chained offer waits
      () => pickFirstOffered(offerSpy), // chained offer
      () => pickFirstOffered(offerSpy), // 4 toward level 5
      () => director.openSkillChest(),
      () => addXp(40), // while the chest is open: due, no offer yet
      () => phaserBridge.emit("cmd:close-skill-chest", {}), // offer
      () => addXp(3),
      () => pickFirstOffered(offerSpy),
      () => addXp(4),
    ]

    for (const step of steps) {
      step()
      expect(accountedXp()).toBe(totalAdded)
    }
    expect(offerSpy).toHaveBeenCalledTimes(5)
    expect(director.getCurrentLevel()).toBe(6)
    expect(director.isWaitingForChoice).toBe(false)
    expect(director.getCurrentXp()).toBeLessThan(runXpRequired(6, 1))
  })
})

// Feature 036 (T006; FR-009, US2 AS4; research R6): a resume keeps the carried XP. The scene
// calls restoreOffer() only for a saved offer; there is no other restore path.
describe("LevelUpDirector — resume keeps the carried XP (feature 036)", () => {
  // feature 041 T004 (research R4): the saved XP is 20 (was 50), above level 2's need of 14 (was
  // 45), so the carried 6 stays below level 3's need of 22 and no second offer chains
  it("a restored offer with XP above the need comes back, and the pick carries the rest", () => {
    const need = runXpRequired(2, 1)
    const savedXp = 20
    const { director, scene } = makeDirector({
      initialState: {
        level: 2,
        xp: savedXp,
        upgrades: [],
        pendingChoiceKeys: ["might", "swift_feet", "fireball"],
      },
    })
    const offerSpy = spyOnBridge("run:levelup-offer")
    const xpSpy = spyOnBridge("run:xp-changed")

    director.restoreOffer()

    expect(offerSpy).toHaveBeenCalledTimes(1)
    expect(director.isWaitingForChoice).toBe(true)
    expect(director.getCurrentXp()).toBe(savedXp)

    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "might" })

    expect(director.getCurrentLevel()).toBe(3)
    expect(director.getCurrentXp()).toBe(savedXp - need)
    expect(xpSpy).toHaveBeenLastCalledWith({
      xp: savedXp - need,
      needed: runXpRequired(3, 1),
      level: 3,
    })
    expect(offerSpy).toHaveBeenCalledTimes(1)
    expect(scene.scene.resume).toHaveBeenCalledTimes(1)
  })

  it("a dropped saved offer with the XP at the need opens no offer at once; the next addXp opens one", () => {
    const need = runXpRequired(2, 1)
    // "iron_skin" no longer exists, so the saved offer is dropped whole (feature 028 R14).
    const { director, scene } = makeDirector({
      initialState: {
        level: 2,
        xp: 50,
        upgrades: [],
        pendingChoiceKeys: ["might", "iron_skin", "fireball"],
      },
    })
    const offerSpy = spyOnBridge("run:levelup-offer")

    // The scene calls it because the snapshot held an offer.
    director.restoreOffer()

    expect(offerSpy).not.toHaveBeenCalled()
    expect(director.isWaitingForChoice).toBe(false)
    expect(scene.scene.pause).not.toHaveBeenCalled()
    expect(director.getCurrentXp()).toBe(50)

    director.addXp(1)

    expect(offerSpy).toHaveBeenCalledTimes(1)
    expect(director.getCurrentXp()).toBe(51)
    const offered = offerSpy.mock.calls[0][0].cards[0].cardKey
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: offered })
    expect(director.getCurrentLevel()).toBe(3)
    expect(director.getCurrentXp()).toBe(51 - need)
  })
})

// Feature 040 T006 (contracts/basic-attack-rules.md "Level-up director"; research R2, R7;
// data-model §5, §6): the hero's basic-attack card. Level 1 is the plain attack (not stored, no
// slot); each pick or chest upgrade raises it by one; level 5 is its Mega.
describe("LevelUpDirector — basic-attack card (feature 040)", () => {
  /** Five actives maxed and Haste owned: with FIRST the pool starts golden_ward, the card, might. */
  const FIVE_ACTIVES_MAXED = ALL_ACTIVES.slice(0, 5).flatMap(FIVE)
  const MAGE_START = { level: 2, xp: 0, upgrades: [...FIVE_ACTIVES_MAXED, "haste"] }
  const BASIC_KEYS: readonly BasicCardId[] = ["cleave", "multishot", "chain_lightning"]

  const copies = (key: string, count: number): string[] => Array<string>(count).fill(key)

  /** The keys of the offer a fresh director with the run's card shows. */
  const basicOfferWith = (upgrades: string[], random: Rng, basicCardKey: BasicCardId | null) =>
    openOffer(
      makeDirector({ initialState: { level: 2, xp: 0, upgrades }, random, basicCardKey }).director
    )

  it("basicCardLevel is 1 until the card is picked, and 1 for a run without a card", () => {
    expect(makeDirector({ basicCardKey: "cleave" }).director.basicCardLevel).toBe(1)
    expect(makeDirector({ basicCardKey: null }).director.basicCardLevel).toBe(1)
    expect(makeDirector().director.basicCardLevel).toBe(1)
  })

  it("the first offer shows the card at Lv.2, sent as an active with a basic-attack effect", () => {
    const { director } = makeDirector({
      initialState: MAGE_START,
      random: FIRST,
      basicCardKey: "chain_lightning",
    })
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.grantXp()

    const cards = offerSpy.mock.calls[0][0].cards
    expect(cards.map((card) => card.cardKey)).toEqual(["golden_ward", "chain_lightning", "might"])
    expect(cards[1]).toMatchObject({
      cardKey: "chain_lightning",
      title: "Chain Lightning Lv.2",
      rarity: "epic",
      weight: 15,
      level: 2,
      maxLevel: 5,
      isMega: false,
      skillKind: "active",
      effect: { kind: "basic-attack", cardKey: "chain_lightning", level: 2 },
    })
  })

  it("pick → Lv.2 → Lv.3 → Lv.4 → Mega: one level per pick, no registry call, run:skill-mega at 5", () => {
    const { director, registry, player } = makeDirector({
      initialState: MAGE_START,
      random: FIRST,
      basicCardKey: "chain_lightning",
    })
    registry.addSkill.mockClear()
    registry.setSkillLevel.mockClear()
    player.setRunPassives.mockClear()
    const megaSpy = spyOnBridge("run:skill-mega")
    const appliedSpy = spyOnBridge("run:levelup-applied")
    const offerSpy = spyOnBridge("run:levelup-offer")

    // Feature 040 Revision 2 (FR-005a): at level 4 with Haste the card is a Mega candidate, so the
    // fourth offer reads one more draw from FIRST (0) and shows Void Storm first.
    for (const expectedLevel of [2, 3, 4, 5]) {
      pickCard(director, "chain_lightning")
      const offered = offerSpy.mock.calls[offerSpy.mock.calls.length - 1][0].cards
      expect(offered.find((card) => card.cardKey === "chain_lightning")?.level).toBe(expectedLevel)
      expect(director.basicCardLevel).toBe(expectedLevel)
      expect(director.getRunSkillLevels()).toMatchObject({ chain_lightning: expectedLevel })
      expect(megaSpy).toHaveBeenCalledTimes(expectedLevel === 5 ? 1 : 0)
    }

    const megaCard = offerSpy.mock.calls[3][0].cards.find(
      (card) => card.cardKey === "chain_lightning"
    )
    expect(megaCard).toMatchObject({
      title: "Void Storm",
      rarity: "legendary",
      isMega: true,
      skillKind: "active",
      effect: { kind: "basic-attack", cardKey: "chain_lightning", level: 5 },
    })
    expect(megaSpy).toHaveBeenCalledWith({ weaponId: "chain_lightning" })
    expect(appliedSpy).toHaveBeenCalledTimes(4)
    expect(registry.addSkill).not.toHaveBeenCalled()
    expect(registry.setSkillLevel).not.toHaveBeenCalled()
    expect(player.setRunPassives).not.toHaveBeenCalled()
    expect(director.getActiveUpgradesSnapshot().filter((key) => key === "chain_lightning")).toEqual(
      copies("chain_lightning", 4)
    )
  })

  it("an owned card takes an active slot: no 6th active is offered next to it", () => {
    const { director } = makeDirector({
      initialState: MAGE_START,
      random: FIRST,
      basicCardKey: "chain_lightning",
    })
    pickCard(director, "chain_lightning")

    expect(openOffer(director)).toEqual(["chain_lightning", "might", "haste"])
  })

  it("never offers the Mega without Haste, and offers it once Haste is owned", () => {
    const atLevelFour = [...FIVE_ACTIVES_MAXED, ...copies("multishot", 3)]
    for (const random of [FIRST, LAST, () => 0.5, () => 0.2, () => 0.8]) {
      expect(basicOfferWith(atLevelFour, random, "multishot")).not.toContain("multishot")
    }
    // Feature 040 Revision 2 (FR-005a): with Haste the card is a Mega candidate, and FIRST's Mega
    // draw (0) puts Hunter's Volley first.
    expect(basicOfferWith([...atLevelFour, "haste"], FIRST, "multishot")[0]).toBe("multishot")
  })

  it("never offers a basic card in a run without one (null), whatever the draws", () => {
    for (const random of [FIRST, LAST, () => 0.5, () => 0.2, () => 0.8, makeTestRng("levelup")]) {
      const keys = basicOfferWith(MAGE_START.upgrades, random, null)
      for (const key of keys) expect(BASIC_KEYS).not.toContain(key)
    }
    // FIRST would reach the card right after golden_ward: without a card the pool goes on to might.
    expect(basicOfferWith(MAGE_START.upgrades, FIRST, null)).toEqual([
      "golden_ward",
      "might",
      "haste",
    ])
  })

  it("a chest upgrades the owned card, and holds its Mega until the chest screen closes", () => {
    const { director } = makeDirector({
      // Haste is maxed, so the card is the only owned skill a chest can raise.
      initialState: { level: 4, xp: 0, upgrades: [...copies("cleave", 2), ...FIVE("haste")] },
      random: FIRST,
      basicCardKey: "cleave",
    })
    const openedSpy = spyOnBridge("run:skill-chest-opened")
    const appliedSpy = spyOnBridge("run:levelup-applied")
    const megaSpy = spyOnBridge("run:skill-mega")

    director.openSkillChest()
    expect(openedSpy.mock.calls[0][0].upgrades[0]).toMatchObject({
      cardKey: "cleave",
      level: 4,
      skillKind: "active",
      effect: { kind: "basic-attack", cardKey: "cleave", level: 4 },
    })
    expect(appliedSpy).toHaveBeenCalledWith({ cardKey: "cleave" })
    expect(director.basicCardLevel).toBe(4)
    phaserBridge.emit("cmd:close-skill-chest", {})
    expect(megaSpy).not.toHaveBeenCalled()

    director.openSkillChest()
    expect(director.basicCardLevel).toBe(5)
    expect(openedSpy.mock.calls[1][0].upgrades[0]).toMatchObject({
      cardKey: "cleave",
      level: 5,
      isMega: true,
      // Feature 040 Revision 2 (FR-001a, research R19): the Warrior Mega is "Trinity Slash" (was
      // "Whirlwind")
      title: "Trinity Slash",
    })
    expect(megaSpy).not.toHaveBeenCalled()
    phaserBridge.emit("cmd:close-skill-chest", {})
    expect(megaSpy).toHaveBeenCalledTimes(1)
    expect(megaSpy).toHaveBeenCalledWith({ weaponId: "cleave" })
  })

  it("a chest never upgrades the card while it is at level 1", () => {
    for (const random of [FIRST, LAST, () => 0.5]) {
      const { director } = makeDirector({
        initialState: { level: 4, xp: 0, upgrades: ["twin_fang", "haste"] },
        random,
        basicCardKey: "cleave",
      })
      const openedSpy = spyOnBridge("run:skill-chest-opened")

      director.openSkillChest()

      const keys = openedSpy.mock.calls[0][0].upgrades.map((card) => card.cardKey)
      expect(keys).not.toContain("cleave")
      expect(director.basicCardLevel).toBe(1)
      phaserBridge.emit("cmd:close-skill-chest", {})
    }
  })

  it.each([2, 3, 4, 5])("snapshot and replay round-trip the card at level %i", (level) => {
    const upgrades = ["fireball", ...copies("multishot", level - 1), "haste"]
    const saved = makeDirector({
      initialState: { level: 6, xp: 0, upgrades },
      basicCardKey: "multishot",
    }).director
    expect(saved.basicCardLevel).toBe(level)
    const snapshot = saved.getActiveUpgradesSnapshot()
    // Once per pick: the free level 1 is never listed.
    expect(snapshot.filter((key) => key === "multishot")).toHaveLength(level - 1)

    const resumed = makeDirector({
      initialState: { level: 6, xp: 0, upgrades: snapshot },
      basicCardKey: "multishot",
    }).director

    expect(resumed.basicCardLevel).toBe(level)
    expect(resumed.getActiveUpgradesSnapshot()).toEqual(snapshot)
  })

  it("the picks' snapshot resumes at the picked level", () => {
    const { director } = makeDirector({
      initialState: MAGE_START,
      random: FIRST,
      basicCardKey: "chain_lightning",
    })
    pickCard(director, "chain_lightning")
    pickCard(director, "chain_lightning")

    const resumed = makeDirector({
      initialState: { level: 4, xp: 0, upgrades: director.getActiveUpgradesSnapshot() },
      basicCardKey: "chain_lightning",
    }).director

    expect(resumed.basicCardLevel).toBe(3)
  })

  it("replay raises the card from base 1, capped at 5, silently and without the registry", () => {
    const megaSpy = spyOnBridge("run:skill-mega")
    const { director, registry } = makeDirector({
      initialState: { level: 6, xp: 0, upgrades: copies("cleave", 6) },
      basicCardKey: "cleave",
    })

    expect(director.basicCardLevel).toBe(5)
    expect(director.getActiveUpgradesSnapshot()).toEqual(copies("cleave", 4))
    expect(megaSpy).not.toHaveBeenCalled()
    expect(registry.addSkill).not.toHaveBeenCalled()
    expect(registry.setSkillLevel).not.toHaveBeenCalled()
  })

  it("replay skips another hero's card, and every card in a run without one", () => {
    const warrior = makeDirector({
      initialState: {
        level: 3,
        xp: 0,
        upgrades: ["multishot", "multishot", "chain_lightning", "fireball"],
      },
      basicCardKey: "cleave",
    }).director
    expect(warrior.basicCardLevel).toBe(1)
    expect(warrior.getRunSkillLevels()).toEqual({ fireball: 1 })
    expect(warrior.getActiveUpgradesSnapshot()).toEqual(["fireball"])

    const fists = makeDirector({
      initialState: { level: 3, xp: 0, upgrades: ["cleave", "cleave", "might"] },
    }).director
    expect(fists.basicCardLevel).toBe(1)
    expect(fists.getRunSkillLevels()).toEqual({ might: 1 })
  })

  it("the build lists the owned card with the actives in first-pick order and carries the run's card", () => {
    const { director } = makeDirector({
      initialState: {
        level: 4,
        xp: 0,
        upgrades: ["fireball", "chain_lightning", "might", "chain_lightning"],
        pendingChoiceKeys: ["haste", "shuriken", "fireball"],
      },
      basicCardKey: "chain_lightning",
    })
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.restoreOffer()

    expect(offerSpy.mock.calls[0][0].build).toEqual({
      actives: [
        { cardKey: "fireball", level: 1 },
        { cardKey: "chain_lightning", level: 3 },
      ],
      passives: [{ cardKey: "might", level: 1 }],
      basicCardKey: "chain_lightning",
    })
  })

  it("the build carries the run's card before it is picked, with no slot for it", () => {
    const { director } = makeDirector({ random: FIRST, basicCardKey: "multishot" })
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.grantXp()

    expect(offerSpy.mock.calls[0][0].build).toEqual({
      actives: [],
      passives: [],
      basicCardKey: "multishot",
    })
  })

  it("a saved offer with another hero's card is dropped whole; with the run's card it comes back", () => {
    const stale = makeDirector({
      initialState: { level: 2, xp: 0, upgrades: [], pendingChoiceKeys: ["might", "multishot", "fireball"] },
      basicCardKey: "cleave",
    }).director
    const staleSpy = spyOnBridge("run:levelup-offer")
    stale.restoreOffer()
    expect(staleSpy).not.toHaveBeenCalled()
    expect(stale.getPendingChoiceKeys()).toBeNull()
    expect(stale.isWaitingForChoice).toBe(false)

    const own = makeDirector({
      initialState: { level: 2, xp: 0, upgrades: [], pendingChoiceKeys: ["might", "cleave", "fireball"] },
      basicCardKey: "cleave",
    }).director
    const ownSpy = spyOnBridge("run:levelup-offer")
    own.restoreOffer()
    expect(ownSpy.mock.calls[0][0].cards[1]).toMatchObject({
      cardKey: "cleave",
      level: 2,
      effect: { kind: "basic-attack", cardKey: "cleave", level: 2 },
    })

    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "cleave" })
    expect(own.basicCardLevel).toBe(2)
  })
})

// Feature 040 Revision 2 T028 (FR-005a; research R22): the director's offers use the Mega-first
// rule on the director's own seeded stream (no other random source).
describe("LevelUpDirector — a ready Mega first, MEGA_OFFER_CHANCE of the time (feature 040 Revision 2)", () => {
  /** A scripted random that counts its draws (0 once the script runs out). */
  const scriptedRandom = (values: number[]): { random: Rng; draws: () => number } => {
    let index = 0
    return {
      random: () => {
        const value = values[index] ?? 0
        index++
        return value
      },
      draws: () => index,
    }
  }

  const FIREBALL_MEGA_READY = [...FOUR("fireball"), "might"]

  it("a draw below the chance shows Meteor Strike first; the other cards are not Megas", () => {
    const { random, draws } = scriptedRandom([MEGA_OFFER_CHANCE - 0.01, 0, 0, 0])
    const { director } = makeDirector({
      initialState: { level: 2, xp: 0, upgrades: FIREBALL_MEGA_READY },
      random,
    })
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.grantXp()

    const cards = offerSpy.mock.calls[0][0].cards
    expect(cards.map((card) => card.cardKey)).toEqual(["fireball", "twin_fang", "shuriken"])
    expect(cards[0]).toMatchObject({ isMega: true, title: "Meteor Strike", level: 5 })
    expect(cards.slice(1).some((card) => card.isMega)).toBe(false)
    // The Mega draw comes from the director's stream: one more than the three cards.
    expect(draws()).toBe(4)
  })

  it("a draw at or above the chance shows no Mega in any slot", () => {
    const { random, draws } = scriptedRandom([MEGA_OFFER_CHANCE, 0, 0, 0])
    const offer = offerWith(FIREBALL_MEGA_READY, random)
    expect(offer).toEqual(["twin_fang", "shuriken", "toxic_pool"])
    expect(draws()).toBe(4)
  })

  it("the basic-attack Mega (Lv.4 with Haste) counts: Trinity Slash first below the chance", () => {
    // Cleave at level 4: three picks over its free level 1.
    const upgrades = ["cleave", "cleave", "cleave", "haste"]
    const below = makeDirector({
      initialState: { level: 2, xp: 0, upgrades },
      // Without the rule these draws would show Twin Fang, Fireball, Shuriken.
      random: scriptedRandom([0, 0, 0, 0]).random,
      basicCardKey: "cleave",
    })
    const offerSpy = spyOnBridge("run:levelup-offer")
    below.director.grantXp()
    const cards = offerSpy.mock.calls[0][0].cards
    expect(cards.map((card) => card.cardKey)).toEqual(["cleave", "twin_fang", "fireball"])
    expect(cards[0]).toMatchObject({
      isMega: true,
      title: "Trinity Slash",
      effect: { kind: "basic-attack", cardKey: "cleave", level: 5 },
    })

    // Without the rule the second draw would land on Cleave (60..75 of the 135 left after Focus).
    const above = makeDirector({
      initialState: { level: 2, xp: 0, upgrades },
      random: scriptedRandom([0.999999, 0.5, 0]).random,
      basicCardKey: "cleave",
    })
    expect(openOffer(above.director)).not.toContain("cleave")
  })

  it("a card at Lv.4 without its pair is no candidate: no extra draw, today's offer", () => {
    const { random, draws } = scriptedRandom([0, 0, 0])
    expect(offerWith(FOUR("fireball"), random)).toEqual(["twin_fang", "shuriken", "toxic_pool"])
    expect(draws()).toBe(3)
  })
})
