import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { ShopView } from "@/components/meta/ShopView"
import { resetPlayerState } from "../../helpers/playerStateFixture"

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  resetPlayerState()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

// Feature 035 (FR-011): the Shop says what it will sell, without a milestone name.
describe("ShopView", () => {
  it("says it is coming soon and names what will be sold", () => {
    mountedWrapper = mount(ShopView)
    const text = mountedWrapper.text()

    expect(text).toContain("Coming soon")
    expect(text).toContain("Cosmetics and extra inventory space will be sold here.")
  })

  it("does not mention a milestone or promise gold and diamonds purchases", () => {
    mountedWrapper = mount(ShopView)
    const text = mountedWrapper.text()

    expect(text).not.toContain("M11")
    expect(text).not.toContain("Gold and Diamonds")
    expect(text).not.toContain("hard-earned")
    expect(text).not.toContain("open chests")
  })
})
