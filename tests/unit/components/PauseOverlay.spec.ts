import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { nextTick } from "vue"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { PauseOverlay } from "@/components/game/PauseOverlay"
import { setActiveRun } from "@/composables/useGameState"
import { resetPlayerState } from "../../helpers/playerStateFixture"
import { phaserBridge } from "@/game/PhaserBridge"
import { nanoid } from "nanoid"
import { createItem } from "@/data/itemFactory"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { getSkillDefinitionByKey } from "@/data/skills.catalog"
import { toStageId, toItemId } from "@/types/ids"
import type { Item } from "@/types/item"
import type { MidRunSnapshot } from "@/types/save"
import { buildRunRandomFields } from "../../helpers/runRandomFixture"

const restartRunMock = vi.hoisted(() => vi.fn())
vi.mock("@/composables/useRunSync", () => ({ restartRun: restartRunMock }))

const EMPTY_TEXT = "No items yet — keep exploring!"

const buildItem = (catalogIndex: number): Item =>
  createItem({
    id: toItemId(nanoid(10)),
    baseId: Object.keys(ITEM_CATALOG)[catalogIndex],
    rarity: "common",
  })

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
  stageTimeMs: 432_000,
  phase: { kind: "playing" },
  bossIndex: 1,
  bossesKilled: 1,
  kills: 120,
  firedEventCount: 0,
  spawnedRegular: 300,
  forcedEntryCount: 0,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
  ...buildRunRandomFields(),
  collectedLoot: { items, gold: 0, diamonds: 0 },
})

let mountedWrapper: VueWrapper | null = null

const mountPaused = async (): Promise<VueWrapper> => {
  mountedWrapper = mount(PauseOverlay)
  phaserBridge.emit("run:paused", {})
  await nextTick()
  return mountedWrapper
}

beforeEach(() => {
  resetPlayerState()
  restartRunMock.mockReset()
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

  // T034 (lock): feature 005's list keeps reading `state.activeRun.collectedLoot`, whose ledger
  // also carries the gold and diamonds of the run's chests. It must survive the run rework (T036-T040).
  it("lists the items of a ledger that also carries gold and diamonds", async () => {
    const first = buildItem(0)
    const second = buildItem(1)
    setActiveRun({
      ...makeSnapshot([first, second]),
      collectedLoot: { items: [first, second], gold: 120, diamonds: 3 },
    })
    const wrapper = await mountPaused()

    expect(wrapper.text()).toContain("Items Collected")
    expect(
      wrapper.findAll('[data-testid="run-item"]').map((row) => row.attributes("data-item-id"))
    ).toEqual([first.id, second.id])
    expect(wrapper.text()).not.toContain(EMPTY_TEXT)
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

// Feature 025 T028 (user's play-test): the pause overlay never listed the run's scrolls and stones,
// although the ledger (`collectedLoot.materials`) holds them. They show by rank, like the result modal.
describe("PauseOverlay materials collected", () => {
  const withMaterials = (materials: Record<string, number> | undefined): MidRunSnapshot => ({
    ...makeSnapshot([]),
    collectedLoot: { items: [], gold: 0, diamonds: 0, ...(materials ? { materials } : {}) },
  })

  it("lists the scrolls by rank in rank order, then the stones, from the active run's ledger", async () => {
    setActiveRun(
      withMaterials({
        purity_stone: 3,
        enhancement_stone: 2,
        scroll_highest: 1,
        scroll_low: 4,
      })
    )
    const wrapper = await mountPaused()

    expect(wrapper.text()).toContain("Materials Collected")
    const rows = wrapper.findAll('[data-testid^="run-material-"]').map((row) => ({
      id: row.attributes("data-testid"),
      text: row.text(),
    }))
    expect(rows).toEqual([
      { id: "run-material-scroll_low", text: expect.stringContaining("Low scroll ×4") },
      { id: "run-material-scroll_highest", text: expect.stringContaining("Highest scroll ×1") },
      { id: "run-material-enhancement_stone", text: expect.stringContaining("Enhancement Stone ×2") },
      { id: "run-material-purity_stone", text: expect.stringContaining("Purity Stone ×3") },
    ])
  })

  it("shows no material line for a ledger without materials", async () => {
    setActiveRun(withMaterials(undefined))
    const wrapper = await mountPaused()

    expect(wrapper.findAll('[data-testid^="run-material-"]')).toHaveLength(0)
    expect(wrapper.find('[data-testid="run-materials-list"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain("Materials Collected")
  })

  it("shows no heading or list when every count is 0", async () => {
    setActiveRun(withMaterials({ scroll_low: 0, purity_stone: 0 }))
    const wrapper = await mountPaused()

    expect(wrapper.find('[data-testid="run-materials-list"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain("Materials Collected")
  })

  it("shows no heading for a count of an unknown material id", async () => {
    setActiveRun(withMaterials({ not_a_material: 2 }))
    const wrapper = await mountPaused()

    expect(wrapper.text()).not.toContain("Materials Collected")
  })

  it("updates when a later pickup rewrites the active run", async () => {
    setActiveRun(withMaterials({ scroll_low: 1 }))
    const wrapper = await mountPaused()
    expect(wrapper.get('[data-testid="run-material-scroll_low"]').text()).toContain("×1")

    setActiveRun(withMaterials({ scroll_low: 2, enhancement_stone: 1 }))
    await nextTick()

    expect(wrapper.get('[data-testid="run-material-scroll_low"]').text()).toContain("×2")
    expect(wrapper.find('[data-testid="run-material-enhancement_stone"]').exists()).toBe(true)
  })
})

// Feature 028 (T014): one chip per skill (a second pick of the same key adds none), no chip for a
// fallback card, and the chip shows the definition's `description`.
describe("PauseOverlay skills acquired", () => {
  const skillText = (cardKey: string): { title: string; description: string } => {
    const definition = getSkillDefinitionByKey(cardKey)
    if (!definition) throw new Error(`unknown skill ${cardKey}`)
    return definition
  }

  it("shows skills picked during the run, with the definition's description", async () => {
    mountedWrapper = mount(PauseOverlay)
    phaserBridge.emit("run:levelup-applied", { cardKey: "fireball" })
    phaserBridge.emit("run:paused", {})
    await nextTick()

    expect(mountedWrapper.text()).toContain(skillText("fireball").title)
    expect(mountedWrapper.text()).toContain(skillText("fireball").description)
  })

  it("shows skills restored on resume, with the definition's description", async () => {
    mountedWrapper = mount(PauseOverlay)
    phaserBridge.emit("run:skills-restored", { cardKeys: ["might", "might", "twin_fang"] })
    phaserBridge.emit("run:paused", {})
    await nextTick()

    expect(mountedWrapper.text()).toContain(skillText("might").description)
    expect(mountedWrapper.text()).toContain(skillText("twin_fang").title)
  })

  it("adds no second chip when the same key is picked again", async () => {
    mountedWrapper = mount(PauseOverlay)
    phaserBridge.emit("run:levelup-applied", { cardKey: "might" })
    phaserBridge.emit("run:levelup-applied", { cardKey: "might" })
    phaserBridge.emit("run:paused", {})
    await nextTick()

    expect(mountedWrapper.text().split(skillText("might").description)).toHaveLength(2)
  })

  it("adds no chip for a fallback key, live or restored", async () => {
    mountedWrapper = mount(PauseOverlay)
    phaserBridge.emit("run:levelup-applied", { cardKey: "fallback_heal" })
    phaserBridge.emit("run:paused", {})
    await nextTick()
    expect(mountedWrapper.text()).toContain("No skills yet")

    phaserBridge.emit("run:skills-restored", { cardKeys: ["fallback_gold"] })
    await nextTick()
    expect(mountedWrapper.text()).toContain("No skills yet")
  })
})

// T040: Restart is a server run lifecycle step (abandon, then a new run with a new seed), so the
// pause menu calls useRunSync instead of telling Phaser to restart on its own.
describe("PauseOverlay restart", () => {
  it("calls restartRun and hides the overlay once the new run has started", async () => {
    restartRunMock.mockImplementation(async () => {
      phaserBridge.emit("run:started", {})
      return { ok: true, runId: "run-2", seed: "seed" }
    })
    const wrapper = await mountPaused()

    await wrapper.get('[data-testid="pause-restart"]').trigger("click")
    await flushPromises()

    expect(restartRunMock).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="pause-restart"]').exists()).toBe(false)
  })

  it("stays open when the new run is paused again before restartRun resolves", async () => {
    restartRunMock.mockImplementation(async () => {
      phaserBridge.emit("run:started", {})
      phaserBridge.emit("run:paused", {})
      return { ok: true, runId: "run-2", seed: "seed" }
    })
    const wrapper = await mountPaused()

    await wrapper.get('[data-testid="pause-restart"]').trigger("click")
    await flushPromises()

    expect(wrapper.find('[data-testid="pause-restart"]').exists()).toBe(true)
  })

  it("keeps the overlay and shows the reason when the run could not be restarted", async () => {
    restartRunMock.mockResolvedValue({ ok: false, kind: "connection", message: "No connection." })
    const wrapper = await mountPaused()

    await wrapper.get('[data-testid="pause-restart"]').trigger("click")
    await flushPromises()

    expect(wrapper.find('[data-testid="pause-restart"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="pause-restart-error"]').text()).toBe("No connection.")
  })

  it("ignores a second tap while the restart is on its way", async () => {
    restartRunMock.mockReturnValue(new Promise(() => undefined))
    const wrapper = await mountPaused()

    await wrapper.get('[data-testid="pause-restart"]').trigger("click")
    await wrapper.get('[data-testid="pause-restart"]').trigger("click")

    expect(restartRunMock).toHaveBeenCalledTimes(1)
  })
})
