/**
 * Lobby-Only Smoke Tests
 * Validates the lobby meta-layer without starting a run.
 * Fastest class of smoke test — covers the hero selection (kept on the server) and lobby state.
 */

import { buildSeedRunSnapshot } from "../support/storage"
import { seedResumableRun, waitForPlayerState } from "../support/server"

describe("Lobby — hero selection and resume offer", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  const visitLobby = () => {
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
  }

  it("saves the selected hero on the server so a reload restores it", () => {
    visitLobby()

    // Click archer hero card
    cy.selectHero("archer")

    // The selection is an action on the server (the app applies it at once, the server follows).
    waitForPlayerState((state) => state.selectedHeroId === "archer", "archer selected")

    // Reload and verify hero selection is restored
    cy.reload()
    cy.get('[data-testid="home-root"]').should("be.visible")

    // The archer card should be in the center (active) position
    cy.get('[data-testid="hero-card-archer"][aria-pressed="true"]').should("have.length", 1)
  })

  it("does NOT show ResumeRunModal when no run is active", () => {
    visitLobby()
    cy.get('[data-testid="resume-run-modal"]').should("not.exist")
    cy.playerState().then((state) => {
      expect(state.activeRunRef, "active run on the server").to.equal(null)
    })
  })

  it("shows ResumeRunModal when an active run is seeded", () => {
    // A real run on the server plus its local record, both seeded BEFORE the app boots
    // (research R7b): writing after cy.visit would race the app's own writes.
    seedResumableRun(buildSeedRunSnapshot())

    cy.visit("/")
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")
  })
})
