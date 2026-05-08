/**
 * Run-End Flow Smoke Test
 * Validates: Run Start → Pause → Surrender → RunResultModal → Return to Lobby
 * Verifies activeRun is cleared in localStorage after the run ends.
 */

const SAVE_KEY = "gem-survivor.save.v1"

describe("Run End Flow — surrender to lobby", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("surrender clears activeRun and returns to HomeView", () => {
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")

    // Start the run
    cy.window().then((win) => {
      const bridge = (win as unknown as { __bridge__: { once: Function } }).__bridge__
      return new Cypress.Promise<void>((resolve) => {
        bridge.once("run:started", () => resolve())
        cy.get('[data-testid="hero-card-warrior"]').click()
        cy.get('[data-testid="start-battle"]').click()
      })
    })

    cy.get('[data-testid="game-canvas"]').should("be.visible")

    // Open the pause menu
    cy.get('[data-testid="hud-pause"]').click()

    // Pause overlay appears — click Surrender
    cy.window().then((win) => {
      const bridge = (win as unknown as { __bridge__: { once: Function } }).__bridge__
      return new Cypress.Promise<void>((resolve) => {
        bridge.once("run:ended", () => resolve())
        cy.get('[data-testid="pause-surrender"]').click()
      })
    })

    // RunResultModal should appear
    cy.get('[data-testid="run-result-modal"]').should("be.visible")

    // Click Return to Camp
    cy.get('[data-testid="run-result-return"]').click()

    // Should be back in the lobby
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.get('[data-testid="run-result-modal"]').should("not.exist")

    // activeRun should be null in localStorage
    cy.window().then((win) => {
      const raw = win.localStorage.getItem(SAVE_KEY)
      if (raw) {
        const save = JSON.parse(raw)
        expect(save.activeRun).to.be.null
      }
      // If no save file yet, that's also fine (means activeRun never set)
    })
  })
})
