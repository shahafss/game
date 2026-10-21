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

const published = vi.hoisted(() => ({ lastRunResult: null as unknown as Ref<RunSyncResult | null> }))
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
  survivedWaves: 3,
  heroXp: 0,
  killGold: 0,
  passivePointsEarned: 0,
  levelBefore: 1,
  levelAfter: 1,
  newlyUnlockedStageIds: [],
  loot: { items: [], gold: 0, diamonds: 0, rareScrolls: 0, enhancementStones: 0, purityStones: 0 },
  capped: false,
  ...overrides,
})

const publishSaved = (
  overrides: Partial<RunResultDto> = {},
  victory = false
): RunSyncResult => {
  const next: RunSyncResult = {
    seq: ++seq,
    phase: "saved",
    victory,
    result: makeDto(overrides),
  }
  published.lastRunResult.value = next
  return next
}

const publishPhase = (phase: "saving" | "unavailable", victory = false): void => {
  published.lastRunResult.value = { seq: ++seq, phase, victory, result: null }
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
    publishPhase("saving", true)
    await nextTick()

    published.lastRunResult.value = {
      seq,
      phase: "saved",
      victory: true,
      result: makeDto({ survivedWaves: 9, loot: { items: [], gold: 12, diamonds: 1, rareScrolls: 0, enhancementStones: 0, purityStones: 0 } }),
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
  it("shows the waves the server counted", async () => {
    const wrapper = await mountModal()

    publishSaved({ survivedWaves: 7 })
    await nextTick()

    expect(wrapper.text()).toContain("Waves Survived7")
  })

  it("shows the loot gold plus the kill gold as the run's gold, with the skill points", async () => {
    const wrapper = await mountModal()

    publishSaved({ killGold: 40, passivePointsEarned: 2, loot: { items: [], gold: 60, diamonds: 3, rareScrolls: 0, enhancementStones: 0, purityStones: 0 } })
    await nextTick()

    const text = wrapper.get('[data-testid="run-result-modal"]').text()
    expect(text).toContain("100Gold")
    expect(text).toContain("3Diamonds")
    expect(text).toContain("+2")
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

    publishSaved({ newlyUnlockedStageIds: [STAGES[1].id] }, true)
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

    publishSaved({ killGold: 40, loot: { items: makeItems(2), gold: 60, diamonds: 3, rareScrolls: 0, enhancementStones: 0, purityStones: 0 } })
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

    publishSaved({ loot: { items, gold: 250, diamonds: 4, rareScrolls: 0, enhancementStones: 0, purityStones: 0 } }, true)
    await nextTick()

    const text = wrapper.get('[data-testid="run-result-modal"]').text()
    expect(text).toContain("250Gold")
    expect(text).toContain("4Diamonds")
    const grid = wrapper.get('[data-testid="run-result-items"]').element
    expect(grid.children).toHaveLength(3)
    expect(text).toContain("Epic")
  })

  it("shows no item grid when the run collected no items", async () => {
    const wrapper = await mountModal()

    publishSaved({ loot: { items: [], gold: 5, diamonds: 0, rareScrolls: 0, enhancementStones: 0, purityStones: 0 } })
    await nextTick()

    expect(wrapper.find('[data-testid="run-result-items"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="run-result-modal"]').text()).toContain("5Gold")
  })
})

// Feature 010 T009: the run's rare scrolls are listed with the other currencies, only when there are some.
describe("RunResultModal shows the rare scrolls", () => {
  it("shows the scroll count with its label", async () => {
    const wrapper = await mountModal()

    publishSaved({ loot: { items: [], gold: 5, diamonds: 0, rareScrolls: 2, enhancementStones: 0, purityStones: 0 } })
    await nextTick()

    const row = wrapper.get('[data-testid="result-rare-scrolls"]')
    expect(row.text()).toContain("2")
    expect(row.text()).toContain("Rare Scrolls")
  })

  it("shows no scroll row with 0 scrolls", async () => {
    const wrapper = await mountModal()

    publishSaved({ loot: { items: [], gold: 5, diamonds: 0, rareScrolls: 0, enhancementStones: 0, purityStones: 0 } })
    await nextTick()

    expect(wrapper.find('[data-testid="result-rare-scrolls"]').exists()).toBe(false)
  })

  it("copes with a result stored before 010 that has no rareScrolls field", async () => {
    const wrapper = await mountModal()
    const stored = makeDto({ loot: { items: [], gold: 5, diamonds: 0, rareScrolls: 0, enhancementStones: 0, purityStones: 0 } })
    const { rareScrolls: _removed, ...oldLoot } = stored.loot
    published.lastRunResult.value = {
      seq: ++seq,
      phase: "saved",
      victory: false,
      result: { ...stored, loot: oldLoot as RunResultDto["loot"] },
    }
    await nextTick()

    expect(wrapper.find('[data-testid="result-rare-scrolls"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="run-result-modal"]').text()).toContain("5Gold")
  })
})

// Feature 011 T018 (FR-015): the run's stones are listed with the other loot, only when earned.
describe("RunResultModal shows the stones", () => {
  const withStones = (enhancementStones: number, purityStones: number) => ({
    loot: { items: [], gold: 5, diamonds: 0, rareScrolls: 0, enhancementStones, purityStones },
  })

  it("shows the Enhancement Stone count and no Purity row when there is none", async () => {
    const wrapper = await mountModal()

    publishSaved(withStones(1, 0))
    await nextTick()

    expect(wrapper.get('[data-testid="run-result-stones"]').text()).toContain("Enhancement Stone ×1")
    expect(wrapper.find('[data-testid="run-result-purity"]').exists()).toBe(false)
  })

  it("shows the Purity Stone count when earned", async () => {
    const wrapper = await mountModal()

    publishSaved(withStones(2, 1))
    await nextTick()

    expect(wrapper.get('[data-testid="run-result-stones"]').text()).toContain("Enhancement Stone ×2")
    expect(wrapper.get('[data-testid="run-result-purity"]').text()).toContain("Purity Stone ×1")
  })

  it("shows no stone row when both are 0", async () => {
    const wrapper = await mountModal()

    publishSaved(withStones(0, 0))
    await nextTick()

    expect(wrapper.find('[data-testid="run-result-stones"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="run-result-purity"]').exists()).toBe(false)
  })

  it("copes with a result stored before 011 that has no stone fields", async () => {
    const wrapper = await mountModal()
    const stored = makeDto(withStones(0, 0))
    const { enhancementStones: _stones, purityStones: _purity, ...oldLoot } = stored.loot
    published.lastRunResult.value = {
      seq: ++seq,
      phase: "saved",
      victory: false,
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
    publishSaved({ loot: { items: makeItems(MANY_ITEMS), gold: 0, diamonds: 0, rareScrolls: 0, enhancementStones: 0, purityStones: 0 } }, true)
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
