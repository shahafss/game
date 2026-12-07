import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { MaterialTooltip, formatOddsPercent } from "@/components/meta/MaterialTooltip"
import { MATERIALS } from "@/data/materials.config"
import { itemIconUrl } from "@/assets/items"
import { materialArtKey } from "@/itemArt/art"
import { STAGES } from "@/data/stages.config"
import { scrollRankOdds } from "@/data/materialDrops.rules"
import { toStageId } from "@/types/ids"
import type { MaterialId } from "@/types/material"
import { resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"

// Feature 012 T011 (FR-011, US2 AC2, contracts/inventory-ui.md "MaterialTooltip"). The tooltip is
// teleported to <body>, so the specs read the document.

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  resetPlayerState()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const mountTooltip = (material: MaterialId, count: number, owned: number): VueWrapper => {
  mountedWrapper = mount(MaterialTooltip, {
    props: { stack: { material, count, key: `${material}#0` }, owned },
    attachTo: document.body,
  })
  return mountedWrapper
}

const tooltipText = (): string =>
  document.body.querySelector('[data-testid="material-tooltip"]')?.textContent ?? ""

describe("MaterialTooltip", () => {
  it("describes a scroll stack: name, count line, use line and sources", () => {
    mountTooltip("scroll_medium", 2, 7)

    const text = tooltipText()
    expect(text).toContain("Medium Upgrade Scroll")
    expect(text).toContain("×2 in this stack · 7 owned")
    expect(text).toContain("rare items")
    expect(text).toContain("1 per attempt at +1–5, 2 at +6–10, 3 at +11–15")
    expect(text).toContain(MATERIALS.find((m) => m.id === "scroll_medium")?.sources ?? "missing")
    // feature 026 (user's answer at the Phase B gate): just "any enemy", nothing about chests
    expect(text).toContain("Drops from: any enemy")
    expect(text).not.toContain("boss chests")
  })

  it("reads 'Drops from: any enemy' for every material (feature 026)", () => {
    for (const material of MATERIALS) expect(material.sources).toBe("Drops from: any enemy")
  })

  it("shows the material's picture before the name in the title (feature 025)", () => {
    mountTooltip("scroll_high", 1, 1)

    const title = document.body.querySelector('[data-testid="material-tooltip"] img')
    expect(title?.getAttribute("src")).toBe(itemIconUrl(materialArtKey("scroll_high")))
    expect(title?.nextSibling?.textContent ?? "").toContain("High Upgrade Scroll")
    expect(tooltipText()).not.toMatch(/\p{Extended_Pictographic}/u)
  })

  it("falls back to the fallback picture when the title picture fails", () => {
    mountTooltip("scroll_low", 1, 1)

    const title = document.body.querySelector('[data-testid="material-tooltip"] img')
    title?.dispatchEvent(new Event("error"))
    expect(title?.getAttribute("src")).toBe(itemIconUrl("fallback"))
  })

  it("shows the Purity Stone texts of feature 011", () => {
    mountTooltip("purity_stone", 1, 1)

    const text = tooltipText()
    const purity = MATERIALS.find((m) => m.id === "purity_stone")
    expect(text).toContain("Purity Stone")
    expect(text).toContain("Used for: removing an item's options")
    expect(text).toContain(purity?.sources ?? "missing")
  })

  it("has exactly one button, Close, and no Equip (AC2)", () => {
    mountTooltip("scroll_low", 5, 5)

    const buttons = Array.from(
      document.body.querySelectorAll('[data-testid="material-tooltip"] button')
    )
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(["Close"])
    expect(tooltipText()).not.toMatch(/equip/i)
  })

  it("closes from the Close button and from a backdrop tap", () => {
    const wrapper = mountTooltip("scroll_low", 1, 1)

    ;(document.body.querySelector('[data-testid="material-tooltip"] button') as HTMLElement).click()
    expect(wrapper.emitted("close")).toHaveLength(1)
    ;(
      document.body.querySelector('[data-testid="material-tooltip-backdrop"]') as HTMLElement
    ).click()
    expect(wrapper.emitted("close")).toHaveLength(2)
  })

  it("does not close when the tooltip itself is tapped", () => {
    const wrapper = mountTooltip("enhancement_stone", 2, 2)

    ;(document.body.querySelector('[data-testid="material-tooltip"]') as HTMLElement).click()

    expect(wrapper.emitted("close")).toBeUndefined()
  })
})

// Feature 012 T018 (FR-005b): a scroll tooltip lists the rank odds of the stage selected in the
// lobby; the figures are whole percents at 10% and above and one decimal below 10%.
// feature 020: theme arc (stage 1 is now named Sunlit Meadow; the odds are unchanged).
describe("MaterialTooltip rank odds", () => {
  const ODDS_SELECTOR = '[data-testid="material-tooltip"] [data-testid="material-rank-odds"]'
  const oddsText = (): string | null =>
    document.body.querySelector(ODDS_SELECTOR)?.textContent ?? null

  it.each(["scroll_low", "scroll_medium", "scroll_high", "scroll_highest"] as const)(
    "shows the stage-1 odds on %s for the selected stage",
    (material) => {
      mountTooltip(material, 1, 1)

      expect(oddsText()).toBe("On Sunlit Meadow: Low 85% · Medium 11% · High 3.5% · Highest 0.5%")
    }
  )

  it("follows the selected stage", () => {
    seedPlayerState({
      unlockedStages: [STAGES[0].id, STAGES[4].id],
      selectedStageId: STAGES[4].id,
    })

    mountTooltip("scroll_low", 1, 1)

    const text = oddsText() ?? ""
    expect(text.startsWith(`On ${STAGES[4].name}: Low `)).toBe(true)
    expect(text).not.toContain("85%")
    expect(text).toMatch(/Highest \d+(\.\d)?%$/)
  })

  // Feature 042 (research R5): the lobby shows one stage, the selected one, so the odds read it
  // only (a stage browsed in the picker does not count until it is selected).
  it("follows a later selected stage, locked stages included in the odds table", () => {
    seedPlayerState({
      unlockedStages: [STAGES[0].id, STAGES[11].id],
      selectedStageId: STAGES[11].id,
    })

    mountTooltip("scroll_low", 1, 1)

    const odds = scrollRankOdds(12)
    const expected = (["low", "medium", "high", "highest"] as const)
      .map(
        (rank) => `${rank.charAt(0).toUpperCase()}${rank.slice(1)} ${formatOddsPercent(odds[rank])}`
      )
      .join(" · ")
    expect(oddsText()).toBe(`On ${STAGES[11].name}: ${expected}`)
  })

  it("shows no odds on a stone tooltip", () => {
    mountTooltip("enhancement_stone", 1, 1)
    expect(oddsText()).toBeNull()

    mountedWrapper?.unmount()
    mountTooltip("purity_stone", 1, 1)
    expect(oddsText()).toBeNull()
  })

  it("falls back to no line for an unknown selected stage", () => {
    seedPlayerState({ selectedStageId: toStageId("stage_gone") })

    mountTooltip("scroll_low", 1, 1)

    expect(oddsText()).toBeNull()
  })
})

describe("formatOddsPercent", () => {
  it.each([
    [0.005, "0.5%"],
    [0.035, "3.5%"],
    [0.0996, "10%"],
    [0.0999, "10%"],
    [0.0994, "9.9%"],
    [0.1, "10%"],
    [0.85, "85%"],
  ])("formats %s as %s (never 10.0%%)", (share, expected) => {
    expect(formatOddsPercent(share)).toBe(expected)
  })
})
