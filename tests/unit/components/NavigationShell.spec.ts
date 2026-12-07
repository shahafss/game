import { describe, it, expect, afterEach, vi } from "vitest"
import { defineComponent, h, nextTick } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { applyServerState, clearState } from "@/composables/useGameState"
import { useRunSession } from "@/composables/useRunSession"
import { zIndex } from "@/styles/tokens"
import { buildPlayerStateDto } from "../../helpers/playerStateFixture"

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

// Feature 044 T015: the shell asks for a pending tutorial save to be sent whenever it mounts.
// Revision 1 (T028, U9): it also opens a lobby visit on mount and closes it on unmount.
vi.mock("@/composables/useTutorial", async (importOriginal) => {
  const actual: Record<string, unknown> = await importOriginal()
  const flushTutorialSave = actual.flushTutorialSave as () => void
  const beginLobbyVisit = actual.beginLobbyVisit as () => void
  const endLobbyVisit = actual.endLobbyVisit as () => void
  return {
    ...actual,
    flushTutorialSave: vi.fn(flushTutorialSave),
    beginLobbyVisit: vi.fn(beginLobbyVisit),
    endLobbyVisit: vi.fn(endLobbyVisit),
  }
})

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

  it("flushes a pending tutorial save on every mount, also with no guide on screen", async () => {
    const { flushTutorialSave } = await import("@/composables/useTutorial")
    const { NavigationShell } = await import("@/components/meta/NavigationShell")
    vi.mocked(flushTutorialSave).mockClear()

    wrapper = mount(NavigationShell, { attachTo: document.body })
    expect(flushTutorialSave).toHaveBeenCalledTimes(1)
    wrapper.unmount()
    wrapper = mount(NavigationShell, { attachTo: document.body })
    expect(flushTutorialSave).toHaveBeenCalledTimes(2)
  })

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

// Feature 044 T009 (contracts/tutorial-ui.md U1): the guide's overlay is the shell's last child.
describe("NavigationShell tutorial overlay", () => {
  let wrapper: VueWrapper | null = null

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    clearState()
    useRunSession().resetRunState()
  })

  it("renders the overlay after the tab bar for a new account", async () => {
    const { NavigationShell } = await import("@/components/meta/NavigationShell")
    applyServerState(buildPlayerStateDto({ tutorialStep: "notStarted" }))
    wrapper = mount(NavigationShell, { attachTo: document.body })
    await nextTick()

    const overlay = wrapper.get('[data-testid="tutorial-overlay"]').element
    expect(wrapper.element.lastElementChild).toBe(overlay)
    expect(wrapper.get("nav").element.nextElementSibling).toBe(overlay)
  })

  it("renders no overlay when the tutorial is finished", async () => {
    const { NavigationShell } = await import("@/components/meta/NavigationShell")
    applyServerState(buildPlayerStateDto({ tutorialStep: "finished" }))
    wrapper = mount(NavigationShell, { attachTo: document.body })
    await nextTick()

    expect(wrapper.find('[data-testid="tutorial-overlay"]').exists()).toBe(false)
  })
})

// Feature 044 T010 (contracts/tutorial-ui.md U4): the currency bar and the tab bar are lit by attribute.
describe("NavigationShell tutorial targets", () => {
  it("carries currencies and tabs exactly once, on the currency bar wrapper and the nav", async () => {
    const { NavigationShell } = await import("@/components/meta/NavigationShell")
    const wrapper = mount(NavigationShell)
    expect(wrapper.findAll('[data-tutorial-target="currencies"]')).toHaveLength(1)
    const tabs = wrapper.findAll('[data-tutorial-target="tabs"]')
    expect(tabs).toHaveLength(1)
    expect(tabs[0].element.tagName).toBe("NAV")
    wrapper.unmount()
  })
})

// Feature 044 T024 (contracts/tutorial-ui.md U4a): the tutorial's markers on the shell.
describe("NavigationShell tutorial markers", () => {
  let markedWrapper: VueWrapper | null = null

  afterEach(() => {
    markedWrapper?.unmount()
    markedWrapper = null
  })

  it("marks the Character, Skills and Blacksmith tab buttons and no other tab", async () => {
    const { NavigationShell } = await import("@/components/meta/NavigationShell")
    markedWrapper = mount(NavigationShell)

    const targetOf = (testId: string) =>
      markedWrapper?.get(`[data-testid="${testId}"]`).attributes("data-tutorial-target")
    expect(targetOf("tab-character")).toBe("tabCharacter")
    expect(targetOf("tab-skills")).toBe("tabSkills")
    expect(targetOf("tab-blacksmith")).toBe("tabBlacksmith")
    expect(targetOf("tab-battle")).toBeUndefined()
    expect(targetOf("tab-shop")).toBeUndefined()
    for (const target of ["tabCharacter", "tabSkills", "tabBlacksmith"]) {
      expect(markedWrapper.findAll(`[data-tutorial-target="${target}"]`)).toHaveLength(1)
    }
  })

  it("marks the view area once and it contains the active view", async () => {
    const { NavigationShell } = await import("@/components/meta/NavigationShell")
    markedWrapper = mount(NavigationShell)

    const viewports = markedWrapper.findAll("[data-tutorial-viewport]")
    expect(viewports).toHaveLength(1)
    const viewport = viewports[0].element
    const viewRoot = viewport.querySelector('[data-testid="view-root"]')
    expect(viewRoot).not.toBeNull()
    expect(viewRoot?.getAttribute("data-view")).toBe("HomeViewStub")
  })
})

// Revision 1, T028 (contracts/tutorial-ui.md U9): a lobby visit is the life of the shell.
describe("NavigationShell lobby visits", () => {
  let visitWrapper: VueWrapper | null = null

  afterEach(() => {
    visitWrapper?.unmount()
    visitWrapper = null
    clearState()
    useRunSession().resetRunState()
  })

  it("begins a visit on mount, after the save flush, and ends it on unmount, once each", async () => {
    const { beginLobbyVisit, endLobbyVisit, flushTutorialSave } = await import(
      "@/composables/useTutorial"
    )
    const { NavigationShell } = await import("@/components/meta/NavigationShell")
    vi.mocked(flushTutorialSave).mockClear()
    vi.mocked(beginLobbyVisit).mockClear()
    vi.mocked(endLobbyVisit).mockClear()

    visitWrapper = mount(NavigationShell, { attachTo: document.body })
    expect(beginLobbyVisit).toHaveBeenCalledTimes(1)
    expect(endLobbyVisit).not.toHaveBeenCalled()
    expect(vi.mocked(flushTutorialSave).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(beginLobbyVisit).mock.invocationCallOrder[0]
    )

    visitWrapper.unmount()
    visitWrapper = null
    expect(endLobbyVisit).toHaveBeenCalledTimes(1)
    expect(beginLobbyVisit).toHaveBeenCalledTimes(1)
  })

  it("opens no side tour with the default fixture (both tours done), even with a point and a material", async () => {
    const { useTutorial } = await import("@/composables/useTutorial")
    const { NavigationShell } = await import("@/components/meta/NavigationShell")
    applyServerState(
      buildPlayerStateDto({
        heroProgression: {
          warrior: { xp: 0, level: 2, passivePoints: 1, highestClearedStage: 0 },
        },
        materials: { scroll_low: 1 },
      })
    )

    visitWrapper = mount(NavigationShell, { attachTo: document.body })
    await nextTick()

    expect(visitWrapper.find('[data-testid="tutorial-overlay"]').exists()).toBe(false)
    expect(useTutorial().phase.value).toBe("none")
  })
})
