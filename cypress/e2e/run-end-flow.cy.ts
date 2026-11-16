/**
 * Run-End Flow Smoke Test
 * Validates: Run Start → Pause → Surrender → RunResultModal → Return to Lobby
 * Verifies the run is no longer active on the server after the run ends, and that the run's
 * rewards are applied exactly once (feature 004, SC-003): the server's hero XP and gold equal the
 * `run:ended` payload, for a fresh run and for a resumed run that is surrendered.
 */

import type { EndRunRequest, EndRunResponse, StartRunRequest } from "../../src/types/api"
import type { BridgeEventMap } from "../../src/types/events"
import { getBridge } from "../support/bridge"
import { buildSeedRunSnapshot, readActiveRunRecord } from "../support/storage"
import { API_BASE_URL, seedResumableRun, waitForPlayerState } from "../support/server"

const RUN_ENDED_TIMEOUT_MS = 10000
// The HUD timer reads "MM:SS"; "00:03" is the first label at 3 s of stage time.
const MIN_STAGE_CLOCK_LABEL = "00:03"

describe("Run End Flow — surrender to lobby", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("surrender ends the server run and returns to HomeView", () => {
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")

    cy.startRun({ heroId: "warrior" })

    // Heartbeats must have saved the run snapshot in the browser first, and the server must
    // hold the run as active, so the final checks below observe a real change.
    cy.window().should((win) => {
      const record = readActiveRunRecord(win)
      expect(record, "active run record").to.not.equal(null)
      expect(record?.snapshot, "snapshot saved by a heartbeat").to.exist
    })
    cy.playerState().then((state) => {
      expect(state.activeRunRef, "active run on the server").to.not.equal(null)
    })

    // Open the pause menu
    cy.get('[data-testid="hud-pause"]').click()

    // Register run:ended BEFORE clicking Surrender, then wait for it.
    let ended: Promise<BridgeEventMap["run:ended"]>
    cy.window().then((win) => {
      ended = new Promise((resolve) => {
        getBridge(win).once("run:ended", resolve)
      })
    })
    cy.surrenderFromPause()
    let payload: BridgeEventMap["run:ended"]
    cy.then(() =>
      cy.wrap<Promise<BridgeEventMap["run:ended"]>, BridgeEventMap["run:ended"]>(ended, {
        timeout: RUN_ENDED_TIMEOUT_MS,
      })
    ).then((endedPayload) => {
      payload = endedPayload
    })

    // RunResultModal should appear
    cy.get('[data-testid="run-result-modal"]').should("be.visible")

    // Click Return to Camp
    cy.get('[data-testid="run-result-return"]').click()

    // Should be back in the lobby
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.get('[data-testid="run-result-modal"]').should("not.exist")

    // The server holds no active run, and the browser's run record is gone (a late heartbeat
    // would re-save it: the "no heartbeat after run end" edge case, research R7).
    // The XP and gold equal the payload exactly: the outcome was applied once, not twice.
    waitForPlayerState((state) => state.activeRunRef === null, "no active run").then((state) => {
      // A surrender within the first seconds earns no hero XP (XP follows stage minutes), and a
      // hero with no XP has no progression entry.
      expect(state.heroProgression.warrior?.xp ?? 0, "warrior XP").to.equal(payload.rewards.xp)
      expect(state.gold, "gold").to.equal(payload.rewards.currency.gold ?? 0)
    })
    cy.window().should((win) => {
      expect(readActiveRunRecord(win), "active run record").to.equal(null)
    })
  })

  it("the pause menu's Surrender is reported as a surrender and records the best time (feature 033)", () => {
    cy.intercept("POST", `${API_BASE_URL}/runs`).as("startRunRequest")
    cy.intercept("POST", `${API_BASE_URL}/runs/*/end`).as("endRun")
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.playerState().then((state) => {
      expect(state.bestStageTimes, "fresh guest has no best time").to.deep.equal({})
    })

    cy.startRun({ heroId: "warrior" })
    // Feature 035: the best time belongs to the run's own stage and difficulty.
    let startRequest: StartRunRequest
    cy.wait("@startRunRequest").then((interception) => {
      startRequest = interception.request.body as StartRunRequest
    })
    cy.get('[data-testid="hud-timer"]', { timeout: RUN_ENDED_TIMEOUT_MS }).should(($timer) => {
      expect($timer.text().trim() >= MIN_STAGE_CLOCK_LABEL, "stage clock at 3 s or more").to.equal(
        true
      )
    })

    cy.get('[data-testid="hud-pause"]').click()
    cy.surrenderFromPause()

    cy.wait("@endRun", { timeout: RUN_ENDED_TIMEOUT_MS }).then((interception) => {
      const request = interception.request.body as EndRunRequest
      const response = interception.response?.body as EndRunResponse
      expect(request.outcome, "end request outcome").to.equal("surrender")
      expect(response.result.outcome, "end response outcome").to.equal("surrender")
      expect(response.result.stageTimeMs, "accepted stage time").to.be.greaterThan(0)

      // Feature 033: the header follows the server's outcome.
      cy.get('[data-testid="run-result-badge"]').should("have.text", "🏳 SURRENDERED")
      cy.get('[data-testid="run-result-title"]').should("have.text", "Battle Report")
      cy.get('[data-testid="run-result-return"]').click()
      cy.get('[data-testid="home-root"]').should("be.visible")
      cy.playerState().then((state) => {
        expect(
          state.bestStageTimes,
          "best time like a death, on the run's stage only"
        ).to.deep.equal({
          [startRequest.stageId]: { [startRequest.difficulty]: response.result.stageTimeMs },
        })
      })
    })
  })

  it("a victory the server refuses shows the death header and the verification line (033)", () => {
    // A dev run skips the server's end caps, so the refusal is simulated on the response.
    cy.intercept("POST", `${API_BASE_URL}/runs/*/end`, (req) => {
      req.continue((res) => {
        const body = res.body as EndRunResponse
        body.result.outcome = "death"
        body.result.capped = true
        // A refused victory unlocks nothing; the real server would not send an unlock either.
        body.result.newlyUnlockedStageIds = []
        res.send(body)
      })
    }).as("endRun")
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")

    cy.startRun({ heroId: "warrior" })
    cy.triggerVictory()

    cy.wait("@endRun", { timeout: RUN_ENDED_TIMEOUT_MS }).then((interception) => {
      const request = interception.request.body as EndRunRequest
      expect(request.outcome, "the device reported a victory").to.equal("victory")
    })
    cy.get('[data-testid="run-result-badge"]').should("have.text", "☠ RUN ENDED")
    cy.get('[data-testid="run-result-title"]').should("have.text", "Battle Report")
    cy.get('[data-testid="run-result-capped"]').should("be.visible")
    cy.get('[data-testid="run-result-return"]').click()
    cy.get('[data-testid="home-root"]').should("be.visible")
  })

  it("a resumed run that is surrendered applies its outcome once (US2-3)", () => {
    seedResumableRun(buildSeedRunSnapshot({ collectedGold: 100 }))
    cy.visit("/")
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")

    let started: Promise<BridgeEventMap["run:started"]>
    cy.window().then((win) => {
      started = new Promise((resolve) => {
        getBridge(win).once("run:started", resolve)
      })
    })
    cy.get('[data-testid="resume-run-confirm"]').click()
    cy.then(() => cy.wrap(started, { timeout: RUN_ENDED_TIMEOUT_MS }))

    cy.get('[data-testid="hud-pause"]').click()
    let ended: Promise<BridgeEventMap["run:ended"]>
    cy.window().then((win) => {
      ended = new Promise((resolve) => {
        getBridge(win).once("run:ended", resolve)
      })
    })
    cy.surrenderFromPause()
    let payload: BridgeEventMap["run:ended"]
    cy.then(() =>
      cy.wrap<Promise<BridgeEventMap["run:ended"]>, BridgeEventMap["run:ended"]>(ended, {
        timeout: RUN_ENDED_TIMEOUT_MS,
      })
    ).then((endedPayload) => {
      payload = endedPayload
      expect(payload.killGold, "kill gold includes the resumed run's gold").to.be.at.least(100)
    })

    cy.get('[data-testid="run-result-return"]').click()
    cy.get('[data-testid="home-root"]').should("be.visible")

    waitForPlayerState((state) => state.activeRunRef === null, "no active run").then((state) => {
      expect(state.gold, "gold").to.equal(payload.rewards.currency.gold ?? 0)
      expect(state.gold, "gold includes the resumed gold").to.be.at.least(100)
      expect(state.heroProgression.warrior?.xp ?? 0, "warrior XP").to.equal(payload.rewards.xp)
    })
    cy.window().should((win) => {
      expect(readActiveRunRecord(win), "active run record").to.equal(null)
    })
  })
})
