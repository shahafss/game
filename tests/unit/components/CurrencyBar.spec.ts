import { beforeEach, describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import { applyServerState, clearState } from "@/composables/useGameState"
import { buildPlayerStateDto } from "../../helpers/playerStateFixture"
import { CurrencyBar } from "@/components/meta/CurrencyBar"

// Feature 007 T077: the gold and diamond pills are always visible, including at 0.
// Feature 012 T006 (FR-012, US2 AC4): the scroll pill is gone; scrolls live in the inventory.

beforeEach(() => {
  clearState()
})

describe("CurrencyBar", () => {
  it("shows both pills with 0 when the player has no gold or diamonds", () => {
    applyServerState(buildPlayerStateDto({ gold: 0, diamonds: 0 }))
    const bar = mount(CurrencyBar)

    expect(bar.text()).toContain("G")
    expect(bar.text()).toContain("D")
    expect(bar.findAll("span").filter((node) => node.text() === "0")).toHaveLength(2)
  })

  it("has no scroll pill, even when the player owns scrolls", () => {
    applyServerState(
      buildPlayerStateDto({ gold: 5, diamonds: 6, materials: { scroll_low: 9, scroll_high: 2 } })
    )
    const bar = mount(CurrencyBar)

    expect(bar.find('[data-testid="currency-rare-scrolls"]').exists()).toBe(false)
    expect(bar.text()).not.toContain("📜")
  })

  it("shows the balances when the player has some", () => {
    applyServerState(buildPlayerStateDto({ gold: 1234, diamonds: 7 }))
    const bar = mount(CurrencyBar)

    expect(bar.text()).toContain((1234).toLocaleString())
    expect(bar.text()).toContain("7")
  })
})
