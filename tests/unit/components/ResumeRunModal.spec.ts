import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { ResumeRunModal } from "@/components/meta/ResumeRunModal"
import {
  recordHighestWave,
  resetProgress,
  setActiveRun,
  useGameState,
} from "@/composables/useGameState"
import { phaserBridge } from "@/game/PhaserBridge"
import { toStageId } from "@/types/ids"
import type { MidRunSnapshot } from "@/types/save"

const makeSnapshot = (): MidRunSnapshot => ({
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 12000,
  heroPosition: { x: 5, y: 7 },
  currentHp: 80,
  currentXp: 3,
  currentLevel: 2,
  collectedGold: 100,
  activeUpgrades: [],
  currentWave: 3,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
})

let mountedWrapper: VueWrapper | null = null

beforeEach(async () => {
  await resetProgress()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

describe("ResumeRunModal surrender", () => {
  it("collects the gold and wave XP, clears the run and keeps the highest wave", async () => {
    const game = useGameState()
    const heroId = game.state.selectedHeroId
    recordHighestWave(7)
    setActiveRun(makeSnapshot())
    const goldBefore = game.state.gold
    const xpBefore = game.state.heroProgression[heroId]?.xp ?? 0
    const startRunListener = vi.fn()
    const unsubscribe = phaserBridge.on("cmd:start-run", startRunListener)
    mountedWrapper = mount(ResumeRunModal)

    await mountedWrapper.get('[data-testid="resume-run-surrender"]').trigger("click")
    unsubscribe()

    expect(game.state.gold).toBe(goldBefore + 100)
    expect(game.state.heroProgression[heroId]?.xp ?? 0).toBe(xpBefore + 150)
    expect(game.state.activeRun).toBeNull()
    expect(game.state.highestWave).toBe(7)
    expect(startRunListener).not.toHaveBeenCalled()
  })
})
