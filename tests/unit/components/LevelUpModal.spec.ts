import { afterEach, describe, expect, it, vi } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { nextTick } from "vue"
import { LevelUpModal, LEVEL_UP_FLASH_MS } from "@/components/game/LevelUpModal"
import { phaserBridge } from "@/game/PhaserBridge"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import { SKILL_CATALOG } from "@/data/skills.catalog"
import { toSkillCardId } from "@/types/ids"
import type { SkillCard } from "@/types/skills"

// Feature 015 T028 (FR-030): the cards appear after a short entrance delay, so the XP bar flash
// is seen first and a stray tap cannot pick a card.

let mountedWrapper: VueWrapper | null = null

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  vi.useRealTimers()
})

const offerCards = async () => {
  const cards: SkillCard[] = SKILL_CATALOG.slice(0, 3).map((definition) => ({
    ...definition,
    id: toSkillCardId(definition.cardKey),
    level: 1,
    isMega: false,
  }))
  phaserBridge.emit("run:levelup-offer", { cards })
  await nextTick()
  return cards
}

describe("LevelUpModal entrance delay", () => {
  it("waits 250 ms before the cards can be used", async () => {
    expect(LEVEL_UP_FLASH_MS).toBe(250)
    vi.useFakeTimers()
    mountedWrapper = mount(LevelUpModal)
    const selectSpy = spyOnBridge("cmd:select-levelup-card")
    const cards = await offerCards()
    const cardSelector = `[data-testid="levelup-card-${cards[0].cardKey}"]`

    vi.advanceTimersByTime(LEVEL_UP_FLASH_MS - 1)
    await nextTick()
    expect(mountedWrapper.find(cardSelector).exists()).toBe(false)
    expect(selectSpy).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    await nextTick()
    const card = mountedWrapper.get(cardSelector)
    await card.trigger("click")

    expect(selectSpy).toHaveBeenCalledWith({ cardKey: cards[0].cardKey })
  })

  it("restarts the delay for a newer offer and leaves no timer behind on unmount", async () => {
    vi.useFakeTimers()
    mountedWrapper = mount(LevelUpModal)
    await offerCards()
    vi.advanceTimersByTime(100)
    await offerCards()
    vi.advanceTimersByTime(LEVEL_UP_FLASH_MS - 1)
    await nextTick()
    expect(mountedWrapper.find('[data-testid="levelup-modal"]').exists()).toBe(false)

    mountedWrapper.unmount()
    mountedWrapper = null
    expect(vi.getTimerCount()).toBe(0)
  })
})
