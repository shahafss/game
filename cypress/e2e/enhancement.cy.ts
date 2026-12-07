/**
 * Blacksmith and enhancement stones E2E (feature 011, T023; US3 AC4-AC5, US5, SC-005, SC-008).
 * Against the real server (DEV_TOOLS=1) at 390x844, proves the seams unit tests cannot:
 *  - one tap switches the Blacksmith to Enhance; jewelry is dimmed and refused with its reason;
 *  - enhancing a helmet spends one stone, rolls 1-3 options the server stores, and the tile shows
 *    the option pip; the item then needs a reset (one Purity Stone, after a confirmation);
 *  - neither anvil has an Equip button, and the item tooltip's Equip works;
 *  - the passive tree tab is called "Skills";
 *  - a stone picked up in a run is claimed once, shown in the run result, and counted in the
 *    Blacksmith afterwards.
 * Base ids and names: specs/008-gear-slots/contracts/gear-catalog.md.
 */

import type { BridgeEventMap } from "../../src/types/events"
import { getBridge } from "../support/bridge"
import { waitForPlayerState } from "../support/server"

const START_STONES = 5
const START_PURITY_STONES = 2
const START_GOLD = 5000
const RUN_ENDED_TIMEOUT_MS = 10000

const MIN_OPTIONS = 1
const MAX_OPTIONS = 3

const ENHANCEABLE_TILE = '[data-component="inventory-tiles"] [data-enhanceable="true"]'
const JEWELRY_TILE = '[data-component="inventory-tiles"] [data-enhanceable="false"]'

/** Opens the Blacksmith in Enhance mode with one tap on the switch. */
const openEnhanceMode = (): void => {
  cy.visit("/")
  cy.get('[data-testid="home-root"]').should("be.visible")
  cy.contains("nav button", "Blacksmith").click()
  cy.get('[data-testid="mode-enhance"]').click()
  cy.get('[data-testid="mode-enhance"]').should("have.attr", "aria-selected", "true")
  // feature 032: below 54rem the anvil is reached by scrolling the Blacksmith page
  cy.get('[data-testid="enhance-anvil"]').scrollIntoView().should("be.visible")
}

// Tile clicks are forced (kept from before feature 032, which moved the DEV grant row below the tiles).
const selectTile = (selector: string): void => {
  cy.get(selector).first().click({ force: true })
}

describe("Blacksmith: Enhance and Reset", () => {
  beforeEach(() => {
    cy.newGuestSession()
    cy.devGrant({
      gold: START_GOLD,
      materials: { enhancement_stone: START_STONES, purity_stone: START_PURITY_STONES },
      items: [
        { baseId: "plate_helm", rarity: "common" },
        { baseId: "dex_ring", rarity: "common" },
      ],
    })
  })

  it("switches to Enhance in one tap and refuses jewelry with its reason", () => {
    openEnhanceMode()

    cy.get('[data-testid="enhance-stone-count"]').should(
      "have.text",
      `Enhancement Stones: ${START_STONES}`
    )
    cy.get('[data-testid="enhance-purity-count"]').should(
      "have.text",
      `Purity Stones: ${START_PURITY_STONES}`
    )

    selectTile(JEWELRY_TILE)
    cy.get('[data-testid="enhance-button"]').should("be.disabled")
    cy.get('[data-testid="enhance-blocked-reason"]').should(
      "have.text",
      "Jewelry can't be enhanced."
    )
  })

  it("enhances a helmet with one stone, then resets it with one Purity Stone", () => {
    openEnhanceMode()
    selectTile(ENHANCEABLE_TILE)
    cy.get('[data-testid="enhance-item-options"]').should("contain.text", "No options yet")
    cy.get('[data-testid="enhance-button"]').should("not.be.disabled").click()

    // The server rolled 1-3 options and took exactly one stone.
    cy.get('[data-testid="enhance-result"]')
      .should("be.visible")
      .invoke("attr", "data-option-count")
      .then((countText) => {
        const optionCount = Number(countText)
        expect(optionCount, "rolled options").to.be.within(MIN_OPTIONS, MAX_OPTIONS)
        cy.get('[data-testid="item-option-pip"]')
          .should("have.length", 1)
          .and("have.attr", "data-option-count", String(optionCount))
        waitForPlayerState(
          (state) =>
            (state.materials.enhancement_stone ?? 0) === START_STONES - 1 &&
            state.inventory.some((item) => item.options?.length === optionCount),
          "one stone spent and the helmet's options stored"
        )
      })
    cy.get('[data-testid="enhance-stone-count"]').should(
      "have.text",
      `Enhancement Stones: ${START_STONES - 1}`
    )

    // An enhanced item has to be reset before it takes another stone.
    cy.get('[data-testid="enhance-button"]').should("be.disabled")
    cy.get('[data-testid="enhance-blocked-reason"]').should("have.text", "Reset this item first.")

    // The reset asks first and spends nothing until it is confirmed.
    cy.get('[data-testid="reset-button"]').should("not.be.disabled").click()
    cy.get('[data-testid="confirm-dialog"]').should("be.visible")
    cy.get('[data-testid="confirm-cancel"]').click()
    cy.get('[data-testid="confirm-dialog"]').should("not.exist")
    cy.get('[data-testid="enhance-purity-count"]').should(
      "have.text",
      `Purity Stones: ${START_PURITY_STONES}`
    )

    cy.get('[data-testid="reset-button"]').click()
    cy.get('[data-testid="confirm-accept"]').click()
    cy.get('[data-testid="confirm-dialog"]').should("not.exist")

    cy.get('[data-testid="enhance-purity-count"]').should(
      "have.text",
      `Purity Stones: ${START_PURITY_STONES - 1}`
    )
    cy.get('[data-testid="item-option-pip"]').should("not.exist")
    cy.get('[data-testid="enhance-item-options"]').should("contain.text", "No options yet")
    cy.get('[data-testid="enhance-button"]').should("not.be.disabled")
    waitForPlayerState(
      (state) =>
        (state.materials.purity_stone ?? 0) === START_PURITY_STONES - 1 &&
        (state.materials.enhancement_stone ?? 0) === START_STONES - 1 &&
        state.inventory.every((item) => (item.options?.length ?? 0) === 0),
      "one Purity Stone spent and no options left"
    )
  })

  it("has no Equip button in either anvil, and equips through the item tooltip", () => {
    openEnhanceMode()
    cy.contains('[data-testid="enhance-anvil"] button', /equip/i).should("not.exist")
    cy.get('[data-testid="mode-upgrade"]').click()
    cy.get('[data-testid="upgrade-anvil"]').should("be.visible")
    cy.contains('[data-testid="upgrade-anvil"] button', /equip/i).should("not.exist")

    // Tapping a tile opens its tooltip with Equip; the helmet goes onto the shown hero.
    cy.get('[data-testid="mode-enhance"]').click()
    selectTile(ENHANCEABLE_TILE)
    cy.contains("button", /^Equip$/).click({ force: true })
    waitForPlayerState(
      (state) => state.heroEquipment.warrior?.helmet !== undefined,
      "the helmet worn by the warrior"
    )
  })

  it("names the passive tree tab Skills", () => {
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.contains("nav button", "Skills").should("be.visible")
    cy.contains("nav button", "Upgrades").should("not.exist")
  })
})

// Feature 014 T006 (FR-008, FR-002): drop options are shown, stay through enhance and reset, and
// a stone never rolls their kinds.
describe("Blacksmith: items with drop options", () => {
  const DROP_OPTIONS = [
    { kind: "atkPct", value: 7 },
    { kind: "lifesteal", value: 0.8 },
  ] as const

  beforeEach(() => {
    cy.newGuestSession()
    cy.devGrant({
      gold: START_GOLD,
      materials: { enhancement_stone: START_STONES, purity_stone: START_PURITY_STONES },
      items: [{ baseId: "plate_helm", rarity: "common", dropOptions: [...DROP_OPTIONS] }],
    })
  })

  it("shows both labels, keeps the drop options through enhance and reset", () => {
    openEnhanceMode()
    selectTile(ENHANCEABLE_TILE)

    // Drop options only: Enhance is open, Reset is not.
    cy.get('[data-testid="enhance-anvil"] [data-testid="item-drop-options"]')
      .should("contain.text", "Drop options")
      .and("contain.text", "+7% Attack")
    cy.get('[data-testid="enhance-button"]').should("not.be.disabled")
    cy.get('[data-testid="reset-button"]').should("be.disabled")
    cy.get('[data-testid="reset-blocked-reason"]').should(
      "have.text",
      "This item has no stone options"
    )
    cy.get('[data-testid="drop-option-chance"]').should(
      "have.text",
      "Chest gear has a 3% chance to come with 1–3 drop options."
    )
    cy.get('[data-testid="enhance-option-list"] [data-excluded="true"]').should("have.length", 2)
    cy.get('[data-testid="tile-drop-options"]').should("have.length", 1)

    // Enhance: stone options appear, the drop options remain, and never share a kind.
    // The tile's tooltip is open (it also lists the drop options); a real player closes it with a
    // tap outside the inventory before pressing Enhance.
    cy.get('[data-testid="item-drop-options"]').should("have.length", 2)
    cy.contains('[data-testid="enhance-anvil"] span', "Anvil").click()
    cy.get('[data-testid="item-drop-options"]').should("have.length", 1)
    cy.get('[data-testid="enhance-button"]').click()
    cy.get('[data-testid="enhance-result"]').should("be.visible")
    cy.get('[data-testid="enhance-item-options-list"]').should("exist")
    cy.get('[data-testid="enhance-anvil"] [data-testid="item-drop-options"]').should(
      "contain.text",
      "+7% Attack"
    )
    waitForPlayerState((state) => {
      const helmet = state.inventory.find((item) => item.baseId === "plate_helm")
      const stoneKinds = (helmet?.options ?? []).map((option) => option.kind)
      return (
        (state.materials.enhancement_stone ?? 0) === START_STONES - 1 &&
        stoneKinds.length >= MIN_OPTIONS &&
        !stoneKinds.includes("atkPct") &&
        !stoneKinds.includes("lifesteal") &&
        helmet?.dropOptions?.length === DROP_OPTIONS.length
      )
    }, "stone options stored, none of the drop kinds, drop options kept")

    // Reset with a Purity Stone: the stone options go, the drop options stay.
    cy.get('[data-testid="reset-button"]').should("not.be.disabled").click()
    cy.get('[data-testid="confirm-dialog"]').should("contain.text", "Drop options are kept.")
    cy.get('[data-testid="confirm-accept"]').click()
    cy.get('[data-testid="confirm-dialog"]').should("not.exist")
    cy.get('[data-testid="enhance-item-options-list"]').should("not.exist")
    cy.get('[data-testid="enhance-anvil"] [data-testid="item-drop-options"]').should(
      "contain.text",
      "+7% Attack"
    )
    waitForPlayerState((state) => {
      const helmet = state.inventory.find((item) => item.baseId === "plate_helm")
      return (
        (state.materials.purity_stone ?? 0) === START_PURITY_STONES - 1 &&
        (helmet?.options?.length ?? 0) === 0 &&
        helmet?.dropOptions?.length === DROP_OPTIONS.length
      )
    }, "stone options gone, drop options kept")
  })

  it("shows the drop options in the tooltip on the Character screen inventory", () => {
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.contains("nav button", "Character").click()
    selectTile('[data-component="inventory-tiles"] [role="button"]')
    cy.get('[data-testid="item-drop-options"]')
      .should("have.length", 1)
      .and("contain.text", "Drop options")
      .and("contain.text", "+7% Attack")
      .and("contain.text", "Lifesteal")
    cy.get('[data-testid="tile-drop-options"]').should("have.length", 1)
  })
})

describe("Earning a stone in a run", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("claims a picked-up stone once, shows it in the result and counts it in the Blacksmith", () => {
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })

    // A stone at the hero is collected at once; the server grants it through one claim.
    cy.spawnLoot("stone", 0, 0)
    waitForPlayerState((state) => (state.materials.enhancement_stone ?? 0) === 1, "one Enhancement Stone")

    cy.get('[data-testid="hud-pause"]').click()
    let ended: Promise<BridgeEventMap["run:ended"]>
    cy.window().then((win) => {
      ended = new Promise((resolve) => {
        getBridge(win).once("run:ended", resolve)
      })
    })
    cy.surrenderFromPause()
    cy.then(() =>
      cy.wrap<Promise<BridgeEventMap["run:ended"]>, BridgeEventMap["run:ended"]>(ended, {
        timeout: RUN_ENDED_TIMEOUT_MS,
      })
    )

    cy.get('[data-testid="run-result-stones"]').should("contain.text", "Enhancement Stone ×1")
    cy.get('[data-testid="run-result-return"]').click()
    cy.get('[data-testid="home-root"]').should("be.visible")

    cy.contains("nav button", "Blacksmith").click()
    cy.get('[data-testid="mode-enhance"]').click()
    cy.get('[data-testid="enhance-stone-count"]').should("have.text", "Enhancement Stones: 1")
    waitForPlayerState(
      (state) => (state.materials.enhancement_stone ?? 0) === 1 && state.activeRunRef === null,
      "exactly one stone and no active run"
    )
  })
})
