import { describe, it, expect, vi, afterEach } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { defineComponent } from "vue"
import { EnhancementView } from "@/components/meta/EnhancementView"

// Heavy children are stubbed. `@/components/shared/Button` is deliberately NOT stubbed:
// the grant labels render inside it.
vi.mock("@/components/meta/InventoryGrid", () => ({
  InventoryGrid: defineComponent({ name: "InventoryGridStub", setup: () => () => null }),
}))
vi.mock("@/components/meta/CurrencyBar", () => ({
  CurrencyBar: defineComponent({ name: "CurrencyBarStub", setup: () => () => null }),
}))
vi.mock("@/components/meta/ItemCard", () => ({
  ItemCard: defineComponent({ name: "ItemCardStub", setup: () => () => null }),
}))
vi.mock("@/components/meta/TransferConfirmModal", () => ({
  TransferConfirmModal: defineComponent({
    name: "TransferConfirmModalStub",
    setup: () => () => null,
  }),
}))

const GRANT_LABELS = ["+ Random Item", "+ 25 Diamonds", "+ 500 Gold"]

let mountedWrapper: VueWrapper | null = null

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  vi.unstubAllEnvs()
})

describe("EnhancementView developer grant buttons", () => {
  it("renders none of the grant buttons when DEV is false (FR-014)", () => {
    vi.stubEnv("DEV", false)
    mountedWrapper = mount(EnhancementView)

    const text = mountedWrapper.text()
    for (const label of GRANT_LABELS) {
      expect(text, label).not.toContain(label)
    }
  })

  it("renders all three grant buttons when DEV is true", () => {
    vi.stubEnv("DEV", true)
    mountedWrapper = mount(EnhancementView)

    const text = mountedWrapper.text()
    for (const label of GRANT_LABELS) {
      expect(text, label).toContain(label)
    }
  })
})
