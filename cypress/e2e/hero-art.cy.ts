/**
 * Hero art E2E (feature 017, T029; SC-005; quickstart section 4).
 * Against the real server (DEV_TOOLS=1):
 *  - Dying: the result is reported at once (`run:ended`, victory false, `deathAnimMs` 1500) and the
 *    result screen appears about 1.5 s later, so the Died animation is seen (FR-029; research
 *    R19.11). "Return to Camp" works afterwards.
 *  - Surrendering shows the screen with no delay and reports `deathAnimMs` 0 (FR-030).
 *  - The Character screen reports the looks of the equipped gear on the hero canvas (research
 *    R17, R19.3): a plate helmet at epic shows the third knight's head, a sword shows the sword.
 */

import type { BridgeEventMap } from "../../src/types/events"
import { getBridge } from "../support/bridge"

type RunEndedPayload = BridgeEventMap["run:ended"]

const RUN_ENDED_TIMEOUT_MS = 10000
const MODAL_SELECTOR = '[data-testid="run-result-modal"]'

/** DEATH_SCREEN_DELAY_MS (src/data/heroArt.config.ts); the bundler cannot import values from src. */
const DEATH_SCREEN_DELAY_MS = 1500
/** A little under the delay: the screen may not come earlier than the hero's fall. */
const MIN_DEATH_GAP_MS = 1450
/** The screen must appear within this after the death (the delay plus the frame and render). */
const DEATH_MODAL_TIMEOUT_MS = 3000
/** A surrender shows the screen as soon as the event has rendered, far below the death delay. */
const MAX_SURRENDER_GAP_MS = 1000

/** One clock (`performance.now()` of the app window) for the event and the screen. */
interface EndStamps {
  endedAt: number | null
  modalAt: number | null
  payload: RunEndedPayload | null
}

/**
 * Records, on the app window's own clock, when `run:ended` is emitted and when the result modal
 * is added to the document (a MutationObserver: no polling delay).
 */
const recordEndStamps = (stamps: EndStamps): void => {
  cy.window().then((win) => {
    getBridge(win).once("run:ended", (payload) => {
      stamps.endedAt = win.performance.now()
      stamps.payload = payload
    })
    const observer = new win.MutationObserver(() => {
      if (stamps.modalAt !== null) return
      if (win.document.querySelector(MODAL_SELECTOR) === null) return
      stamps.modalAt = win.performance.now()
      observer.disconnect()
    })
    observer.observe(win.document, { childList: true, subtree: true })
  })
}

const readGap = (stamps: EndStamps): number => {
  expect(stamps.endedAt, "run:ended was emitted").to.not.equal(null)
  expect(stamps.modalAt, "the result modal was added").to.not.equal(null)
  return (stamps.modalAt as number) - (stamps.endedAt as number)
}

/** Opens the picker of a slot on the Character screen and picks the item by its display name. */
const equipThroughSlotCard = (slotLabel: string, displayName: string): void => {
  cy.get(`button[title="Equip ${slotLabel}"]`).click()
  cy.contains("span", `Select ${slotLabel}`).should("be.visible")
  cy.contains("span", displayName).click()
  cy.contains("span", `Select ${slotLabel}`).should("not.exist")
  cy.get(`button[title="Equip ${slotLabel}"]`).should("not.exist")
}

describe("Hero art — the hero dies on screen", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("reports the death at once and shows the result screen after the Died animation", () => {
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })

    const stamps: EndStamps = { endedAt: null, modalAt: null, payload: null }
    recordEndStamps(stamps)
    cy.bridgeEmit("cmd:debug-kill-hero", {})

    // The result is fixed at the moment of death; only the screen waits.
    cy.wrap(null, { timeout: RUN_ENDED_TIMEOUT_MS }).should(() => {
      expect(stamps.payload, "run:ended payload").to.not.equal(null)
    })
    cy.then(() => {
      expect(stamps.payload?.victory, "victory").to.equal(false)
      expect(stamps.payload?.deathAnimMs, "deathAnimMs").to.equal(DEATH_SCREEN_DELAY_MS)
    })

    // Not yet on screen right after the event, then visible within a few seconds.
    cy.get(MODAL_SELECTOR, { timeout: DEATH_MODAL_TIMEOUT_MS }).should("be.visible")
    cy.then(() => {
      expect(readGap(stamps), "ms from run:ended to the result modal").to.be.at.least(
        MIN_DEATH_GAP_MS
      )
    })

    cy.get('[data-testid="run-result-return"]').click()
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.get(MODAL_SELECTOR).should("not.exist")
  })

  it("surrendering reports deathAnimMs 0 and shows the result screen with no delay", () => {
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })

    const stamps: EndStamps = { endedAt: null, modalAt: null, payload: null }
    cy.get('[data-testid="hud-pause"]').click()
    recordEndStamps(stamps)
    cy.get('[data-testid="pause-surrender"]').click()

    cy.get(MODAL_SELECTOR, { timeout: RUN_ENDED_TIMEOUT_MS }).should("be.visible")
    cy.then(() => {
      expect(stamps.payload?.victory, "victory").to.equal(false)
      expect(stamps.payload?.deathAnimMs, "deathAnimMs").to.equal(0)
      expect(readGap(stamps), "ms from run:ended to the result modal").to.be.below(
        MAX_SURRENDER_GAP_MS
      )
    })

    cy.get('[data-testid="run-result-return"]').click()
    cy.get('[data-testid="home-root"]').should("be.visible")
  })
})

describe("Hero art — the Character screen", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("reports the looks of the equipped gear on the hero canvas", () => {
    cy.devGrant({
      items: [
        { baseId: "plate_helm", rarity: "epic", level: 0 },
        { baseId: "dex_sword", rarity: "common", level: 0 },
      ],
    })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.contains("nav button", "Character").click()
    cy.get('[data-component="character-view"]').should("be.visible")

    // Bare hero first: no helmet look, no weapon look.
    cy.get('[data-testid="hero-rig-canvas"]')
      .should("have.attr", "data-art-status", "ready")
      .and("have.attr", "data-look-helmet", "none")
      .and("have.attr", "data-look-weapon", "none")

    equipThroughSlotCard("Weapon", "Sword of Dexterity")
    equipThroughSlotCard("Helmet", "Plate Helm")

    // An epic plate helmet is the third knight's (research R19.3); the sword is the game's sword
    // PNG (research R17). Feature 031: the Warrior wears the sword, not the Archer's bow.
    cy.get('[data-testid="hero-rig-canvas"]')
      .should("have.attr", "data-art-status", "ready")
      .and("have.attr", "data-hero", "warrior")
      .and("have.attr", "data-look-helmet", "knight3")
      .and("have.attr", "data-look-weapon", "sword")
  })
})
