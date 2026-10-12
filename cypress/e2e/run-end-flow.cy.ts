/**
 * Run-End Flow Smoke Test
 * Validates: Run Start → Pause → Surrender → RunResultModal → Return to Lobby
 * Verifies activeRun is cleared in the persisted save after the run ends, and that the run's
 * rewards are applied exactly once (feature 004, SC-003): the saved hero XP and gold equal the
 * `run:ended` payload, for a fresh run and for a resumed run that is surrendered.
 */

import type { BridgeEventMap } from "../../src/types/events"
import { getBridge } from "../support/bridge"
import { buildSeedRunSnapshot, buildSeedSave, readSave, seedSave } from "../support/storage"

const RUN_ENDED_TIMEOUT_MS = 10000

describe("Run End Flow — surrender to lobby", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("surrender clears activeRun and returns to HomeView", () => {
    cy.visit("/", { onBeforeLoad: seedSave(buildSeedSave()) })
    cy.get('[data-testid="home-root"]').should("be.visible")

    cy.startRun({ heroId: "warrior" })

    // Heartbeats must have saved an activeRun first, so the final null check below observes
    // a real change (retries: the write is debounced by 250 ms).
    cy.window().should((win) => {
      const save = readSave(win)
      expect(save, "persisted save").to.not.equal(null)
      expect(save?.activeRun, "activeRun saved by a heartbeat").to.exist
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
    cy.get('[data-testid="pause-surrender"]').click()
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

    // The save exists and activeRun is null. Retries: the write is debounced by 250 ms.
    // Null also locks the "no heartbeat after run end" edge case (research R7): a late
    // heartbeat would re-save the cleared run.
    // The XP and gold equal the payload exactly: the outcome was applied once, not twice.
    cy.window().should((win) => {
      const save = readSave(win)
      expect(save, "persisted save").to.not.equal(null)
      expect(save?.activeRun, "activeRun").to.equal(null)
      expect(save?.heroProgression.warrior?.xp, "warrior XP").to.equal(payload.rewards.xp)
      expect(save?.gold, "gold").to.equal(payload.rewards.currency.gold ?? 0)
    })
  })

  it("a resumed run that is surrendered applies its outcome once (US2-3)", () => {
    cy.visit("/", {
      onBeforeLoad: seedSave(
        buildSeedSave({ gold: 0, activeRun: buildSeedRunSnapshot({ collectedGold: 100 }) })
      ),
    })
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
    cy.get('[data-testid="pause-surrender"]').click()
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

    // Retries: the save write is debounced by 250 ms.
    cy.window().should((win) => {
      const save = readSave(win)
      expect(save, "persisted save").to.not.equal(null)
      expect(save?.gold, "gold").to.equal(payload.rewards.currency.gold ?? 0)
      expect(save?.gold, "gold includes the resumed gold").to.be.at.least(100)
      expect(save?.heroProgression.warrior?.xp, "warrior XP").to.equal(payload.rewards.xp)
      expect(save?.activeRun, "activeRun").to.equal(null)
    })
  })
})
