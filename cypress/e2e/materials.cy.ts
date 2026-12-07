/**
 * Ranked scrolls and the Materials tab E2E (feature 012, T019; US1-US3, FR-003, FR-005c, FR-010-FR-012).
 * Against the real server (DEV_TOOLS=1) at 390x844, proves the seams unit tests cannot:
 *  - a dev grant of scrolls and stones shows as stacks of at most 5 in the Materials tab, the
 *    tooltip has only a Close button, and the currency bar has no scroll pill;
 *  - an upgrade spends one scroll of the item's rank (Low for a common item at +0) and the
 *    stacks are re-chunked;
 *  - a legendary item without a Highest scroll names what is missing;
 *  - with stages 1-5 unlocked the stage-2 card shows "Material drops 75%".
 */

import type { MaterialId } from "../../src/types/material"
import type { StageId } from "../../src/types/ids"
import { centeredStageCard, pickerGoToStage } from "../support/stagePicker"

const STACK_SIZE = 5
const START_GOLD = 20000
const START_DIAMONDS = 200

const TILE = '[data-testid="material-tile"]'

/** A tile of the Materials tab by material and stack size. */
const tileSelector = (material: MaterialId, count: number): string =>
  `${TILE}[data-material="${material}"][data-count="${count}"]`

const openMaterialsTab = (): void => {
  cy.get('[data-testid="inventory-tab-materials"]').click()
  cy.get('[data-testid="inventory-materials"]').should("be.visible")
}

const openScreen = (navLabel: string): void => {
  cy.visit("/")
  cy.get('[data-testid="home-root"]').should("be.visible")
  cy.contains("nav button", navLabel).click()
}

describe("Materials and ranked scrolls", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("lists the granted materials in stacks of five, with a Close-only tooltip and no scroll pill", () => {
    cy.devGrant({ materials: { scroll_low: 7, scroll_highest: 1, enhancement_stone: 2 } })
    openScreen("Character")
    cy.get('[data-component="character-view"]').should("be.visible")
    openMaterialsTab()

    cy.get(tileSelector("scroll_low", STACK_SIZE)).should("have.length", 1)
    cy.get(tileSelector("scroll_low", 2)).should("have.length", 1)
    cy.get(tileSelector("scroll_highest", 1)).should("have.length", 1)
    cy.get(tileSelector("enhancement_stone", 2)).should("have.length", 1)
    cy.get(TILE).should("have.length", 4)

    // Feature 012 FR-012: scrolls are not a currency any more.
    cy.get('[data-testid="currency-rare-scrolls"]').should("not.exist")

    cy.get(tileSelector("scroll_highest", 1)).click()
    cy.get('[data-testid="material-tooltip"]').should("be.visible")
    cy.get('[data-testid="material-tooltip"] button')
      .should("have.length", 1)
      .and("have.text", "Close")
    cy.get('[data-testid="material-tooltip"] button').click()
    cy.get('[data-testid="material-tooltip"]').should("not.exist")
  })

  it("spends one Low scroll on a common +0 item and re-stacks the rest", () => {
    cy.devGrant({
      gold: START_GOLD,
      diamonds: START_DIAMONDS,
      materials: { scroll_low: 7 },
      items: [{ baseId: "dex_sword", rarity: "common", level: 0 }],
    })
    openScreen("Blacksmith")
    // The DEV grant buttons sit over the lone tile at the 390 px viewport, so the click is forced.
    cy.get('[data-component="inventory-tiles"] [role="button"]')
      .should("have.length", 1)
      .click({ force: true })
    cy.get('[data-testid="anvil-cost-scrolls"]').should("have.text", "Low scroll × 1")
    cy.get('[data-testid="anvil-scroll-owned"]').should("have.text", "You have 7")

    cy.get('[data-testid="upgrade-button"]').should("not.be.disabled").click()
    // One scroll is spent whatever the outcome.
    cy.get('[data-testid="anvil-scroll-owned"]').should("have.text", "You have 6")

    cy.contains("nav button", "Character").click()
    cy.get('[data-component="character-view"]').should("be.visible")
    openMaterialsTab()
    cy.get(tileSelector("scroll_low", STACK_SIZE)).should("have.length", 1)
    cy.get(tileSelector("scroll_low", 1)).should("have.length", 1)
    cy.get(TILE).should("have.length", 2)
  })

  it("names the missing Highest scroll for a legendary item", () => {
    cy.devGrant({
      gold: START_GOLD,
      diamonds: START_DIAMONDS,
      items: [{ baseId: "dex_sword", rarity: "legendary", level: 0 }],
    })
    openScreen("Blacksmith")
    cy.get('[data-component="inventory-tiles"] [role="button"]')
      .should("have.length", 1)
      .click({ force: true })

    cy.get('[data-testid="anvil-cost-scrolls"]').should("have.text", "Highest scroll × 1")
    cy.get('[data-testid="anvil-missing"]').should("have.text", "Needs a Highest scroll")
    cy.get('[data-testid="upgrade-button"]').should("be.disabled")
  })

  it("shows the stage-2 material drop share when stage 5 is unlocked", () => {
    cy.devGrant({
      unlockStages: ["stage_2", "stage_3", "stage_4", "stage_5"] as StageId[],
    })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    // Feature 042: the lobby shows only the selected stage, so the stage-2 card is read in the picker.
    cy.get('[data-testid="lobby-stage-card"] [data-testid="stage-change-hint"]').click()
    cy.get('[data-testid="stage-picker"]').should("be.visible")
    pickerGoToStage(1)
    centeredStageCard()
      .should("have.attr", "data-testid", "stage-card-stage_2")
      .find('[data-testid="stage-material-factor"]')
      .should("contain.text", "Material drops 75%")
  })
})
