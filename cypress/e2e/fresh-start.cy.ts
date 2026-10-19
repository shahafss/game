/**
 * Fresh start (feature 007, FR-027, Story 6): a device that still holds a save from before the
 * server owned the player's state sees a one-time notice. The old data is never read or sent.
 */

import { LEGACY_SAVE_STORAGE_KEY } from "../support/storage"

const FRESH_START_TITLE = "A fresh start"

describe("Fresh start — legacy save notice", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("shows the notice once for an old local save and never again after it is dismissed", () => {
    cy.visit("/", {
      onBeforeLoad: (win) => {
        win.localStorage.setItem(
          LEGACY_SAVE_STORAGE_KEY,
          JSON.stringify({ version: 1, gold: 321, diamonds: 7 })
        )
      },
    })
    // The notice covers the lobby, so only its existence is checked here.
    cy.get('[data-testid="home-root"]').should("exist")
    cy.get('[data-testid="fresh-start-notice"]').should("contain.text", FRESH_START_TITLE)
    cy.get('[data-testid="fresh-start-dismiss"]').should("be.visible")

    // The old gold was not carried over.
    cy.playerState().then((state) => {
      expect(state.gold, "gold of the new account").to.not.equal(321)
    })

    cy.get('[data-testid="fresh-start-dismiss"]').click()
    cy.get('[data-testid="fresh-start-notice"]').should("not.exist")
    cy.window().should((win) => {
      expect(win.localStorage.getItem(LEGACY_SAVE_STORAGE_KEY), "legacy save key").to.equal(null)
    })

    cy.reload()
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.get('[data-testid="fresh-start-notice"]').should("not.exist")
  })

  it("shows no notice on a device without an old save", () => {
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.get('[data-testid="fresh-start-notice"]').should("not.exist")
  })
})
