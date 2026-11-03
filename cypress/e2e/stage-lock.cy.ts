/**
 * Stage lock — START follows the stage shown in the carousel (feature 005, US4).
 * Only stage_1 is unlocked: showing stage_2 disables START and nothing starts; going back to
 * stage_1 enables START and the run starts stage_1.
 */

import type { BridgeEventMap } from "../../src/types/events"
import type { StageId } from "../../src/types/ids"
import { getBridge } from "../support/bridge"

const SCROLL_TRACK_SELECTOR = '[data-component="scroll-track"]'
const START_BUTTON_SELECTOR = '[data-testid="start-battle"]'
const GAME_CANVAS_SELECTOR = '[data-testid="game-canvas"]'
const FIRST_STAGE_ID = "stage_1" as StageId
const LOCKED_CARD_INDEX = 1
const UNLOCKED_CARD_INDEX = 0
const NO_START_WAIT_MS = 1000
const RUN_START_TIMEOUT_MS = 15000

interface StartCapture {
  runStartedCount: number
  startPayload: BridgeEventMap["cmd:start-run"] | null
}

/** Scrolls the track so the card at `cardIndex` is centred (every card is one track wide). */
const scrollToCardIndex = (cardIndex: number): void => {
  cy.get(SCROLL_TRACK_SELECTOR).then(($track) => {
    const trackWidth = $track[0].clientWidth
    cy.get(SCROLL_TRACK_SELECTOR).scrollTo(trackWidth * cardIndex, 0, { duration: 0 })
  })
}

describe("Stage lock — START follows the viewed stage", () => {
  beforeEach(() => {
    // A new account has only stage_1 unlocked.
    cy.newGuestSession()
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
  })

  it("disables START on a locked stage, starts nothing, and starts stage_1 when shown again", () => {
    cy.get(START_BUTTON_SELECTOR).should("be.enabled")

    scrollToCardIndex(LOCKED_CARD_INDEX)
    cy.get(START_BUTTON_SELECTOR).should("be.disabled")

    // Counting listeners are registered before the forced click; cy.bridgeOn cannot prove absence.
    const capture: StartCapture = { runStartedCount: 0, startPayload: null }
    cy.window().then((win) => {
      const bridge = getBridge(win)
      bridge.on("run:started", () => {
        capture.runStartedCount += 1
      })
      bridge.on("cmd:start-run", (payload) => {
        capture.startPayload = payload
      })
    })
    cy.get(START_BUTTON_SELECTOR).click({ force: true })
    cy.wait(NO_START_WAIT_MS)
    cy.then(() => {
      expect(capture.runStartedCount, "run:started count on a locked stage").to.equal(0)
      expect(capture.startPayload, "cmd:start-run payload on a locked stage").to.equal(null)
    })
    // The canvas stays mounted in the lobby and is hidden through CSS `visibility`.
    cy.get(GAME_CANVAS_SELECTOR).should("not.be.visible")

    scrollToCardIndex(UNLOCKED_CARD_INDEX)
    cy.get(START_BUTTON_SELECTOR).should("be.enabled").click()

    cy.wrap(capture, { timeout: RUN_START_TIMEOUT_MS }).should((captured: StartCapture) => {
      expect(captured.startPayload?.stageId, "started stage").to.equal(FIRST_STAGE_ID)
      expect(captured.runStartedCount, "run:started count").to.equal(1)
    })
    cy.get(GAME_CANVAS_SELECTOR).should("be.visible")
  })

  // Feature 013 (FR-018, SC-001): the jump bar reaches any of the 50 stages in one tap.
  // feature 020: theme arc (stage 41 is now named Sunlit Meadow IX).
  it("jumps to the locked stage 41 with START disabled, and back to stage_1 with Frontier", () => {
    cy.get('[data-testid="stage-card-stage_1"]').should("be.visible")
    cy.get(START_BUTTON_SELECTOR).should("be.enabled")

    cy.get('[data-testid="stage-jump-41"]').click()
    cy.get('[data-testid="stage-card-stage_41"]')
      .should("be.visible")
      .and("contain.text", "Sunlit Meadow IX")
      .and("contain.text", "Clear")
    cy.get(START_BUTTON_SELECTOR).should("be.disabled")

    const capture: StartCapture = { runStartedCount: 0, startPayload: null }
    cy.window().then((win) => {
      getBridge(win).on("cmd:start-run", (payload) => {
        capture.startPayload = payload
      })
    })
    cy.get('[data-testid="stage-jump-frontier"]').click()
    cy.get('[data-testid="stage-card-stage_1"]').should("be.visible")
    cy.get(START_BUTTON_SELECTOR).should("be.enabled").click()

    cy.wrap(capture, { timeout: RUN_START_TIMEOUT_MS }).should((captured: StartCapture) => {
      expect(captured.startPayload?.stageId, "started stage").to.equal(FIRST_STAGE_ID)
    })
  })

  it("jumps to the highest unlocked stage from Frontier after stages 1-21 are unlocked", () => {
    const stagesTwoToTwentyOne = Array.from(
      { length: 20 },
      (_, index) => `stage_${index + 2}` as StageId
    )
    cy.devGrant({ unlockStages: stagesTwoToTwentyOne })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")

    cy.get('[data-testid="stage-jump-frontier"]').click()

    cy.get('[data-testid="stage-card-stage_21"]').should("be.visible")
    cy.get('[data-testid="stage-jump-21"]').should("have.attr", "data-active", "true")
    cy.get(START_BUTTON_SELECTOR).should("be.enabled")
  })

  // Feature 014 (FR-010): an unlocked stage card lists the three heroes with their XP share.
  it("shows the three hero XP rows on the unlocked stage card", () => {
    cy.get(`[data-testid="stage-card-${FIRST_STAGE_ID}"]`).within(() => {
      for (const heroId of ["warrior", "mage", "archer"]) {
        cy.get(`[data-testid="stage-hero-xp-${heroId}"]`).should("contain.text", "XP 100%")
      }
    })
  })
})
