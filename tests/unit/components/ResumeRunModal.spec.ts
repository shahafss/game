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
import { createItem } from "@/data/itemFactory"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { SKILL_CATALOG } from "@/data/skills.catalog"
import { normalizeSave } from "@/types/save"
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

describe("ResumeRunModal items and skills", () => {
  const EMPTY_TEXT = "No items yet — keep exploring!"
  const buildItem = (catalogIndex: number) =>
    createItem({ baseId: Object.keys(ITEM_CATALOG)[catalogIndex], rarity: "common" })

  it("lists the items of the saved ledger", () => {
    const first = buildItem(0)
    const second = buildItem(1)
    setActiveRun({
      ...makeSnapshot(),
      collectedLoot: { items: [first, second], gold: 0, diamonds: 0 },
    })
    mountedWrapper = mount(ResumeRunModal)

    const rows = mountedWrapper.findAll('[data-testid="run-item"]')
    expect(rows.map((row) => row.attributes("data-item-id"))).toEqual([first.id, second.id])
  })

  it("shows the empty text for a pre-005 snapshot without a ledger", () => {
    const normalized = normalizeSave({ activeRun: makeSnapshot() })
    if (normalized.activeRun === null) throw new Error("activeRun was dropped")
    setActiveRun(normalized.activeRun)
    mountedWrapper = mount(ResumeRunModal)

    expect(mountedWrapper.findAll('[data-testid="run-item"]')).toHaveLength(0)
    expect(mountedWrapper.text()).toContain(EMPTY_TEXT)
  })

  it("still renders the skill chips from the saved upgrades", () => {
    setActiveRun({ ...makeSnapshot(), activeUpgrades: [SKILL_CATALOG[0].cardKey] })
    mountedWrapper = mount(ResumeRunModal)

    expect(mountedWrapper.text()).toContain("Skills Acquired")
    expect(mountedWrapper.text()).toContain(SKILL_CATALOG[0].title)
  })
})
