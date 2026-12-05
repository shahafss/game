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
      h("div", { "data-testid": "view-root", "data-view": name }, [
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
// FR-017 rename (feature 011 T003): EnhancementView -> BlacksmithView, CharacterUpgradesView ->
// SkillTreeView, tab id "upgrades" -> "skills".
vi.mock("@/components/meta/BlacksmithView", () => ({
  BlacksmithView: overlayView("BlacksmithViewStub"),
}))
vi.mock("@/components/meta/SkillTreeView", () => ({
  SkillTreeView: overlayView("SkillTreeViewStub"),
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

describe("NavigationShell tabs (FR-017)", () => {
  let wrapper: VueWrapper | null = null

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    useRunSession().resetRunState()
  })

  it("labels the star tab Skills, not Upgrades, and opens the skill tree with the id skills", async () => {
    const { NavigationShell } = await import("@/components/meta/NavigationShell")
    wrapper = mount(NavigationShell, { attachTo: document.body })

    const starTab = wrapper.findAll("nav button").find((button) => button.text().includes("⭐"))
    expect(starTab).toBeDefined()
    expect(starTab?.text()).toContain("Skills")
    expect(starTab?.text()).not.toContain("Upgrades")

    await starTab?.trigger("click")
    expect(useRunSession().activeTab.value).toBe("skills")
    expect(wrapper.find('[data-testid="view-root"]').attributes("data-view")).toBe(
      "SkillTreeViewStub"
    )
  })

  // Feature 042 (research R7, FR-016): order and labels, ids and the default tab.
  it("lists the tabs Blacksmith, Character, Battle, Skills, Shop left to right with test ids", async () => {
    const { NavigationShell } = await import("@/components/meta/NavigationShell")
    wrapper = mount(NavigationShell)

    const buttons = wrapper.findAll("nav button")
    expect(buttons.map((button) => button.text())).toEqual([
      expect.stringContaining("Blacksmith"),
      expect.stringContaining("Character"),
      expect.stringContaining("Battle"),
      expect.stringContaining("Skills"),
      expect.stringContaining("Shop"),
    ])
    expect(buttons.map((button) => button.attributes("data-testid"))).toEqual([
      "tab-blacksmith",
      "tab-character",
      "tab-battle",
      "tab-skills",
      "tab-shop",
    ])
  })

  it("shows the same screen as before behind each tab", async () => {
    const { NavigationShell } = await import("@/components/meta/NavigationShell")
    wrapper = mount(NavigationShell)

    const expected: Record<string, string> = {
      battle: "HomeViewStub",
      character: "CharacterViewStub",
      shop: "ShopViewStub",
      blacksmith: "BlacksmithViewStub",
      skills: "SkillTreeViewStub",
    }
    for (const [tab, view] of Object.entries(expected)) {
      await wrapper.find(`[data-testid="tab-${tab}"]`).trigger("click")
      expect(wrapper.find('[data-testid="view-root"]').attributes("data-view")).toBe(view)
    }
  })

  it("starts on the Battle tab", async () => {
    const { NavigationShell } = await import("@/components/meta/NavigationShell")
    wrapper = mount(NavigationShell)

    expect(useRunSession().activeTab.value).toBe("battle")
    expect(wrapper.find('[data-testid="view-root"]').attributes("data-view")).toBe("HomeViewStub")
  })

  it("renders the Blacksmith tab with BlacksmithView", async () => {
    const { NavigationShell } = await import("@/components/meta/NavigationShell")
    useRunSession().setActiveTab("blacksmith")
    wrapper = mount(NavigationShell, { attachTo: document.body })

    expect(wrapper.find('[data-testid="view-root"]').attributes("data-view")).toBe(
      "BlacksmithViewStub"
    )
  })
})

describe("NavigationShell overlay stacking", () => {
  let wrapper: VueWrapper | null = null

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    useRunSession().resetRunState()
  })

  // A view's fixed overlay must paint above the tab bar and currency bar, so nothing between
  // it and the shell root may start a stacking context (the shell root itself is isolated).
  // Feature 042 (research R7): the tab id "home" became "battle".
  it.each(["battle", "character", "shop", "blacksmith", "skills"] as const)(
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
