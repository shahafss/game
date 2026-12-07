import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { nextTick } from "vue"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { PauseOverlay } from "@/components/game/PauseOverlay"
import { busySpinnerStyle } from "@/components/shared/busySpinner"
import { setActiveRun } from "@/composables/useGameState"
import { useRunSession } from "@/composables/useRunSession"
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
  // Feature 033: a paused overlay belongs to a live run (the restart error is set only while it lasts).
  useRunSession().startRun()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  // The composable is a module singleton: leave no run behind.
  useRunSession().endRun()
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

// Feature 030 Revision 1 (T024, FR-028, FR-030, FR-032): the screen lists the acquired skills as icons
// with a tooltip (it replaced the feature 028 chips). Mounted into the document for the tooltip's
// document listeners.
describe("PauseOverlay skills acquired", () => {
  const ICON = '[data-testid="acquired-skill-icon"]'
  const TOOLTIP = '[data-testid="acquired-skill-tooltip"]'

  const descriptionOf = (cardKey: string): string => {
    const definition = getSkillDefinitionByKey(cardKey)
    if (!definition) throw new Error(`unknown skill ${cardKey}`)
    return definition.description
  }

  const mountOverlay = (): VueWrapper => {
    mountedWrapper = mount(PauseOverlay, { attachTo: document.body })
    return mountedWrapper
  }

  const pause = async (): Promise<void> => {
    phaserBridge.emit("run:paused", {})
    await nextTick()
  }

  const iconOf = (wrapper: VueWrapper, cardKey: string) =>
    wrapper.get(`${ICON}[data-card-key="${cardKey}"]`)

  it("shows a picked skill as an icon, with its description only after a click on the icon", async () => {
    const wrapper = mountOverlay()
    phaserBridge.emit("run:levelup-applied", { cardKey: "fireball" })
    await pause()

    expect(wrapper.findAll(ICON)).toHaveLength(1)
    expect(iconOf(wrapper, "fireball").attributes("data-level")).toBe("1")
    expect(wrapper.text()).not.toContain(descriptionOf("fireball"))
    expect(wrapper.find(TOOLTIP).exists()).toBe(false)

    await iconOf(wrapper, "fireball").trigger("click")
    expect(wrapper.get(TOOLTIP).attributes("data-card-key")).toBe("fireball")
    expect(wrapper.get('[data-testid="acquired-skill-tooltip-text"]').text()).toBe(
      descriptionOf("fireball")
    )
  })

  it("shows skills restored on resume, actives first, with their levels", async () => {
    const wrapper = mountOverlay()
    phaserBridge.emit("run:skills-restored", { cardKeys: ["might", "might", "twin_fang"] })
    await pause()

    expect(wrapper.findAll(ICON).map((icon) => icon.attributes("data-card-key"))).toEqual([
      "twin_fang",
      "might",
    ])
    expect(iconOf(wrapper, "twin_fang").attributes("data-level")).toBe("1")
    expect(iconOf(wrapper, "might").attributes("data-level")).toBe("2")
  })

  it("shows one icon at level 2 when the same key is picked twice", async () => {
    const wrapper = mountOverlay()
    phaserBridge.emit("run:levelup-applied", { cardKey: "might" })
    phaserBridge.emit("run:levelup-applied", { cardKey: "might" })
    await pause()

    expect(wrapper.findAll(ICON)).toHaveLength(1)
    expect(iconOf(wrapper, "might").attributes("data-level")).toBe("2")
  })

  it("adds no icon for a fallback key, live or restored", async () => {
    const wrapper = mountOverlay()
    phaserBridge.emit("run:levelup-applied", { cardKey: "fallback_heal" })
    await pause()
    expect(wrapper.findAll(ICON)).toHaveLength(0)
    expect(wrapper.text()).toContain("No skills yet")

    phaserBridge.emit("run:skills-restored", { cardKeys: ["fallback_gold"] })
    await nextTick()
    expect(wrapper.findAll(ICON)).toHaveLength(0)
    expect(wrapper.text()).toContain("No skills yet")
  })

  it("makes a skill a Mega after five picks, with the Mega name in the tooltip", async () => {
    const wrapper = mountOverlay()
    for (let pick = 0; pick < 5; pick++) {
      phaserBridge.emit("run:levelup-applied", { cardKey: "twin_fang" })
    }
    await pause()

    expect(iconOf(wrapper, "twin_fang").attributes("data-mega")).toBe("true")
    await iconOf(wrapper, "twin_fang").trigger("click")
    expect(wrapper.get('[data-testid="acquired-skill-tooltip-name"]').text()).toBe("Blade Fury")
  })

  it("shows the Mega for five restored picks", async () => {
    const wrapper = mountOverlay()
    phaserBridge.emit("run:skills-restored", { cardKeys: Array(5).fill("twin_fang") })
    await pause()

    expect(iconOf(wrapper, "twin_fang").attributes("data-mega")).toBe("true")
  })

  it("clears the icons on a fresh run start, keeps them on a resume start until skills-restored", async () => {
    const wrapper = mountOverlay()
    phaserBridge.emit("run:levelup-applied", { cardKey: "fireball" })
    phaserBridge.emit("run:started", { isResume: true })
    await pause()
    expect(wrapper.findAll(ICON)).toHaveLength(1)

    phaserBridge.emit("run:skills-restored", { cardKeys: ["might"] })
    await nextTick()
    expect(wrapper.findAll(ICON).map((icon) => icon.attributes("data-card-key"))).toEqual(["might"])

    phaserBridge.emit("run:started", {})
    await pause()
    expect(wrapper.findAll(ICON)).toHaveLength(0)
    expect(wrapper.text()).toContain("No skills yet — keep fighting!")
  })

  it("closes an open tooltip on a click on a non-interactive area of the screen", async () => {
    const wrapper = mountOverlay()
    phaserBridge.emit("run:levelup-applied", { cardKey: "fireball" })
    await pause()
    await iconOf(wrapper, "fireball").trigger("click")
    expect(wrapper.find(TOOLTIP).exists()).toBe(true)

    const sectionTitle = wrapper.findAll("h3").find((title) => title.text() === "Skills Acquired")
    if (sectionTitle === undefined) throw new Error("section title not found")
    sectionTitle.element.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(wrapper.find(TOOLTIP).exists()).toBe(false)
  })

  // Principle III guard (research.md R12): happy-dom's document capture listener catches the click
  // above even without the iOS no-op onClick, so the handler is asserted on the overlay root itself
  it("registers a click listener on the overlay root (iOS delivers taps on empty areas as clicks)", async () => {
    // Vue's own invokers carry a `value` property; Test Utils also adds plain listeners to the root
    const isVueInvoker = (listener: unknown): boolean =>
      typeof listener === "function" && "value" in listener
    const addListener = vi.spyOn(Element.prototype, "addEventListener")
    const wrapper = mountOverlay()
    await pause()

    const rootClickListeners = addListener.mock.calls.filter(
      (call, index) =>
        call[0] === "click" && addListener.mock.contexts[index] === wrapper.element && isVueInvoker(call[1])
    )
    expect(rootClickListeners.length).toBeGreaterThanOrEqual(1)
    addListener.mockRestore()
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

// Feature 032 (FR-006): while the restart request runs, the button looks busy like Start Battle.
describe("PauseOverlay restart busy state (feature 032)", () => {
  // Both labels are in the DOM (the button keeps its size); the visible one is not aria-hidden.
  const visibleLabel = (wrapper: VueWrapper): string =>
    wrapper
      .get('[data-testid="pause-restart"]')
      .findAll('[data-testid="pause-restart-label"]')
      .filter((label) => label.attributes("aria-hidden") !== "true")
      .map((label) => label.text())
      .join("")

  const holdRestart = (): { settle: (outcome: unknown) => void } => {
    let settle: (outcome: unknown) => void = () => undefined
    restartRunMock.mockReturnValue(
      new Promise((resolve) => {
        settle = resolve
      })
    )
    return { settle: (outcome) => settle(outcome) }
  }

  it("is idle before any tap", async () => {
    const wrapper = await mountPaused()
    const button = wrapper.get('[data-testid="pause-restart"]')

    expect(button.attributes("disabled")).toBeUndefined()
    expect(button.attributes("aria-busy")).toBeUndefined()
    expect(visibleLabel(wrapper)).toContain("Restart")
    expect(wrapper.find('[data-testid="pause-restart-spinner"]').exists()).toBe(false)
  })

  it("is disabled and busy, with a spinner and Restarting…, while the request is pending", async () => {
    holdRestart()
    const wrapper = await mountPaused()

    await wrapper.get('[data-testid="pause-restart"]').trigger("click")

    const button = wrapper.get('[data-testid="pause-restart"]')
    expect(button.attributes("disabled")).toBeDefined()
    expect(button.attributes("aria-busy")).toBe("true")
    expect(wrapper.find('[data-testid="pause-restart-spinner"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="pause-restart-spinner"]').classes()).toContain(busySpinnerStyle)
    expect(visibleLabel(wrapper)).toBe("Restarting…")
  })

  it("sends one request for five quick taps", async () => {
    holdRestart()
    const wrapper = await mountPaused()

    for (let tap = 0; tap < 5; tap++) {
      await wrapper.get('[data-testid="pause-restart"]').trigger("click")
    }

    expect(restartRunMock).toHaveBeenCalledTimes(1)
  })

  it("returns to normal with the reason shown when the restart fails", async () => {
    const pending = holdRestart()
    const wrapper = await mountPaused()
    await wrapper.get('[data-testid="pause-restart"]').trigger("click")

    pending.settle({ ok: false, kind: "connection", message: "No connection." })
    await flushPromises()

    const button = wrapper.get('[data-testid="pause-restart"]')
    expect(button.attributes("disabled")).toBeUndefined()
    expect(button.attributes("aria-busy")).toBeUndefined()
    expect(visibleLabel(wrapper)).toContain("↺ Restart")
    expect(wrapper.find('[data-testid="pause-restart-spinner"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="pause-restart-error"]').text()).toBe("No connection.")
  })

  it("returns to the normal state after a success when the menu is still open", async () => {
    const pending = holdRestart()
    const wrapper = await mountPaused()
    await wrapper.get('[data-testid="pause-restart"]').trigger("click")

    pending.settle({ ok: true, runId: "run-2", seed: "seed" })
    await flushPromises()

    const button = wrapper.get('[data-testid="pause-restart"]')
    expect(button.attributes("disabled")).toBeUndefined()
    expect(button.attributes("aria-busy")).toBeUndefined()
    expect(visibleLabel(wrapper)).toContain("↺ Restart")
  })
})

// Feature 032 (FR-008): Surrender asks once before it ends the run.
describe("PauseOverlay surrender confirmation (feature 032)", () => {
  const CONFIRM = '[data-testid="pause-surrender-confirm"]'
  let endRunSpy = vi.fn()
  let unsubscribeEndRun: (() => void) | null = null

  beforeEach(() => {
    endRunSpy = vi.fn()
    unsubscribeEndRun = phaserBridge.on("cmd:end-run", endRunSpy)
  })

  afterEach(() => {
    unsubscribeEndRun?.()
    unsubscribeEndRun = null
  })

  it("asks first: no cmd:end-run, and the confirmation shows its message and buttons", async () => {
    const wrapper = await mountPaused()

    await wrapper.get('[data-testid="pause-surrender"]').trigger("click")

    expect(endRunSpy).not.toHaveBeenCalled()
    const confirm = wrapper.get(CONFIRM)
    expect(confirm.text()).toContain("Surrender this run?")
    expect(confirm.get('[data-testid="confirm-accept"]').text()).toBe("Surrender")
    expect(confirm.get('[data-testid="confirm-cancel"]').text()).toBe("Cancel")
  })

  it("does not show the confirmation before Surrender is pressed", async () => {
    const wrapper = await mountPaused()

    expect(wrapper.find(CONFIRM).exists()).toBe(false)
  })

  it("accept emits cmd:end-run once and hides the overlay", async () => {
    const wrapper = await mountPaused()
    await wrapper.get('[data-testid="pause-surrender"]').trigger("click")

    await wrapper.get(`${CONFIRM} [data-testid="confirm-accept"]`).trigger("click")

    expect(endRunSpy).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="pause-surrender"]').exists()).toBe(false)
    expect(wrapper.find(CONFIRM).exists()).toBe(false)
  })

  it("cancel removes the confirmation, keeps the overlay and emits nothing", async () => {
    const wrapper = await mountPaused()
    await wrapper.get('[data-testid="pause-surrender"]').trigger("click")

    await wrapper.get(`${CONFIRM} [data-testid="confirm-cancel"]`).trigger("click")

    expect(wrapper.find(CONFIRM).exists()).toBe(false)
    expect(wrapper.find('[data-testid="pause-surrender"]').exists()).toBe(true)
    expect(endRunSpy).not.toHaveBeenCalled()
  })

  const hideOverlayEvents: ReadonlyArray<[string, () => void]> = [
    ["run:resumed", () => phaserBridge.emit("run:resumed", {})],
    ["run:started", () => phaserBridge.emit("run:started", {})],
    [
      "run:ended",
      () =>
        phaserBridge.emit("run:ended", {
          stageTimeMs: 60_000,
          bossesKilled: 0,
          kills: 0,
          rewards: { currency: {}, items: [], xp: 0 },
          outcome: "death",
          stageId: null,
          killGold: 0,
          deathAnimMs: 0,
        }),
    ],
  ]

  it.each(hideOverlayEvents)("%s closes the confirmation with the overlay", async (_name, emit) => {
    const wrapper = await mountPaused()
    await wrapper.get('[data-testid="pause-surrender"]').trigger("click")

    emit()
    await nextTick()
    phaserBridge.emit("run:paused", {})
    await nextTick()

    expect(wrapper.find('[data-testid="pause-surrender"]').exists()).toBe(true)
    expect(wrapper.find(CONFIRM).exists()).toBe(false)
  })
})

// Feature 033 (FR-009, FR-010, research R5, contract C6): the pause menu closes when the run is over,
// also when the game leaves the run without run:ended (a failed restart, a run ended elsewhere).
describe("PauseOverlay closes on run over (feature 033)", () => {
  const CONFIRM = '[data-testid="pause-surrender-confirm"]'
  const RESTART_ERROR = '[data-testid="pause-restart-error"]'

  it("closes the menu and the Surrender question when inRun goes false", async () => {
    const wrapper = await mountPaused()
    await wrapper.get('[data-testid="pause-surrender"]').trigger("click")
    expect(wrapper.find(CONFIRM).exists()).toBe(true)

    useRunSession().endRun()
    await nextTick()

    expect(wrapper.find('[data-testid="pause-surrender"]').exists()).toBe(false)
    expect(wrapper.find(CONFIRM).exists()).toBe(false)
    useRunSession().startRun()
    phaserBridge.emit("run:paused", {})
    await nextTick()
    expect(wrapper.find('[data-testid="pause-surrender"]').exists()).toBe(true)
    expect(wrapper.find(CONFIRM).exists()).toBe(false)
  })

  it("closes the menu and the Surrender question on run:ended", async () => {
    const wrapper = await mountPaused()
    await wrapper.get('[data-testid="pause-surrender"]').trigger("click")

    phaserBridge.emit("run:ended", {
      stageTimeMs: 60_000,
      bossesKilled: 0,
      kills: 0,
      rewards: { currency: {}, items: [], xp: 0 },
      outcome: "death",
      stageId: null,
      killGold: 0,
      deathAnimMs: 0,
    })
    await nextTick()

    expect(wrapper.find('[data-testid="pause-surrender"]').exists()).toBe(false)
    expect(wrapper.find(CONFIRM).exists()).toBe(false)
  })

  it("does not show the old restart error in the pause menu of the next run", async () => {
    // restartRun leaves the run (returnToLobby) before it reports that the new start failed.
    restartRunMock.mockImplementation(async () => {
      useRunSession().endRun()
      return { ok: false, kind: "connection", message: "No connection." }
    })
    const wrapper = await mountPaused()

    await wrapper.get('[data-testid="pause-restart"]').trigger("click")
    await flushPromises()
    expect(wrapper.find('[data-testid="pause-restart"]').exists()).toBe(false)

    useRunSession().startRun()
    phaserBridge.emit("run:paused", {})
    await nextTick()

    expect(wrapper.find('[data-testid="pause-restart"]').exists()).toBe(true)
    expect(wrapper.find(RESTART_ERROR).exists()).toBe(false)
  })
})
