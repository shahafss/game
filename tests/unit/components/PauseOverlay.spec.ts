import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { nextTick } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { PauseOverlay } from "@/components/game/PauseOverlay"
import { resetProgress, setActiveRun } from "@/composables/useGameState"
import { phaserBridge } from "@/game/PhaserBridge"
import { createItem } from "@/data/itemFactory"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { SKILL_CATALOG } from "@/data/skills.catalog"
import { toStageId } from "@/types/ids"
import type { Item } from "@/types/item"
import type { MidRunSnapshot } from "@/types/save"

const EMPTY_TEXT = "No items yet — keep exploring!"

const buildItem = (catalogIndex: number): Item =>
  createItem({ baseId: Object.keys(ITEM_CATALOG)[catalogIndex], rarity: "common" })

const makeSnapshot = (items: ReadonlyArray<Item>): MidRunSnapshot => ({
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 1000,
  heroPosition: { x: 0, y: 0 },
  currentHp: 50,
  currentXp: 0,
  currentLevel: 1,
  collectedGold: 0,
  activeUpgrades: [],
  currentWave: 1,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
  collectedLoot: { items, gold: 0, diamonds: 0 },
})

let mountedWrapper: VueWrapper | null = null

const mountPaused = async (): Promise<VueWrapper> => {
  mountedWrapper = mount(PauseOverlay)
  phaserBridge.emit("run:paused", {})
  await nextTick()
  return mountedWrapper
}

beforeEach(async () => {
  await resetProgress()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

describe("PauseOverlay items collected", () => {
  it("lists the items of the active run's ledger", async () => {
    const first = buildItem(0)
    const second = buildItem(1)
    setActiveRun(makeSnapshot([first, second]))
    const wrapper = await mountPaused()

    expect(wrapper.text()).toContain("Items Collected")
    const rows = wrapper.findAll('[data-testid="run-item"]')
    expect(rows.map((row) => row.attributes("data-item-id"))).toEqual([first.id, second.id])
  })

  it("shows the empty text without an active run", async () => {
    const wrapper = await mountPaused()

    expect(wrapper.findAll('[data-testid="run-item"]')).toHaveLength(0)
    expect(wrapper.text()).toContain(EMPTY_TEXT)
  })

  it("shows the empty text for an empty ledger", async () => {
    setActiveRun(makeSnapshot([]))
    const wrapper = await mountPaused()

    expect(wrapper.findAll('[data-testid="run-item"]')).toHaveLength(0)
    expect(wrapper.text()).toContain(EMPTY_TEXT)
  })

  it("updates the visible list when a later grant rewrites the active run", async () => {
    const items = [buildItem(0), buildItem(1), buildItem(2)]
    setActiveRun(makeSnapshot(items.slice(0, 2)))
    const wrapper = await mountPaused()
    expect(wrapper.findAll('[data-testid="run-item"]')).toHaveLength(2)

    setActiveRun(makeSnapshot(items))
    await nextTick()

    expect(
      wrapper.findAll('[data-testid="run-item"]').map((row) => row.attributes("data-item-id"))
    ).toEqual(items.map((item) => item.id))
  })
})

describe("PauseOverlay skills acquired", () => {
  const skillKeys = SKILL_CATALOG.map((card) => card.cardKey)

  it("shows skills picked during the run", async () => {
    mountedWrapper = mount(PauseOverlay)
    phaserBridge.emit("run:levelup-applied", { cardKey: skillKeys[0] })
    phaserBridge.emit("run:paused", {})
    await nextTick()

    expect(mountedWrapper.text()).toContain(SKILL_CATALOG[0].title)
  })

  it("shows skills restored on resume", async () => {
    mountedWrapper = mount(PauseOverlay)
    phaserBridge.emit("run:skills-restored", { cardKeys: [skillKeys[1]] })
    phaserBridge.emit("run:paused", {})
    await nextTick()

    expect(mountedWrapper.text()).toContain(SKILL_CATALOG[1].title)
  })
})
