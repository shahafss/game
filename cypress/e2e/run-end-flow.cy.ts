/**
 * Run-End Flow Smoke Test
 * Validates: Run Start → Pause → Surrender → RunResultModal → Return to Lobby
 * Verifies activeRun is cleared in the persisted save after the run ends.
 */

import type { BridgeEventMap } from "../../src/types/events"
import { getBridge } from "../support/bridge"
import { readSave } from "../support/storage"

describe("Run End Flow — surrender to lobby", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("surrender clears activeRun and returns to HomeView", () => {
    cy.visit("/")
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
    cy.then(() => cy.wrap(ended, { timeout: 10000 }))

    // RunResultModal should appear
    cy.get('[data-testid="run-result-modal"]').should("be.visible")

    // Click Return to Camp
    cy.get('[data-testid="run-result-return"]').click()

    // Should be back in the lobby
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.get('[data-testid="run-result-modal"]').should("not.exist")

    // The save exists and activeRun is null. Retries: the write is debounced by 250 ms.
    cy.window().should((win) => {
      const save = readSave(win)
      expect(save, "persisted save").to.not.equal(null)
      expect(save?.activeRun, "activeRun").to.equal(null)
    })
  })
})
