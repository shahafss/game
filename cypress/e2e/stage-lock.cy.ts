/**
 * Stage lock — START follows the selected stage; the stage picker only browses (feature 042, US2).
 * Only stage_1 is unlocked on a new account: viewing a locked stage in the picker disables Select
 * and leaves the lobby selection (and START) alone; Select on an unlocked stage starts it.
 */

import type { BridgeEventMap } from "../../src/types/events"
import type { StageId } from "../../src/types/ids"
import { getBridge } from "../support/bridge"
import { centeredStageCard, pickerGoToStage } from "../support/stagePicker"

const PICKER = '[data-testid="stage-picker"]'
const PICKER_SELECT = '[data-testid="stage-picker-select"]'
const LOBBY_CARD = '[data-testid="lobby-stage-card"]'
const CHANGE_HINT = '[data-testid="stage-change-hint"]'
const START_BUTTON_SELECTOR = '[data-testid="start-battle"]'
const GAME_CANVAS_SELECTOR = '[data-testid="game-canvas"]'
const FIRST_STAGE_ID = "stage_1" as StageId
const LOCKED_CARD_INDEX = 1
const FORCED_CLICK_WAIT_MS = 500
const RUN_START_TIMEOUT_MS = 15000

interface StartCapture {
  runStartedCount: number
  startPayload: BridgeEventMap["cmd:start-run"] | null
}

/** Opens the picker from the lobby card (the hint row is clear of the difficulty buttons). */
const openPicker = (): void => {
  cy.get(`${LOBBY_CARD} ${CHANGE_HINT}`).click()
  cy.get(PICKER).should("be.visible")
}

const captureStartCommands = (): StartCapture => {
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
  return capture
}

describe("Stage lock — the picker only selects unlocked stages", () => {
  beforeEach(() => {
    // A new account has only stage_1 unlocked.
    cy.newGuestSession()
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
  })

  it("shows only the selected stage on the lobby, with START enabled", () => {
    cy.get(`${LOBBY_CARD} [data-testid="stage-card-stage_1"]`).should("be.visible")
    cy.get('[data-testid^="stage-card-"]').should("have.length", 1)
    cy.get(START_BUTTON_SELECTOR).should("be.enabled")
  })

  it("disables Select on a locked stage and leaves the lobby selection unchanged", () => {
    openPicker()
    cy.get(PICKER_SELECT).should("be.enabled")

    pickerGoToStage(LOCKED_CARD_INDEX)
    cy.get(PICKER_SELECT).should("be.disabled")

    // A forced click on the disabled Select must not select or close anything.
    cy.get(PICKER_SELECT).click({ force: true })
    cy.wait(FORCED_CLICK_WAIT_MS)
    cy.get(PICKER).should("be.visible")
    cy.get('[data-testid="stage-picker-close"]').click()
    cy.get(PICKER).should("not.exist")
    cy.get(`${LOBBY_CARD} [data-testid="stage-card-stage_1"]`).should("be.visible")
    cy.get(START_BUTTON_SELECTOR).should("be.enabled")
    cy.playerState().its("selectedStageId").should("equal", FIRST_STAGE_ID)
  })

  // Feature 042 Revision 1: the picker reaches a far stage with the arrow keys (no jump chips).
  // feature 020: theme arc (stage 41 is now named Sunlit Meadow IX).
  it("goes to the locked stage 41 with Select disabled, and back to stage 1", () => {
    openPicker()

    pickerGoToStage(40)
    centeredStageCard()
      .should("have.attr", "data-testid", "stage-card-stage_41")
      .and("be.visible")
      .and("contain.text", "Sunlit Meadow IX")
      .and("contain.text", "Clear")
    cy.get(PICKER_SELECT).should("be.disabled")

    pickerGoToStage(0)
    centeredStageCard().should("have.attr", "data-testid", "stage-card-stage_1")
    cy.get(PICKER_SELECT).should("be.enabled").click()
    cy.get(PICKER).should("not.exist")

    const capture = captureStartCommands()
    cy.get(START_BUTTON_SELECTOR).should("be.enabled").click()
    cy.wrap(capture, { timeout: RUN_START_TIMEOUT_MS }).should((captured: StartCapture) => {
      expect(captured.startPayload?.stageId, "started stage").to.equal(FIRST_STAGE_ID)
      expect(captured.runStartedCount, "run:started count").to.equal(1)
    })
    cy.get(GAME_CANVAS_SELECTOR).should("be.visible")
  })

  it("goes to stage 21 and selects it after stages 1-21 are unlocked", () => {
    const stagesTwoToTwentyOne = Array.from(
      { length: 20 },
      (_, index) => `stage_${index + 2}` as StageId
    )
    cy.devGrant({ unlockStages: stagesTwoToTwentyOne })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")

    openPicker()
    pickerGoToStage(20)

    centeredStageCard().should("have.attr", "data-testid", "stage-card-stage_21")
    cy.get(PICKER_SELECT).should("be.enabled").click()

    cy.get(PICKER).should("not.exist")
    cy.get(`${LOBBY_CARD} [data-testid="stage-card-stage_21"]`).should("be.visible")
    cy.get(START_BUTTON_SELECTOR).should("be.enabled")
  })

  // Feature 014 (FR-010): an unlocked stage card lists the three heroes with their XP share.
  it("shows the three hero XP rows on the lobby stage card", () => {
    cy.get(`${LOBBY_CARD} [data-testid="stage-card-${FIRST_STAGE_ID}"]`).within(() => {
      for (const heroId of ["warrior", "mage", "archer"]) {
        cy.get(`[data-testid="stage-hero-xp-${heroId}"]`).should("contain.text", "XP 100%")
      }
    })
  })
})
