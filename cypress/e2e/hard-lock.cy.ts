/**
 * Hard lock (feature 042, US1, SC-001): Hard opens on a stage only after a server-accepted Normal
 * win on it. The lobby shows Hard locked with a hint, a tap changes nothing on the server, and the
 * server refuses a Hard run start with HARD_LOCKED. A dev grant of `winStagesOnNormal` opens it.
 * Written against `stage-card-<id>`, which both the carousel and the lobby card keep.
 */

import type { ApiErrorBody } from "../../src/types/api"
import type { StageId } from "../../src/types/ids"
import { waitForPlayerState } from "../support/server"

const STAGE_1 = "stage_1" as StageId
const STAGE_2 = "stage_2" as StageId
const HOME_ROOT = '[data-testid="home-root"]'
const stageCard = (stageNumber: number): string => `[data-testid="stage-card-stage_${stageNumber}"]`
const HARD_BUTTON = '[data-testid="difficulty-hard"]'
const HARD_HINT = '[data-testid="hard-locked-hint"]'

describe("Hard lock", () => {
  beforeEach(() => {
    cy.newGuestSession()
    cy.visit("/")
    cy.get(HOME_ROOT).should("be.visible")
  })

  it("locks Hard on a fresh account, in the lobby and on the server", () => {
    cy.get(stageCard(1)).within(() => {
      cy.get(HARD_BUTTON).should("have.attr", "data-locked", "true")
      cy.get(HARD_HINT).should("have.text", "Win on Normal first")
    })

    // A tap on the locked Hard sends no selectDifficulty request at all (not just a refused one).
    let selectDifficultyRequests = 0
    cy.intercept("POST", "**/player/actions", (request) => {
      if (request.body?.action?.type === "selectDifficulty") selectDifficultyRequests += 1
    })
    cy.get(stageCard(1)).find(HARD_BUTTON).click()
    cy.wait(500)
    cy.then(() => expect(selectDifficultyRequests).to.equal(0))
    cy.playerState().its("selectedDifficulty").should("equal", "normal")

    cy.startServerRun(
      { stageId: STAGE_1, difficulty: "hard", dev: true },
      {
        failOnStatusCode: false,
      }
    ).then((response) => {
      expect(response.status).to.equal(409)
      expect((response.body as ApiErrorBody).code).to.equal("HARD_LOCKED")
    })
  })

  it("opens Hard after a Normal win and keeps it locked on a stage not won", () => {
    cy.devGrant({ winStagesOnNormal: [STAGE_1], unlockStages: [STAGE_2] })
    cy.reload()
    cy.get(HOME_ROOT).should("be.visible")

    cy.get(stageCard(1)).within(() => {
      cy.get(HARD_BUTTON).should("not.have.attr", "data-locked")
      cy.get(HARD_HINT).should("not.exist")
      cy.get(HARD_BUTTON).click()
    })
    waitForPlayerState((state) => state.selectedDifficulty === "hard", "Hard selected")

    // Selecting stage 2 (unlocked, not won on Normal) drops the stored Hard back to Normal.
    cy.playerAction({ type: "selectStage", stageId: STAGE_2 })
    cy.playerState().then((state) => {
      expect(state.selectedStageId).to.equal(STAGE_2)
      expect(state.selectedDifficulty).to.equal("normal")
    })
    cy.reload()
    cy.get(HOME_ROOT).should("be.visible")
    cy.get(stageCard(2)).find(HARD_BUTTON).should("have.attr", "data-locked", "true")
  })
})
