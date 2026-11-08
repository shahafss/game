import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type * as ActiveSkillSystemModule from "@/game/systems/ActiveSkillSystem"
import type { LevelUpDirector as LevelUpDirectorType } from "@/game/systems/LevelUpDirector"
import type { ActiveSkillSystem as ActiveSkillSystemType } from "@/game/systems/ActiveSkillSystem"
import { FALLBACK_GOLD_BASE } from "@/data/fallbackCards.config"
import { goldForKill } from "@/data/loot.rules"
import { stageXpScale } from "@/data/runLevel.rules"
import type { Difficulty } from "@/types/stages"
import { makeTestRng } from "../../helpers/runRandomFixture"

// Feature 028 T015 (FR-018, FR-005a; research R8, R10) and the T013 review follow-ups: how
// RunScene builds the active skill system and the LevelUpDirector. RunScene needs a booted game,
// so `createSkillProgression` and `grantFallbackGold` are called on a bare probe object, with the
// two classes replaced by recorders of their constructor arguments.

vi.mock("@/game/systems/LevelUpDirector", () => ({
  LevelUpDirector: vi.fn(function () {
    return { cooldownFactor: 1 }
  }),
}))
vi.mock("@/game/systems/ActiveSkillSystem", async (importOriginal) => {
  const original = await importOriginal<typeof ActiveSkillSystemModule>()
  return { ...original, ActiveSkillSystem: vi.fn(function () { return {} }) }
})

interface SkillWiringProbe {
  stageNumber: number
  currentDifficulty: Difficulty
  currentResumeSnapshot: unknown
  goldBonus: number
  runGold: number
  stageDir: { stageTimeMs: number }
  player: { hp: number; maxHp: number }
  levelUpDir: { cooldownFactor: number }
  activeSkills: unknown
  projectiles: { setExpiredListener: ReturnType<typeof vi.fn> }
  pauseReasons: unknown
  createPauseReasons: () => unknown
  saveHeartbeatSnapshot: () => void
  emitHpNow: () => void
  grantFallbackGold: () => void
}

interface RunSceneMethods {
  createSkillProgression: (this: SkillWiringProbe, streams: unknown) => void
  grantFallbackGold: (this: SkillWiringProbe) => void
  emitHpNow: (this: SkillWiringProbe) => void
}

// The setup file has loaded part of the module graph already, so the mocks only reach RunScene
// when it is imported again after a module reset (same approach as hitListenerWiring.spec.ts).
let prototype: RunSceneMethods
let LevelUpDirector: typeof LevelUpDirectorType
let ActiveSkillSystem: typeof ActiveSkillSystemType

beforeAll(async () => {
  vi.resetModules()
  prototype = (await import("@/game/scenes/RunScene")).RunScene.prototype as unknown as RunSceneMethods
  LevelUpDirector = (await import("@/game/systems/LevelUpDirector")).LevelUpDirector
  ActiveSkillSystem = (await import("@/game/systems/ActiveSkillSystem")).ActiveSkillSystem
})

const makeProbe = (overrides: Partial<SkillWiringProbe> = {}): SkillWiringProbe => {
  const probe: SkillWiringProbe = {
    stageNumber: 1,
    currentDifficulty: "normal",
    currentResumeSnapshot: null,
    goldBonus: 0,
    runGold: 0,
    stageDir: { stageTimeMs: 0 },
    player: { hp: 120, maxHp: 500 },
    levelUpDir: { cooldownFactor: 1 },
    activeSkills: null,
    projectiles: { setExpiredListener: vi.fn() },
    pauseReasons: null,
    createPauseReasons: () => ({ marker: "pause-reasons" }),
    saveHeartbeatSnapshot: vi.fn(),
    emitHpNow: () => prototype.emitHpNow.call(probe),
    grantFallbackGold: () => prototype.grantFallbackGold.call(probe),
    ...overrides,
  }
  return probe
}

const build = (probe: SkillWiringProbe): void =>
  prototype.createSkillProgression.call(probe, {
    combat: makeTestRng("combat"),
    levelup: makeTestRng("levelup"),
  })

// The constructor arguments of the LevelUpDirector, by position.
const directorArgs = () => {
  const call = vi.mocked(LevelUpDirector).mock.calls.at(-1)
  if (!call) throw new Error("the LevelUpDirector was not built")
  const [, , , , xpScale, onGoldGranted, onHealed, onBeforeResume, initialState] = call
  return { xpScale, onGoldGranted, onHealed, onBeforeResume, initialState }
}

beforeEach(() => {
  vi.mocked(LevelUpDirector).mockClear()
  vi.mocked(ActiveSkillSystem).mockClear()
})

describe("RunScene.createSkillProgression: the XP scale (FR-018)", () => {
  it("builds the director with scale 1 on stage 1 normal", () => {
    build(makeProbe())

    expect(directorArgs().xpScale).toBe(1)
  })

  it.each<[number, Difficulty]>([
    [30, "normal"],
    [30, "hard"],
  ])("builds the director with stageXpScale(%i, %s) of the run", (stageNumber, difficulty) => {
    build(makeProbe({ stageNumber, currentDifficulty: difficulty }))

    const scale = directorArgs().xpScale
    expect(scale).toBe(stageXpScale(stageNumber, difficulty))
    expect(scale).toBeGreaterThan(1)
  })
})

describe("RunScene.createSkillProgression: the cooldown factor (T013 review)", () => {
  it("reads the factor the active skill system gets from levelUpDir.cooldownFactor", () => {
    const probe = makeProbe()
    build(probe)
    const context = vi.mocked(ActiveSkillSystem).mock.calls.at(-1)?.[0]
    if (!context) throw new Error("the ActiveSkillSystem was not built")

    expect(context.getCooldownFactor()).toBe(1)
    probe.levelUpDir.cooldownFactor = 0.82
    expect(context.getCooldownFactor()).toBe(0.82)
  })

  it("passes the saved progression of a resumed run to the director", () => {
    const resume = {
      currentLevel: 4,
      currentXp: 7,
      activeUpgrades: ["fireball", "might"],
      pendingLevelUpChoices: ["haste"],
    }
    build(makeProbe({ currentResumeSnapshot: resume }))

    expect(directorArgs().initialState).toEqual({
      level: 4,
      xp: 7,
      upgrades: ["fireball", "might"],
      pendingChoiceKeys: ["haste"],
    })
  })
})

describe("RunScene fallback gold (FR-005a)", () => {
  it("adds exactly FALLBACK_GOLD_BASE on stage 1 at 00:00 with no gold bonus", () => {
    const probe = makeProbe()
    build(probe)

    directorArgs().onGoldGranted()

    expect(probe.runGold).toBe(40)
    expect(FALLBACK_GOLD_BASE).toBe(40)
  })

  it("applies the time scale and the gold bonus once, as a kill does", () => {
    const probe = makeProbe({
      stageNumber: 12,
      goldBonus: 0.25,
      stageDir: { stageTimeMs: 600_000 },
      runGold: 100,
    })
    build(probe)
    const expected = goldForKill(FALLBACK_GOLD_BASE, 12, 600_000, 0.25)
    expect(expected).toBeGreaterThan(FALLBACK_GOLD_BASE)

    directorArgs().onGoldGranted()

    expect(probe.runGold).toBe(100 + expected)
  })

  it("is added again for a second pick", () => {
    const probe = makeProbe()
    build(probe)

    directorArgs().onGoldGranted()
    directorArgs().onGoldGranted()

    expect(probe.runGold).toBe(80)
  })
})

describe("RunScene heal pick (T013 review)", () => {
  it("tells the HUD the new HP at once when the director reports a heal", async () => {
    // The scene's bridge is the one of the re-imported modules (see beforeAll).
    const { phaserBridge } = await import("@/game/PhaserBridge")
    const hpSpy = vi.fn()
    const unsubscribeHp = phaserBridge.on("run:hp-changed", hpSpy)
    const probe = makeProbe()
    build(probe)

    directorArgs().onHealed()

    expect(hpSpy).toHaveBeenCalledTimes(1)
    expect(hpSpy).toHaveBeenCalledWith({ hp: 120, max: 500 })
    unsubscribeHp()
  })
})

describe("RunScene.createSkillProgression: the expired listener (T016)", () => {
  it("forwards a projectile that ran out to the active skill system", () => {
    const probe = makeProbe()
    build(probe)
    const onProjectileExpired = vi.fn()
    probe.activeSkills = { onProjectileExpired }

    expect(probe.projectiles.setExpiredListener).toHaveBeenCalledTimes(1)
    const [listener] = probe.projectiles.setExpiredListener.mock.calls[0] as [
      (projectile: unknown) => void,
    ]
    const projectile = { id: "expired" }
    listener(projectile)

    expect(onProjectileExpired).toHaveBeenCalledWith(projectile)
  })
})
