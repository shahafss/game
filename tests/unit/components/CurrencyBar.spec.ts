import { beforeEach, describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import { applyServerState, clearState } from "@/composables/useGameState"
import { buildPlayerStateDto } from "../../helpers/playerStateFixture"
import { CurrencyBar } from "@/components/meta/CurrencyBar"
import { itemIconUrl } from "@/assets/items"
import { currencyArtKey } from "@/itemArt/art"

// Feature 007 T077: the gold and diamond pills are always visible, including at 0.
// Feature 042 (research R8, FR-018/FR-019): the "G"/"D" letters in pills became the gold and diamond
// pictures next to plain counts, so the old letter and pill expectations were rewritten.
// Feature 012 T006 (FR-012, US2 AC4): the scroll pill is gone; scrolls live in the inventory.

beforeEach(() => {
  clearState()
})

describe("CurrencyBar", () => {
  it("shows both pills with 0 when the player has no gold or diamonds", () => {
    applyServerState(buildPlayerStateDto({ gold: 0, diamonds: 0 }))
    const bar = mount(CurrencyBar)

    expect(bar.find('[data-testid="currency-gold"]').text()).toBe("0")
    expect(bar.find('[data-testid="currency-diamonds"]').text()).toBe("0")
  })

  it("draws the gold and diamond pictures, with no letter labels", () => {
    applyServerState(buildPlayerStateDto({ gold: 3, diamonds: 4 }))
    const bar = mount(CurrencyBar)

    const goldImage = bar.find('[data-testid="currency-gold"] img')
    const diamondImage = bar.find('[data-testid="currency-diamonds"] img')
    expect(goldImage.attributes("alt")).toBe("Gold")
    expect(goldImage.attributes("src")).toBe(itemIconUrl(currencyArtKey("gold")))
    expect(diamondImage.attributes("alt")).toBe("Diamonds")
    expect(diamondImage.attributes("src")).toBe(itemIconUrl(currencyArtKey("diamonds")))
    expect(bar.findAll("img")).toHaveLength(2)
    // FR-018: the icon comes before the count in each row
    for (const testId of ["currency-gold", "currency-diamonds"]) {
      expect(bar.find(`[data-testid="${testId}"]`).element.firstElementChild?.tagName).toBe("IMG")
    }
    expect(bar.find('[data-testid="currency-gold"]').text()).toBe("3")
    expect(bar.find('[data-testid="currency-diamonds"]').text()).toBe("4")
    expect(bar.text()).not.toMatch(/[GD]/)
  })

  it.each([
    [0, "0"],
    [1234, (1234).toLocaleString()],
    [12345, "12.3K"],
  ])("formats %i as %s", (amount, expected) => {
    applyServerState(buildPlayerStateDto({ gold: amount, diamonds: amount }))
    const bar = mount(CurrencyBar)

    expect(bar.find('[data-testid="currency-gold"]').text()).toBe(expected)
    expect(bar.find('[data-testid="currency-diamonds"]').text()).toBe(expected)
  })

  it("draws the counts without a pill: no border, background or radius", () => {
    const bar = mount(CurrencyBar, { attachTo: document.body })

    for (const testId of ["currency-gold", "currency-diamonds"]) {
      const style = getComputedStyle(bar.find(`[data-testid="${testId}"]`).element)
      expect(style.borderTopWidth === "" || parseFloat(style.borderTopWidth) === 0).toBe(true)
      expect(["", "transparent", "rgba(0, 0, 0, 0)"]).toContain(style.backgroundColor)
      expect(style.borderRadius === "" || parseFloat(style.borderRadius) === 0).toBe(true)
      expect(["", "none"]).toContain(style.boxShadow)
    }
    bar.unmount()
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
