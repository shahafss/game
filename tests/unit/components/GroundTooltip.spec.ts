import { afterEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { GroundTooltip } from "@/components/game/GroundTooltip"
import { phaserBridge } from "@/game/PhaserBridge"
import { rarityPalette, materialPalette } from "@/styles/tokens"
import type { GroundDropArt } from "@/types/itemArt"

// Feature 025 T022 (FR-017, FR-020-FR-022; contracts/bridge-events.md "Vue side"): the name label.

const LABEL = '[data-testid="ground-tooltip"]'
const RARE_HELM: GroundDropArt = { kind: "item", baseId: "plate_helm", rarity: "rare", level: 0 }

let wrapper: VueWrapper | null = null

/** jsdom has no layout: give the label and its container sizes. */
const stubLayout = (labelWidth: number, labelHeight: number, containerWidth: number) => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(labelWidth)
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(labelHeight)
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(containerWidth)
}

const mountTooltip = () => {
  const updated = vi.fn()
  wrapper = mount(GroundTooltip, { global: { mixins: [{ updated }] } })
  return { updated }
}

const open = async (art: GroundDropArt, x: number, y: number) => {
  phaserBridge.emit("run:ground-tooltip-opened", { art, x, y })
  await nextTick()
  await nextTick()
}

// The colour comes from an emotion class: read its rule from the document head.
const colorOfLabel = (): string | null => {
  const cssText = Array.from(document.querySelectorAll("style"))
    .map((styleElement) => styleElement.textContent ?? "")
    .join("")
  const classNames = (label()?.element as HTMLElement).className.split(" ")
  for (const className of classNames) {
    const match = cssText.match(new RegExp(`\\.${className}\\{(?:[^}]*;)?color:(#[0-9a-fA-F]+)`))
    if (match) return match[1].toLowerCase()
  }
  return null
}
const label = () => wrapper?.find(LABEL)
const transformOf = () => (label()?.element as HTMLElement | undefined)?.style.transform

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.restoreAllMocks()
})

describe("GroundTooltip content", () => {
  it("shows nothing until a tooltip opens", () => {
    mountTooltip()
    expect(label()?.exists()).toBeFalsy()
  })

  it("shows a rare plate helm as 'Plate Helm' in the rare colour", async () => {
    mountTooltip()
    await open(RARE_HELM, 100, 100)
    expect(label()?.text()).toBe("Plate Helm")
    expect(colorOfLabel()).toBe("#5b92c4")
    expect(rarityPalette.rare.fg).toBe("#5b92c4")
  })

  // feature 026 (FR-016): an upgraded drop reads "<name> +N" in the same aura colour.
  it("shows an upgraded rare plate helm as 'Plate Helm +3' in the rare colour", async () => {
    mountTooltip()
    await open({ ...RARE_HELM, level: 3 }, 100, 100)
    expect(label()?.text()).toBe("Plate Helm +3")
    expect(colorOfLabel()).toBe("#5b92c4")
  })

  it("shows a +0 item with no level text", async () => {
    mountTooltip()
    await open(RARE_HELM, 100, 100)
    expect(label()?.text()).toBe("Plate Helm")
  })

  it("shows a medium scroll as 'Medium Upgrade Scroll' in the rare colour", async () => {
    mountTooltip()
    await open({ kind: "material", material: "scroll_medium" }, 100, 100)
    expect(label()?.text()).toBe("Medium Upgrade Scroll")
    expect(colorOfLabel()).toBe("#5b92c4")
  })

  it("shows a common item in the common colour (#b5a992)", async () => {
    mountTooltip()
    await open({ kind: "item", baseId: "plate_helm", rarity: "common", level: 0 }, 100, 100)
    expect(colorOfLabel()).toBe("#b5a992")
  })

  it("shows a gold pile as 'Gold ×184' in gold and a diamond as 'Diamonds ×3' in pink (feature 037)", async () => {
    mountTooltip()
    await open({ kind: "currency", currency: "gold", amount: 184 }, 100, 100)
    expect(label()?.text()).toBe("Gold ×184")
    expect(colorOfLabel()).toBe("#e8c33a")
    await open({ kind: "currency", currency: "diamonds", amount: 3 }, 100, 100)
    expect(label()?.text()).toBe("Diamonds ×3")
    expect(colorOfLabel()).toBe("#e05aa8")
  })

  it("shows a Purity Stone in its lilac (#c4b5fd)", async () => {
    mountTooltip()
    await open({ kind: "material", material: "purity_stone" }, 100, 100)
    expect(colorOfLabel()).toBe("#c4b5fd")
    expect(materialPalette.purity_stone.fg).toBe("#c4b5fd")
  })

  it("shows only the name (no stats) and takes no pointer events", async () => {
    mountTooltip()
    await open(RARE_HELM, 100, 100)
    expect(label()?.element.children).toHaveLength(0)
    expect(label()?.text()).toBe("Plate Helm")
    // Emotion writes the rules into the document head: the label and its root ignore pointers.
    const cssText = Array.from(document.querySelectorAll("style"))
      .map((styleElement) => styleElement.textContent ?? "")
      .join("")
    const rootClass = (wrapper?.element as HTMLElement).className.split(" ")[0]
    const labelClass = (label()?.element as HTMLElement).className.split(" ")[0]
    for (const className of [rootClass, labelClass]) {
      expect(cssText).toMatch(new RegExp(`\\.${className}\\{[^}]*pointer-events:none`))
    }
  })

  it("replaces the label when another drop opens", async () => {
    mountTooltip()
    await open(RARE_HELM, 100, 100)
    await open({ kind: "material", material: "purity_stone" }, 120, 100)
    expect(wrapper?.findAll(LABEL)).toHaveLength(1)
    expect(label()?.text()).toBe("Purity Stone")
  })
})

describe("GroundTooltip placing", () => {
  it("puts the label's bottom centre 22 px above the given point", async () => {
    stubLayout(80, 20, 400)
    mountTooltip()
    await open(RARE_HELM, 200, 150)
    // left = 200 - 80 / 2, bottom at y - 22 (the label is lifted by its own height)
    expect(transformOf()).toBe("translate3d(160px, 128px, 0) translateY(-100%)")
  })

  it("keeps the label 8 px inside the container at the left and right edges", async () => {
    stubLayout(80, 20, 400)
    mountTooltip()
    await open(RARE_HELM, 10, 150)
    expect(transformOf()).toBe("translate3d(8px, 128px, 0) translateY(-100%)")
    await open(RARE_HELM, 395, 150)
    expect(transformOf()).toBe("translate3d(312px, 128px, 0) translateY(-100%)")
  })

  it("flips below the drop near the top edge", async () => {
    stubLayout(80, 20, 400)
    mountTooltip()
    await open(RARE_HELM, 200, 20)
    expect(transformOf()).toBe("translate3d(160px, 42px, 0)")
  })

  it("moved writes the transform without re-rendering", async () => {
    stubLayout(80, 20, 400)
    const { updated } = mountTooltip()
    await open(RARE_HELM, 200, 150)
    const updatesBefore = updated.mock.calls.length
    const element = label()?.element

    phaserBridge.emit("run:ground-tooltip-moved", { x: 230, y: 160 })
    await nextTick()

    expect(transformOf()).toBe("translate3d(190px, 138px, 0) translateY(-100%)")
    expect(updated.mock.calls.length).toBe(updatesBefore)
    expect(label()?.element).toBe(element)
  })

  it("applies the clamp and the flip to moved as well", async () => {
    stubLayout(80, 20, 400)
    mountTooltip()
    await open(RARE_HELM, 200, 150)

    phaserBridge.emit("run:ground-tooltip-moved", { x: 5, y: 10 })

    expect(transformOf()).toBe("translate3d(8px, 32px, 0)")
  })

  it("ignores moved while nothing is open", async () => {
    mountTooltip()
    phaserBridge.emit("run:ground-tooltip-moved", { x: 5, y: 10 })
    await nextTick()
    expect(label()?.exists()).toBeFalsy()
  })
})

describe("GroundTooltip hiding and cleanup", () => {
  it.each([
    ["run:ground-tooltip-closed", {}],
    ["run:paused", {}],
    ["run:levelup-offer", { cards: [], build: { actives: [], passives: [] } }],
    // Feature 028 T024: the skill chest screen hides it too.
    ["run:skill-chest-opened", { upgrades: [], build: { actives: [], passives: [] } }],
    [
      "run:ended",
      {
        stageTimeMs: 0,
        bossesKilled: 0,
        kills: 0,
        outcome: "death",
        stageId: null,
        killGold: 0,
        rewards: { currency: { gold: 0, diamonds: 0 }, items: [], xp: 0 },
        deathAnimMs: 0,
      },
    ],
  ] as const)("hides on %s", async (event, payload) => {
    mountTooltip()
    await open(RARE_HELM, 100, 100)
    expect(label()?.exists()).toBe(true)

    phaserBridge.emit(event as "run:paused", payload as Record<string, never>)
    await nextTick()

    expect(label()?.exists()).toBeFalsy()
  })

  it("subscribes to seven events and removes every handler on unmount", () => {
    const originalOn = phaserBridge.on.bind(phaserBridge)
    const subscribed: string[] = []
    const unsubscribers: Array<ReturnType<typeof vi.fn>> = []
    vi.spyOn(phaserBridge, "on").mockImplementation(((event: string, handler: never) => {
      subscribed.push(event)
      const unsubscribe = vi.fn(originalOn(event as "run:paused", handler))
      unsubscribers.push(unsubscribe)
      return unsubscribe
    }) as typeof phaserBridge.on)

    mountTooltip()
    expect(subscribed.sort()).toEqual(
      [
        "run:ended",
        "run:ground-tooltip-closed",
        "run:ground-tooltip-moved",
        "run:ground-tooltip-opened",
        "run:levelup-offer",
        "run:paused",
        "run:skill-chest-opened",
      ].sort()
    )
    for (const unsubscribe of unsubscribers) expect(unsubscribe).not.toHaveBeenCalled()

    wrapper?.unmount()
    wrapper = null

    for (const unsubscribe of unsubscribers) expect(unsubscribe).toHaveBeenCalledTimes(1)
  })
})
