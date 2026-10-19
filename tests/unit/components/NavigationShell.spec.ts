import { describe, it, expect, afterEach, vi } from "vitest"
import { defineComponent, h } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { useRunSession } from "@/composables/useRunSession"
import { zIndex } from "@/styles/tokens"

// Every view stands in for the real one and renders a fixed overlay, like the modals,
// tooltips and bubbles the real views open (TransferConfirmModal, ResumeRunModal,
// RunActiveElsewhereDialog, ItemTooltip, the locked-item bubble).
const overlayView = (name: string) =>
  defineComponent({
    name,
    setup: () => () =>
      h("div", { "data-testid": "view-root" }, [
        h("div", {
          "data-testid": "view-overlay",
          style: { position: "fixed", inset: "0", zIndex: String(zIndex.modal) },
        }),
      ]),
  })

vi.mock("@/components/meta/HomeView", () => ({ HomeView: overlayView("HomeViewStub") }))
vi.mock("@/components/meta/CharacterView", () => ({
  CharacterView: overlayView("CharacterViewStub"),
}))
vi.mock("@/components/meta/ShopView", () => ({ ShopView: overlayView("ShopViewStub") }))
vi.mock("@/components/meta/EnhancementView", () => ({
  EnhancementView: overlayView("EnhancementViewStub"),
}))
vi.mock("@/components/meta/CharacterUpgradesView", () => ({
  CharacterUpgradesView: overlayView("CharacterUpgradesViewStub"),
}))
vi.mock("@/components/meta/CurrencyBar", () => ({
  CurrencyBar: defineComponent({ name: "CurrencyBarStub", setup: () => () => h("div") }),
}))
vi.mock("@/components/meta/HeroEnvironment", () => ({
  HeroEnvironment: defineComponent({ name: "HeroEnvironmentStub", setup: () => () => h("div") }),
}))

/** True when the element starts a stacking context that would trap its fixed descendants. */
const formsStackingContext = (element: Element): boolean => {
  const style = getComputedStyle(element)
  const hasZIndex = style.zIndex !== "" && style.zIndex !== "auto"
  const isPositioned = style.position !== "" && style.position !== "static"
  const isFlexItem = getComputedStyle(element.parentElement as Element).display === "flex"
  return (
    (hasZIndex && (isPositioned || isFlexItem)) ||
    (style.transform !== "" && style.transform !== "none") ||
    style.isolation === "isolate"
  )
}

describe("NavigationShell overlay stacking", () => {
  let wrapper: VueWrapper | null = null

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    useRunSession().resetRunState()
  })

  // A view's fixed overlay must paint above the tab bar and currency bar, so nothing between
  // it and the shell root may start a stacking context (the shell root itself is isolated).
  it.each(["home", "character", "shop", "blacksmith", "upgrades"] as const)(
    "lets a fixed overlay in the %s view stack against the tab bar, not under it",
    async (tab) => {
      const { NavigationShell } = await import("@/components/meta/NavigationShell")
      useRunSession().setActiveTab(tab)
      wrapper = mount(NavigationShell, { attachTo: document.body })

      const shellRoot = wrapper.element
      const overlay = shellRoot.querySelector('[data-testid="view-overlay"]')
      expect(overlay).not.toBeNull()

      const trappingAncestors: Element[] = []
      for (
        let ancestor = (overlay as Element).parentElement;
        ancestor !== null && ancestor !== shellRoot;
        ancestor = ancestor.parentElement
      ) {
        if (formsStackingContext(ancestor)) trappingAncestors.push(ancestor)
      }
      expect(trappingAncestors).toEqual([])
    }
  )

  it("keeps the tab bar and currency bar below modal overlays", async () => {
    const { NavigationShell } = await import("@/components/meta/NavigationShell")
    wrapper = mount(NavigationShell, { attachTo: document.body })

    const tabBar = wrapper.element.querySelector("nav") as Element
    const currencyBarWrap = wrapper.element.firstElementChild?.nextElementSibling
      ?.nextElementSibling as Element
    expect(Number(getComputedStyle(tabBar).zIndex)).toBeLessThan(zIndex.modal)
    expect(Number(getComputedStyle(currencyBarWrap).zIndex)).toBeLessThan(zIndex.modal)
  })
})
