// Feature 007 T040: the results screen shows what useRunSync publishes as `lastRunResult`: first
// "Saving your results…", then the server's numbers (`RunResultDto`, including its `loot`). The
// modal grants and writes nothing. useRunSync itself is mocked here; its own spec covers the
// publishing.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { nextTick } from "vue"
import type { Ref } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { nanoid } from "nanoid"
import { RunResultModal } from "@/components/game/RunResultModal"
import { useGameState } from "@/composables/useGameState"
import type { RunSyncResult } from "@/composables/useRunSync"
import { resetPlayerState } from "../../helpers/playerStateFixture"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { createItem } from "@/data/itemFactory"
import { STAGES } from "@/data/stages.config"
import { toItemId } from "@/types/ids"
import type { RunResultDto } from "@/types/api"
import type { Item } from "@/types/item"
import { phaserBridge } from "@/game/PhaserBridge"
import { useRunSession } from "@/composables/useRunSession"

const published = vi.hoisted(() => ({
  lastRunResult: null as unknown as Ref<RunSyncResult | null>,
}))
vi.mock("@/composables/useRunSync", async () => {
  const { ref } = await import("vue")
  published.lastRunResult = ref<RunSyncResult | null>(null)
  return { useRunSync: () => ({ lastRunResult: published.lastRunResult }) }
})

let mountedWrapper: VueWrapper | null = null
let seq = 0

beforeEach(() => {
  resetPlayerState()
  published.lastRunResult.value = null
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const makeItems = (count: number, rarity: Item["rarity"] = "common"): Item[] =>
  Array.from({ length: count }, (_, index) =>
    createItem({
      id: toItemId(nanoid(10)),
      baseId: Object.keys(ITEM_CATALOG)[index % Object.keys(ITEM_CATALOG).length],
      rarity,
    })
  )

const makeDto = (overrides: Partial<RunResultDto> = {}): RunResultDto => ({
  outcome: "death",
  stageTimeMs: 180_000,
  bossesKilled: 0,
  heroXp: 0,
  xpFactor: 1,
  killGold: 0,
  passivePointsEarned: 0,
  levelBefore: 1,
  levelAfter: 1,
  newlyUnlockedStageIds: [],
  loot: { items: [], gold: 0, diamonds: 0, materials: {} },
  capped: false,
  ...overrides,
})

const publishSaved = (overrides: Partial<RunResultDto> = {}, kills = 0): RunSyncResult => {
  const next: RunSyncResult = {
    seq: ++seq,
    phase: "saved",
    kills,
    revealDelayMs: 0,
    result: makeDto(overrides),
  }
  published.lastRunResult.value = next
  return next
}

const publishPhase = (phase: "saving" | "unavailable"): void => {
  published.lastRunResult.value = {
    seq: ++seq,
    phase,
    kills: 0,
    revealDelayMs: 0,
    result: null,
  }
}

const mountModal = async (attachTo?: HTMLElement): Promise<VueWrapper> => {
  mountedWrapper = mount(RunResultModal, attachTo ? { attachTo } : {})
  await nextTick()
  return mountedWrapper
}

describe("RunResultModal saving state", () => {
  it("shows 'Saving your results…' first, with no numbers and no way out", async () => {
    const wrapper = await mountModal()
    publishPhase("saving")
    await nextTick()

    expect(wrapper.get('[data-testid="run-result-modal"]').text()).toContain("Saving your results…")
    expect(wrapper.find('[data-testid="run-result-saving"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="run-result-items"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="run-result-return"]').exists()).toBe(false)
  })

  it("swaps to the server's numbers when the report arrives", async () => {
    const wrapper = await mountModal()
    publishPhase("saving")
    await nextTick()

    published.lastRunResult.value = {
      seq,
      phase: "saved",
      kills: 0,
      revealDelayMs: 0,
      result: makeDto({
        // feature 033: the header follows the server's outcome, not the device's flag
        outcome: "victory",
        stageTimeMs: 900_000,
        bossesKilled: 3,
        loot: { items: [], gold: 12, diamonds: 1, materials: {} },
      }),
    }
    await nextTick()

    const text = wrapper.get('[data-testid="run-result-modal"]').text()
    expect(text).not.toContain("Saving your results")
    expect(text).toContain("12Gold")
    expect(text).toContain("VICTORY")
    expect(wrapper.find('[data-testid="run-result-return"]').exists()).toBe(true)
  })

  it("hides when no numbers will come, because the game already went back to the lobby", async () => {
    const wrapper = await mountModal()
    publishPhase("saving")
    await nextTick()

    publishPhase("unavailable")
    await nextTick()

    expect(wrapper.find('[data-testid="run-result-modal"]').exists()).toBe(false)
  })
})

describe("RunResultModal server numbers", () => {
  it("shows the stage time the server accepted as Time Survived", async () => {
    const wrapper = await mountModal()

    publishSaved({ stageTimeMs: 450_000 })
    await nextTick()

    expect(wrapper.text()).toContain("Time Survived07:30")
    expect(wrapper.text()).not.toMatch(/wave/i)
  })

  it("shows the Kills value of the run:ended kills", async () => {
    const wrapper = await mountModal()

    publishSaved({}, 1234)
    await nextTick()

    expect(wrapper.get('[data-testid="result-kills"]').text()).toBe("1234")
    expect(wrapper.text()).toContain("Kills1234")
  })

  it("shows the loot gold plus the kill gold as the run's gold", async () => {
    const wrapper = await mountModal()

    publishSaved({
      killGold: 40,
      loot: { items: [], gold: 60, diamonds: 3, materials: {} },
    })
    await nextTick()

    const text = wrapper.get('[data-testid="run-result-modal"]').text()
    expect(text).toContain("100Gold")
    expect(text).toContain("3Diamonds")
  })

  it("shows 'This run couldn't be fully verified.' only for a capped result", async () => {
    const wrapper = await mountModal()
    publishSaved({ capped: false })
    await nextTick()
    expect(wrapper.find('[data-testid="run-result-capped"]').exists()).toBe(false)

    publishSaved({ capped: true })
    await nextTick()

    expect(wrapper.get('[data-testid="run-result-capped"]').text()).toBe(
      "This run couldn't be fully verified."
    )
  })

  it("lists the stages the server unlocked by name", async () => {
    const wrapper = await mountModal()

    publishSaved({ newlyUnlockedStageIds: [STAGES[1].id] })
    await nextTick()

    expect(wrapper.text()).toContain("New Stage Unlocked!")
    expect(wrapper.text()).toContain(STAGES[1].name)
  })

  it("shows no unlocked-stage section when nothing unlocked", async () => {
    const wrapper = await mountModal()

    publishSaved()
    await nextTick()

    expect(wrapper.text()).not.toContain("New Stage Unlocked!")
  })

  it("writes nothing to the game state", async () => {
    const game = useGameState()
    const goldBefore = game.state.gold
    const wrapper = await mountModal()

    publishSaved({
      killGold: 40,
      loot: { items: makeItems(2), gold: 60, diamonds: 3, materials: {} },
    })
    await nextTick()

    expect(wrapper.find('[data-testid="run-result-modal"]').exists()).toBe(true)
    expect(game.state.gold).toBe(goldBefore)
    expect(game.state.inventory).toHaveLength(0)
  })
})

describe("RunResultModal level-up", () => {
  it.each([
    { levelBefore: 2, levelAfter: 3, expected: "Lv.3" },
    { levelBefore: 1, levelAfter: 3, expected: "Lv.3" },
  ])("shows Level up! with the final level ($levelBefore to $levelAfter)", async (levels) => {
    const wrapper = await mountModal()

    publishSaved(levels)
    await nextTick()

    expect(wrapper.findAll('[data-testid="run-result-level-up"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="run-result-new-level"]').text()).toBe(levels.expected)
  })

  // feature 014 T014: the XP line shows the replay factor only when it is below 1.
  it("shows '+640 XP (56%)' when the XP factor is below 1", async () => {
    const wrapper = await mountModal()

    publishSaved({ heroXp: 640, xpFactor: 0.5625 })
    await nextTick()

    expect(wrapper.get('[data-testid="run-result-xp"]').text()).toBe("+640 XP (56%)")
  })

  it("shows '+640 XP' with no percentage at factor 1", async () => {
    const wrapper = await mountModal()

    publishSaved({ heroXp: 640, xpFactor: 1 })
    await nextTick()

    expect(wrapper.get('[data-testid="run-result-xp"]').text()).toBe("+640 XP")
  })

  // feature 014: the passive points are the hero's level-ups, shown with the level line.
  it("shows 'Level 6 → 8 · +2 passive points' when two levels were gained", async () => {
    const wrapper = await mountModal()

    publishSaved({ levelBefore: 6, levelAfter: 8, passivePointsEarned: 2 })
    await nextTick()

    expect(wrapper.get('[data-testid="run-result-level-line"]').text()).toBe(
      "Level 6 → 8 · +2 passive points"
    )
  })

  it("says '+1 passive point' for one level", async () => {
    const wrapper = await mountModal()

    publishSaved({ levelBefore: 1, levelAfter: 2, passivePointsEarned: 1 })
    await nextTick()

    expect(wrapper.get('[data-testid="run-result-level-line"]').text()).toBe(
      "Level 1 → 2 · +1 passive point"
    )
  })

  it("shows no points line and no old skill-points chip when no level was gained", async () => {
    const wrapper = await mountModal()

    publishSaved({ levelBefore: 3, levelAfter: 3, passivePointsEarned: 0 })
    await nextTick()

    expect(wrapper.find('[data-testid="run-result-level-line"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain("passive point")
    expect(wrapper.text()).not.toContain("Skill Pts")
  })

  it.each([
    { levelBefore: 2, levelAfter: 2 },
    { levelBefore: 50, levelAfter: 50 },
  ])("shows no level-up when the level stays at $levelBefore", async (levels) => {
    const wrapper = await mountModal()

    publishSaved(levels)
    await nextTick()

    expect(wrapper.find('[data-testid="run-result-modal"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="run-result-level-up"]').exists()).toBe(false)
  })
})

// Feature 029 (contracts/return-to-camp.md): a fake requestAnimationFrame that runs only when the
// test says so, one frame per step.
const frames = (() => {
  let nextHandle = 1
  let pending = new Map<number, () => void>()
  return {
    request: (callback: () => void): number => {
      const handle = nextHandle++
      pending.set(handle, callback)
      return handle
    },
    cancel: (handle: number): void => {
      pending.delete(handle)
    },
    flush: (count: number): void => {
      for (let step = 0; step < count; step++) {
        const due = pending
        pending = new Map()
        due.forEach((callback) => callback())
      }
    },
    pendingCount: (): number => pending.size,
    reset: (): void => {
      pending = new Map()
    },
  }
})()

beforeEach(() => {
  frames.reset()
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => frames.request(callback))
  vi.stubGlobal("cancelAnimationFrame", (handle: number) => frames.cancel(handle))
  useRunSession().endRun()
})

afterEach(() => {
  vi.unstubAllGlobals()
  useRunSession().endRun()
})

describe("RunResultModal Return to Camp order (feature 029)", () => {
  const openAndTap = async (wrapper: VueWrapper): Promise<void> => {
    publishSaved()
    await nextTick()
    await wrapper.get('[data-testid="run-result-return"]').trigger("click")
  }

  it("hides the modal and ends the run at once, but emits only after two frames", async () => {
    const wrapper = await mountModal()
    const returned = vi.fn()
    phaserBridge.on("cmd:return-to-lobby", returned)
    const runSession = useRunSession()
    runSession.startRun()

    await openAndTap(wrapper)

    expect(wrapper.find('[data-testid="run-result-modal"]').exists()).toBe(false)
    expect(runSession.inRun.value).toBe(false)
    expect(returned).not.toHaveBeenCalled()
    frames.flush(1)
    expect(returned).not.toHaveBeenCalled()
    frames.flush(1)
    expect(returned).toHaveBeenCalledTimes(1)
  })

  it("emits nothing when a new run has started by then", async () => {
    const wrapper = await mountModal()
    const returned = vi.fn()
    phaserBridge.on("cmd:return-to-lobby", returned)

    await openAndTap(wrapper)
    useRunSession().startRun()
    frames.flush(3)

    expect(returned).not.toHaveBeenCalled()
  })

  it("keeps at most one pending emit", async () => {
    const wrapper = await mountModal()
    const returned = vi.fn()
    phaserBridge.on("cmd:return-to-lobby", returned)

    await openAndTap(wrapper)
    await openAndTap(wrapper)
    frames.flush(3)

    expect(returned).toHaveBeenCalledTimes(1)
  })

  it("cancels a pending emit when the modal unmounts", async () => {
    const wrapper = await mountModal()
    const returned = vi.fn()
    phaserBridge.on("cmd:return-to-lobby", returned)

    await openAndTap(wrapper)
    wrapper.unmount()
    mountedWrapper = null
    // The cancel itself: nothing is left waiting, before any frame runs
    expect(frames.pendingCount()).toBe(0)
    frames.flush(3)

    expect(returned).not.toHaveBeenCalled()
  })

  it("still finishes when the return handler throws", async () => {
    const wrapper = await mountModal()
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
    phaserBridge.on("cmd:return-to-lobby", () => {
      throw new Error("boom")
    })

    try {
      await openAndTap(wrapper)
      expect(() => frames.flush(2)).not.toThrow()
      expect(consoleError).toHaveBeenCalled()
    } finally {
      consoleError.mockRestore()
    }
  })
})

describe("RunResultModal visibility", () => {
  it("shows when lastRunResult changes and hides on Return to Camp", async () => {
    const wrapper = await mountModal()
    const returned = vi.fn()
    phaserBridge.on("cmd:return-to-lobby", returned)

    publishSaved()
    await nextTick()
    expect(wrapper.find('[data-testid="run-result-modal"]').exists()).toBe(true)

    await wrapper.get('[data-testid="run-result-return"]').trigger("click")
    expect(wrapper.find('[data-testid="run-result-modal"]').exists()).toBe(false)
    // feature 029: the scene stops after the lobby is drawn, so the emit comes two frames later.
    expect(returned).not.toHaveBeenCalled()
    frames.flush(2)
    expect(returned).toHaveBeenCalledTimes(1)

    publishSaved()
    await nextTick()
    expect(wrapper.find('[data-testid="run-result-modal"]').exists()).toBe(true)
  })

  it("stays hidden until a run has ended", async () => {
    const wrapper = await mountModal()

    expect(wrapper.find('[data-testid="run-result-modal"]').exists()).toBe(false)
  })
})

// T034 (lock): the results screen lists the run's loot: its items, gold and diamonds. The source
// is now `RunResultDto.loot` ("results come from the server"); the list itself is unchanged.
describe("RunResultModal lists the run's loot", () => {
  it("shows the gold, the diamonds and one tile per item", async () => {
    const items = [...makeItems(2), ...makeItems(1, "epic")]
    const wrapper = await mountModal()

    publishSaved({ loot: { items, gold: 250, diamonds: 4, materials: {} } })
    await nextTick()

    const text = wrapper.get('[data-testid="run-result-modal"]').text()
    expect(text).toContain("250Gold")
    expect(text).toContain("4Diamonds")
    const grid = wrapper.get('[data-testid="run-result-items"]').element
    expect(grid.children).toHaveLength(3)
    expect(text).toContain("Epic")
  })

  it("shows the drop options on a chest item tile only", async () => {
    const plain = makeItems(1)[0]
    const withDrop = createItem({
      id: toItemId(nanoid(10)),
      baseId: Object.keys(ITEM_CATALOG)[1],
      rarity: "epic",
      dropOptions: [{ kind: "hpPct", value: 7 }],
    })
    const wrapper = await mountModal()

    publishSaved({ loot: { items: [plain, withDrop], gold: 0, diamonds: 0, materials: {} } })
    await nextTick()

    const groups = wrapper.findAll('[data-testid="item-drop-options"]')
    expect(groups).toHaveLength(1)
    expect(groups[0].text()).toContain("◆")
    expect(groups[0].text()).toContain("Max HP")
  })

  // feature 026 (FR-016): the same +N after the name as the pause list.
  it("shows +2 after the name of a level-2 item tile and nothing for level 0", async () => {
    const plain = makeItems(1)[0]
    const upgraded = createItem({
      id: toItemId(nanoid(10)),
      baseId: Object.keys(ITEM_CATALOG)[1],
      rarity: "rare",
      level: 2,
    })
    const wrapper = await mountModal()

    publishSaved({ loot: { items: [plain, upgraded], gold: 0, diamonds: 0, materials: {} } })
    await nextTick()

    const names = wrapper.findAll('[data-testid="run-result-item-name"]').map((name) => name.text())
    expect(names).toEqual([
      plain.baseId.replace(/_/g, " "),
      `${upgraded.baseId.replace(/_/g, " ")} +2`,
    ])
  })

  it("shows no item grid when the run collected no items", async () => {
    const wrapper = await mountModal()

    publishSaved({ loot: { items: [], gold: 5, diamonds: 0, materials: {} } })
    await nextTick()

    expect(wrapper.find('[data-testid="run-result-items"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="run-result-modal"]').text()).toContain("5Gold")
  })
})

// Feature 010 T009, moved to materials by feature 012 T006; T017 lists the scrolls by rank, in rank
// order, before the stones (FR-007). A rank with 0 has no line.
describe("RunResultModal shows the upgrade scrolls by rank", () => {
  const SCROLL_TESTIDS = [
    "result-scroll-low",
    "result-scroll-medium",
    "result-scroll-high",
    "result-scroll-highest",
  ]

  it("shows one line per rank earned, in rank order, then the stone", async () => {
    const wrapper = await mountModal()

    publishSaved({
      loot: {
        items: [],
        gold: 5,
        diamonds: 0,
        materials: { enhancement_stone: 1, scroll_highest: 1, scroll_low: 2 },
      },
    })
    await nextTick()

    expect(wrapper.get('[data-testid="result-scroll-low"]').text()).toContain("Low scroll ×2")
    expect(wrapper.get('[data-testid="result-scroll-highest"]').text()).toContain(
      "Highest scroll ×1"
    )
    expect(wrapper.find('[data-testid="result-scroll-medium"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="result-scroll-high"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="result-rare-scrolls"]').exists()).toBe(false)
    const text = wrapper.get('[data-testid="run-result-modal"]').text()
    const lowAt = text.indexOf("Low scroll ×2")
    const highestAt = text.indexOf("Highest scroll ×1")
    const stoneAt = text.indexOf("Enhancement Stone ×1")
    expect(lowAt).toBeGreaterThanOrEqual(0)
    expect(lowAt).toBeLessThan(highestAt)
    expect(highestAt).toBeLessThan(stoneAt)
  })

  it("lists all four ranks in the order Low, Medium, High, Highest", async () => {
    const wrapper = await mountModal()

    publishSaved({
      loot: {
        items: [],
        gold: 0,
        diamonds: 0,
        materials: { scroll_highest: 4, scroll_high: 3, scroll_medium: 2, scroll_low: 1 },
      },
    })
    await nextTick()

    const rows = SCROLL_TESTIDS.map((testId) => wrapper.get(`[data-testid="${testId}"]`).text())
    expect(rows).toEqual([
      expect.stringContaining("Low scroll ×1"),
      expect.stringContaining("Medium scroll ×2"),
      expect.stringContaining("High scroll ×3"),
      expect.stringContaining("Highest scroll ×4"),
    ])
    const html = wrapper.html()
    const positions = SCROLL_TESTIDS.map((testId) => html.indexOf(`data-testid="${testId}"`))
    expect([...positions].sort((first, second) => first - second)).toEqual(positions)
  })

  // Feature 025 T028 (user's play-test): gold, diamonds, up to four scroll ranks and two stones are
  // up to eight chips of 6.9 rem; on a phone a row that does not wrap is centred and clipped on both
  // sides, so the scrolls and stones were cut off. The row must wrap.
  it("lets the currency and material chips wrap instead of clipping them", async () => {
    const wrapper = await mountModal()

    publishSaved({
      loot: {
        items: [],
        gold: 5,
        diamonds: 1,
        materials: { scroll_low: 1, enhancement_stone: 1, purity_stone: 1 },
      },
    })
    await nextTick()

    const row = wrapper.get('[data-testid="run-result-currency-row"]')
    expect(row.find('[data-testid="result-scroll-low"]').exists()).toBe(true)
    // jsdom does not compute emotion's rules, so the class's own rule is read from the style sheets.
    const className = row.classes().find((name) => name.startsWith("css-")) ?? ""
    const ruleText = Array.from(document.styleSheets)
      .flatMap((sheet) => Array.from(sheet.cssRules))
      .map((rule) => rule.cssText)
      .filter((text) => text.includes(`.${className}`))
      .join(" ")
    expect(ruleText).toContain("flex-wrap: wrap")
  })

  it("shows no scroll line when none was earned", async () => {
    const wrapper = await mountModal()

    publishSaved({ loot: { items: [], gold: 5, diamonds: 0, materials: { enhancement_stone: 1 } } })
    await nextTick()

    for (const testId of SCROLL_TESTIDS) {
      expect(wrapper.find(`[data-testid="${testId}"]`).exists()).toBe(false)
    }
    expect(wrapper.get('[data-testid="run-result-modal"]').text()).not.toContain("scroll")
  })

  it.each([
    ["won", "victory" as const],
    ["lost", "death" as const],
    ["quit", "surrender" as const],
  ])("works for a %s result", async (_label, outcome) => {
    const wrapper = await mountModal()

    publishSaved({
      outcome,
      loot: { items: [], gold: 0, diamonds: 0, materials: { scroll_medium: 3 } },
    })
    await nextTick()

    expect(wrapper.get('[data-testid="result-scroll-medium"]').text()).toContain("Medium scroll ×3")
  })

  it("copes with a result stored before 012 that has no materials field", async () => {
    const wrapper = await mountModal()
    const stored = makeDto({ loot: { items: [], gold: 5, diamonds: 0, materials: {} } })
    const { materials: _removed, ...oldLoot } = stored.loot
    published.lastRunResult.value = {
      seq: ++seq,
      phase: "saved",
      kills: 0,
      revealDelayMs: 0,
      result: { ...stored, loot: oldLoot as RunResultDto["loot"] },
    }
    await nextTick()

    expect(wrapper.find('[data-testid="result-scroll-low"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="run-result-modal"]').text()).toContain("5Gold")
  })
})

// Feature 011 T018 (FR-015): the run's stones are listed with the other loot, only when earned.
describe("RunResultModal shows the stones", () => {
  const withStones = (enhancementStones: number, purityStones: number) => ({
    loot: {
      items: [],
      gold: 5,
      diamonds: 0,
      materials: {
        ...(enhancementStones > 0 ? { enhancement_stone: enhancementStones } : {}),
        ...(purityStones > 0 ? { purity_stone: purityStones } : {}),
      },
    },
  })

  it("shows the Enhancement Stone count and no Purity row when there is none", async () => {
    const wrapper = await mountModal()

    publishSaved(withStones(1, 0))
    await nextTick()

    expect(wrapper.get('[data-testid="run-result-stones"]').text()).toContain(
      "Enhancement Stone ×1"
    )
    expect(wrapper.find('[data-testid="run-result-purity"]').exists()).toBe(false)
  })

  it("shows the Purity Stone count when earned", async () => {
    const wrapper = await mountModal()

    publishSaved(withStones(2, 1))
    await nextTick()

    expect(wrapper.get('[data-testid="run-result-stones"]').text()).toContain(
      "Enhancement Stone ×2"
    )
    expect(wrapper.get('[data-testid="run-result-purity"]').text()).toContain("Purity Stone ×1")
  })

  it("shows no stone row when both are 0", async () => {
    const wrapper = await mountModal()

    publishSaved(withStones(0, 0))
    await nextTick()

    expect(wrapper.find('[data-testid="run-result-stones"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="run-result-purity"]').exists()).toBe(false)
  })

  it("copes with a result stored before 012 that has no materials field", async () => {
    const wrapper = await mountModal()
    const stored = makeDto(withStones(0, 0))
    const { materials: _removed, ...oldLoot } = stored.loot
    published.lastRunResult.value = {
      seq: ++seq,
      phase: "saved",
      kills: 0,
      revealDelayMs: 0,
      result: { ...stored, loot: oldLoot as RunResultDto["loot"] },
    }
    await nextTick()

    expect(wrapper.find('[data-testid="run-result-stones"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="run-result-purity"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="run-result-modal"]').text()).toContain("5Gold")
  })
})

describe("RunResultModal keeps a long loot list on screen", () => {
  const MANY_ITEMS = 20

  const showManyItems = async (): Promise<VueWrapper> => {
    const wrapper = await mountModal(document.body)
    publishSaved({
      loot: { items: makeItems(MANY_ITEMS), gold: 0, diamonds: 0, materials: {} },
    })
    await nextTick()
    return wrapper
  }

  it("scrolls the items grid inside a capped height", async () => {
    const wrapper = await showManyItems()
    const itemsGrid = wrapper.get('[data-testid="run-result-items"]').element
    const gridStyle = window.getComputedStyle(itemsGrid)

    expect(itemsGrid.children).toHaveLength(MANY_ITEMS)
    expect(gridStyle.overflowY).toBe("auto")
    expect(gridStyle.maxHeight).not.toBe("")
    expect(gridStyle.maxHeight).not.toBe("none")
  })

  it("lets the panel scroll instead of overflowing above the overlay", async () => {
    const wrapper = await showManyItems()
    const panelStyle = window.getComputedStyle(
      wrapper.get('[data-testid="run-result-modal"]').element.firstElementChild as Element
    )

    expect(panelStyle.margin).toBe("auto")
  })
})

// feature 017: US5 death (T027, R13, R19.11; FR-029-FR-031). After a death the result is reported
// at once but the screen waits `revealDelayMs` (1500 ms) so the hero's fall is visible. Quitting
// and victory carry 0 and show the screen at once, as before.
describe("RunResultModal reveal delay (feature 017)", () => {
  const MODAL = '[data-testid="run-result-modal"]'

  const publishDeath = (revealDelayMs: number, phase: "saving" | "saved" = "saving"): number => {
    const next: RunSyncResult = {
      seq: ++seq,
      phase,
      kills: 3,
      revealDelayMs,
      result: phase === "saved" ? makeDto() : null,
    }
    published.lastRunResult.value = next
    return next.seq
  }

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("is absent at 999 ms and present at 1000 ms with a delay of 1000 ms", async () => {
    const wrapper = await mountModal()
    publishDeath(1000)
    await nextTick()
    expect(wrapper.find(MODAL).exists()).toBe(false)

    vi.advanceTimersByTime(999)
    await nextTick()
    expect(wrapper.find(MODAL).exists()).toBe(false)

    vi.advanceTimersByTime(1)
    await nextTick()
    expect(wrapper.find(MODAL).exists()).toBe(true)
  })

  it("shows at once with a delay of 0 (quit and victory)", async () => {
    const wrapper = await mountModal()
    publishDeath(0)
    await nextTick()

    expect(wrapper.find(MODAL).exists()).toBe(true)
  })

  it("restarts the delay for a result with a new seq", async () => {
    const wrapper = await mountModal()
    publishDeath(1000)
    await nextTick()
    vi.advanceTimersByTime(600)

    publishDeath(1000)
    await nextTick()
    vi.advanceTimersByTime(600)
    await nextTick()
    expect(wrapper.find(MODAL).exists()).toBe(false)

    vi.advanceTimersByTime(400)
    await nextTick()
    expect(wrapper.find(MODAL).exists()).toBe(true)
  })

  it("does not restart the delay when saving turns into saved (same seq)", async () => {
    const wrapper = await mountModal()
    const resultSeq = publishDeath(1000)
    await nextTick()
    vi.advanceTimersByTime(600)

    published.lastRunResult.value = {
      seq: resultSeq,
      phase: "saved",
      kills: 3,
      revealDelayMs: 1000,
      result: makeDto(),
    }
    await nextTick()
    expect(wrapper.find(MODAL).exists()).toBe(false)

    vi.advanceTimersByTime(400)
    await nextTick()
    expect(wrapper.find(MODAL).exists()).toBe(true)
    expect(wrapper.get(MODAL).text()).not.toContain("Saving your results")
  })

  it("shows the saved numbers, not the saving text, when the report came back inside the delay", async () => {
    const wrapper = await mountModal()
    const resultSeq = publishDeath(1500)
    await nextTick()
    vi.advanceTimersByTime(200)
    published.lastRunResult.value = {
      seq: resultSeq,
      phase: "saved",
      kills: 3,
      revealDelayMs: 1500,
      result: makeDto({ loot: { items: [], gold: 8, diamonds: 0, materials: {} } }),
    }
    await nextTick()

    vi.advanceTimersByTime(1300)
    await nextTick()

    expect(wrapper.get(MODAL).text()).toContain("8Gold")
  })

  it("clears the timer when it unmounts, so nothing runs after", async () => {
    const wrapper = await mountModal()
    publishDeath(1000)
    await nextTick()
    expect(vi.getTimerCount()).toBeGreaterThan(0)

    wrapper.unmount()
    mountedWrapper = null

    expect(vi.getTimerCount()).toBe(0)
  })
})

// Feature 033 T006 (FR-004–FR-006, contract C3): the header follows the server's outcome; the saving
// phase shows a neutral badge whatever the device reported.
describe("RunResultModal header (feature 033)", () => {
  const badgeOf = (wrapper: VueWrapper) => wrapper.get('[data-testid="run-result-badge"]')

  it("shows a neutral '⏳ SAVING' badge and no title while saving", async () => {
    const wrapper = await mountModal()
    publishPhase("saving")
    await nextTick()

    expect(badgeOf(wrapper).text()).toBe("⏳ SAVING")
    expect(badgeOf(wrapper).attributes("data-tone")).toBe("saving")
    const text = wrapper.get('[data-testid="run-result-modal"]').text()
    expect(text).not.toContain("VICTORY")
    expect(text).not.toContain("RUN ENDED")
    expect(wrapper.find("h2").exists()).toBe(false)
    expect(wrapper.find('[data-testid="run-result-saving"]').exists()).toBe(true)
  })

  it.each([
    ["victory", "★ VICTORY!", "Stage Cleared", "victory"],
    ["death", "☠ RUN ENDED", "Battle Report", "defeat"],
    ["surrender", "🏳 SURRENDERED", "Battle Report", "surrender"],
  ] as const)(
    "shows the %s header of the server's outcome",
    async (outcome, badge, title, tone) => {
      const wrapper = await mountModal()
      publishSaved({ outcome })
      await nextTick()

      expect(badgeOf(wrapper).text()).toBe(badge)
      expect(badgeOf(wrapper).attributes("data-tone")).toBe(tone)
      expect(wrapper.get('[data-testid="run-result-title"]').text()).toBe(title)
    }
  )

  it("shows a refused victory as a death, with the 'couldn't be fully verified' line", async () => {
    const wrapper = await mountModal()
    // The device reported a victory; the server refuses it.
    publishPhase("saving")
    await nextTick()
    expect(badgeOf(wrapper).text()).toBe("⏳ SAVING")

    published.lastRunResult.value = {
      seq,
      phase: "saved",
      kills: 5,
      revealDelayMs: 0,
      result: makeDto({ outcome: "death", capped: true }),
    }
    await nextTick()

    expect(badgeOf(wrapper).text()).toBe("☠ RUN ENDED")
    expect(wrapper.get('[data-testid="run-result-title"]').text()).toBe("Battle Report")
    expect(wrapper.get('[data-testid="run-result-capped"]').text()).toContain(
      "couldn't be fully verified"
    )
  })

  it("updates the open panel in place when saving becomes saved", async () => {
    const wrapper = await mountModal()
    publishPhase("saving")
    await nextTick()
    const panel = wrapper.get('[data-testid="run-result-modal"]').element

    published.lastRunResult.value = {
      seq,
      phase: "saved",
      kills: 0,
      revealDelayMs: 0,
      result: makeDto({ outcome: "surrender" }),
    }
    await nextTick()

    expect(wrapper.get('[data-testid="run-result-modal"]').element).toBe(panel)
    expect(badgeOf(wrapper).text()).toBe("🏳 SURRENDERED")
  })
})
