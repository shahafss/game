import { beforeEach, describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import { applyServerState, clearState } from "@/composables/useGameState"
import { buildPlayerStateDto } from "../../helpers/playerStateFixture"
import { CurrencyBar } from "@/components/meta/CurrencyBar"

// Feature 007 T077: the gold and diamond pills are always visible, including at 0.

beforeEach(() => {
  clearState()
})

describe("CurrencyBar", () => {
  // Feature 010 T004 adds a third pill (rare scrolls), so three values read 0 instead of two.
  it("shows every pill with 0 when the player has no gold, diamonds or scrolls", () => {
    applyServerState(buildPlayerStateDto({ gold: 0, diamonds: 0, rareScrolls: 0 }))
    const bar = mount(CurrencyBar)

    expect(bar.text()).toContain("G")
    expect(bar.text()).toContain("D")
    expect(bar.findAll("span").filter((node) => node.text() === "0")).toHaveLength(3)
  })

  it("shows the rare scroll balance next to gold and diamonds", () => {
    applyServerState(buildPlayerStateDto({ gold: 5, diamonds: 6, rareScrolls: 9 }))
    const bar = mount(CurrencyBar)

    expect(bar.get('[data-testid="currency-rare-scrolls"]').text()).toContain("9")
  })

  it("shows the balances when the player has some", () => {
    applyServerState(buildPlayerStateDto({ gold: 1234, diamonds: 7 }))
    const bar = mount(CurrencyBar)

    expect(bar.text()).toContain((1234).toLocaleString())
    expect(bar.text()).toContain("7")
  })
})
