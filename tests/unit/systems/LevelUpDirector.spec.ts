import { describe, it, expect, vi } from "vitest"
import { LevelUpDirector } from "@/game/systems/LevelUpDirector"
import { phaserBridge } from "@/game/PhaserBridge"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import { createSceneStub } from "tests/helpers/phaserStub"
import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { WeaponRegistry } from "@/game/systems/CombatSystem"
import { makeTestRng } from "../../helpers/runRandomFixture"

// ─── XP curve constants (mirror LevelUpDirector internals) ───────────────────
// Level 1 threshold = 10 XP.  Level 2 threshold = round(10 × 1.2^1) = 12 XP.
const XP_L1 = 10
const XP_L2 = 12

// ─── Stub factories ───────────────────────────────────────────────────────────

/** Full player stub with all properties LevelUpDirector reads. */
const createLevelUpPlayerStub = (): Player & {
  addRunBonus: ReturnType<typeof vi.fn>
  addRunMultiplier: ReturnType<typeof vi.fn>
} => ({
  // Combat stats read from onCardSelected for run:stats-changed
  atk: 100,
  maxHp: 500,
  def: 10,
  moveSpeed: 220,
  attackSpeed: 1,
  critChance: 0.05,
  critDmg: 1.5,
  pickupRadius: 80,
  // Bonus application — the ones we assert on
  addRunBonus: vi.fn(),
  addRunMultiplier: vi.fn(),
  // Minimal remaining Player shape (unused by LevelUpDirector)
  hp: 500,
  level: 1,
  xp: 0,
  heroId: "warrior",
  container: { x: 0, y: 0, scaleX: 1 },
  sprite: { x: 0, y: 0 },
  getWorldPosition: vi.fn(() => ({ x: 0, y: 0 })),
  playAttack: vi.fn(),
  takeDamage: vi.fn(),
} as unknown as Player & {
  addRunBonus: ReturnType<typeof vi.fn>
  addRunMultiplier: ReturnType<typeof vi.fn>
})

/** Minimal WeaponRegistry stub. */
const createWeaponRegistryStub = (): WeaponRegistry => ({
  registerWeapon: vi.fn(),
  upgradeWeapon: vi.fn(),
  getActiveWeapons: vi.fn(() => new Map<string, number>()),
})

interface MakeDirectorOpts {
  initialState?: ConstructorParameters<typeof LevelUpDirector>[5]
  onBeforeResume?: (() => void) & ReturnType<typeof vi.fn>
  onLevelUpTriggered?: (() => void) & ReturnType<typeof vi.fn>
}

const makeDirector = (opts: MakeDirectorOpts = {}) => {
  const scene = createSceneStub()
  const player = createLevelUpPlayerStub()
  const weaponRegistry = createWeaponRegistryStub()
  const onBeforeResume = (opts.onBeforeResume ?? vi.fn()) as () => void
  const onLevelUpTriggered = (opts.onLevelUpTriggered ?? vi.fn()) as () => void

  const director = new LevelUpDirector(
    scene as unknown as Phaser.Scene,
    player,
    weaponRegistry,
    makeTestRng("levelup"),
    onBeforeResume,
    opts.initialState,
    onLevelUpTriggered
  )

  return { director, scene, player, weaponRegistry, onBeforeResume }
}

/** Trigger a level-up and immediately resolve it by selecting a card via the bridge. */
const triggerAndResolve = (director: LevelUpDirector, cardKey: string) => {
  director.addXp(XP_L1)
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
    expect(cards.length).toBe(3) // OFFER_COUNT
    expect(cards[0].cardKey).toBeTruthy()
    expect(cards[0].level).toBeGreaterThanOrEqual(1)
  })

  it("does NOT emit an offer when XP falls below threshold", () => {
    const { director } = makeDirector()
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.addXp(XP_L1 - 1)

    expect(offerSpy).not.toHaveBeenCalled()
  })

  it("getCurrentXp() and getCurrentLevel() report correct values after XP add", () => {
    const { director } = makeDirector()

    director.addXp(5)
    expect(director.getCurrentXp()).toBe(5)
    expect(director.getCurrentLevel()).toBe(1)
  })

  it("addXp is ignored while waiting for a card choice", () => {
    const { director } = makeDirector()
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.addXp(XP_L1) // triggers first level-up — modal now open
    offerSpy.mockClear()

    director.addXp(XP_L1 * 10) // should be silently discarded while waiting
    expect(offerSpy).not.toHaveBeenCalled()
  })
})

describe("LevelUpDirector — card selection and scene resume", () => {
  it("resumes the scene after a card is selected via cmd:select-levelup-card", () => {
    const { director, scene } = makeDirector()

    director.addXp(XP_L1)
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "sharper_strikes" })

    expect(scene.scene.resume).toHaveBeenCalledTimes(1)
  })

  it("calls onBeforeResume BEFORE scene.resume()", () => {
    const callOrder: string[] = []
    const onBeforeResume = vi.fn(() => callOrder.push("before")) as unknown as (() => void) & ReturnType<typeof vi.fn>
    const { director, scene } = makeDirector({ onBeforeResume })
    scene.scene.resume.mockImplementation(() => callOrder.push("resume"))

    director.addXp(XP_L1)
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "sharper_strikes" })

    expect(callOrder).toEqual(["before", "resume"])
  })

  it("emits run:levelup-applied with the chosen cardKey", () => {
    const { director } = makeDirector()
    const appliedSpy = spyOnBridge("run:levelup-applied")

    director.addXp(XP_L1)
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "sharper_strikes" })

    expect(appliedSpy).toHaveBeenCalledWith(expect.objectContaining({ cardKey: "sharper_strikes" }))
  })

  it("increments level and resets XP after card selection", () => {
    const { director } = makeDirector()

    director.addXp(XP_L1)
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "sharper_strikes" })

    expect(director.getCurrentLevel()).toBe(2)
    expect(director.getCurrentXp()).toBe(0)
  })

  it("allows another level-up after the first is resolved", () => {
    const { director } = makeDirector()
    const offerSpy = spyOnBridge("run:levelup-offer")

    triggerAndResolve(director, "sharper_strikes") // resolve level 1 → 2
    offerSpy.mockClear()

    director.addXp(XP_L2) // level 2 threshold
    expect(offerSpy).toHaveBeenCalledTimes(1)
  })
})

describe("LevelUpDirector — stat skill application", () => {
  it("applying swift_feet calls player.addRunBonus with the correct moveSpeed bonus", () => {
    const { director, player } = makeDirector()

    director.addXp(XP_L1)
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "swift_feet" })

    expect(player.addRunBonus).toHaveBeenCalledWith(
      // Values per FR-016 rebalance (specs/001-rebaseline-bugfixes)
      expect.objectContaining({ moveSpeed: 45 })
    )
  })

  it("applying sharper_strikes calls player.addRunBonus with atk bonus", () => {
    const { director, player } = makeDirector()

    director.addXp(XP_L1)
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "sharper_strikes" })

    expect(player.addRunBonus).toHaveBeenCalledWith(
      // Values per FR-016 rebalance (specs/001-rebaseline-bugfixes)
      expect.objectContaining({ atk: 3 })
    )
  })

  it("applying rapid_fire calls player.addRunMultiplier (stat-multiplier effect)", () => {
    const { director, player } = makeDirector()

    director.addXp(XP_L1)
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "rapid_fire" })

    expect(player.addRunMultiplier).toHaveBeenCalledWith(
      // Values per FR-016 rebalance (specs/001-rebaseline-bugfixes)
      expect.objectContaining({ attackSpeed: 0.25 })
    )
  })

  it("applying a weapon card calls weaponRegistry.registerWeapon on first pick", () => {
    const { director, weaponRegistry } = makeDirector()

    director.addXp(XP_L1)
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "twin_fang" })

    expect(weaponRegistry.registerWeapon).toHaveBeenCalledWith("twin_fang")
  })
})

describe("LevelUpDirector — resumed run applies rebalanced cards (FR-018)", () => {
  it("re-applies current catalog values for saved cards without offering a level-up", () => {
    const offerSpy = spyOnBridge("run:levelup-offer")

    const { player } = makeDirector({
      initialState: {
        level: 3,
        xp: 0,
        upgrades: ["sharper_strikes", "sharper_strikes", "rapid_fire"],
      },
    })

    expect(player.addRunBonus).toHaveBeenCalledTimes(2)
    expect(player.addRunBonus).toHaveBeenNthCalledWith(1, { atk: 3 })
    expect(player.addRunBonus).toHaveBeenNthCalledWith(2, { atk: 3 })
    expect(player.addRunMultiplier).toHaveBeenCalledTimes(1)
    expect(player.addRunMultiplier).toHaveBeenCalledWith({ attackSpeed: 0.25 })
    expect(offerSpy).not.toHaveBeenCalled()
  })
})

describe("LevelUpDirector — getActiveUpgradesSnapshot", () => {
  it("returns empty array before any picks", () => {
    const { director } = makeDirector()
    expect(director.getActiveUpgradesSnapshot()).toEqual([])
  })

  it("returns picked cardKeys in insertion order", () => {
    const { director } = makeDirector()

    triggerAndResolve(director, "sharper_strikes") // level 1 → 2

    const snapshot = director.getActiveUpgradesSnapshot()
    expect(snapshot).toContain("sharper_strikes")
    expect(snapshot.length).toBe(1)
  })

  it("repeats a key for each additional pick of the same card", () => {
    const { director } = makeDirector()

    triggerAndResolve(director, "sharper_strikes") // pick 1
    director.addXp(XP_L2) // trigger level 2 level-up
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "sharper_strikes" }) // pick 2

    const snapshot = director.getActiveUpgradesSnapshot()
    const strikes = snapshot.filter((k) => k === "sharper_strikes")
    expect(strikes).toHaveLength(2)
  })
})

describe("LevelUpDirector — restoreOffer", () => {
  it("restoreOffer with valid pendingChoiceKeys re-emits run:levelup-offer", () => {
    const { director } = makeDirector({
      initialState: {
        level: 2,
        xp: 0,
        upgrades: [],
        pendingChoiceKeys: ["sharper_strikes", "swift_feet", "iron_skin"],
      },
    })
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.restoreOffer()

    expect(offerSpy).toHaveBeenCalledTimes(1)
    const { cards } = offerSpy.mock.calls[0][0]
    expect(cards.map((c: { cardKey: string }) => c.cardKey)).toEqual([
      "sharper_strikes",
      "swift_feet",
      "iron_skin",
    ])
  })

  it("restoreOffer with stale/unknown keys discards state silently — no emit", () => {
    const { director } = makeDirector({
      initialState: {
        level: 2,
        xp: 0,
        upgrades: [],
        pendingChoiceKeys: ["nonexistent_skill_zxq"],
      },
    })
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.restoreOffer()

    expect(offerSpy).not.toHaveBeenCalled()
    // Pending state should be cleared so the run can continue
    expect(director.getPendingChoiceKeys()).toBeNull()
  })

  it("restoreOffer is a no-op when there are no pending choices", () => {
    const { director } = makeDirector()
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.restoreOffer() // nothing pending

    expect(offerSpy).not.toHaveBeenCalled()
  })
})

describe("LevelUpDirector — initial state hydration", () => {
  it("restores level and XP from initialState", () => {
    const { director } = makeDirector({
      initialState: { level: 5, xp: 8, upgrades: [] },
    })

    expect(director.getCurrentLevel()).toBe(5)
    expect(director.getCurrentXp()).toBe(8)
  })

  it("silently re-applies upgrades so addRunBonus is called without emitting offers", () => {
    const { player } = makeDirector({
      initialState: {
        level: 3,
        xp: 0,
        upgrades: ["sharper_strikes", "sharper_strikes"],
      },
    })
    const offerSpy = spyOnBridge("run:levelup-offer")

    // Two sharper_strikes picks → two addRunBonus calls
    expect(player.addRunBonus).toHaveBeenCalledTimes(2)
    // No modal should have been shown during construction
    expect(offerSpy).not.toHaveBeenCalled()
  })

  it("restored upgrades appear in getActiveUpgradesSnapshot()", () => {
    const { director } = makeDirector({
      initialState: {
        level: 4,
        xp: 0,
        upgrades: ["sharper_strikes", "swift_feet", "sharper_strikes"],
      },
    })

    const snapshot = director.getActiveUpgradesSnapshot()
    expect(snapshot.filter((k) => k === "sharper_strikes")).toHaveLength(2)
    expect(snapshot).toContain("swift_feet")
  })

  it("restores weapon registration on hydration", () => {
    const { weaponRegistry } = makeDirector({
      initialState: {
        level: 2,
        xp: 0,
        upgrades: ["twin_fang"],
      },
    })

    expect(weaponRegistry.registerWeapon).toHaveBeenCalledWith("twin_fang")
  })
})

describe("LevelUpDirector — destroy", () => {
  it("destroy() unsubscribes from cmd:select-levelup-card so no further handling occurs", () => {
    const { director, scene } = makeDirector()

    director.addXp(XP_L1) // open modal
    director.destroy() // unsubscribe

    scene.scene.resume.mockClear()
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: "sharper_strikes" })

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

  it("grantXp() is ignored while an offer is pending", () => {
    const { director } = makeDirector()
    const offerSpy = spyOnBridge("run:levelup-offer")

    director.grantXp()
    const xpWhilePending = director.getCurrentXp()
    offerSpy.mockClear()

    director.grantXp()

    expect(offerSpy).not.toHaveBeenCalled()
    expect(director.getCurrentXp()).toBe(xpWhilePending)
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
