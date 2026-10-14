/**
 * Lobby-Only Smoke Tests
 * Validates the lobby meta-layer without starting a run.
 * Fastest class of smoke test — covers hero quick-sync and lobby state.
 */

import { buildSeedRunSnapshot, buildSeedSave, seedSave } from "../support/storage"

const HERO_SYNC_KEY = "gem-survivor.hero"

describe("Lobby — hero selection quick-sync", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  const visitLobby = () => {
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
  }

  it("persists selected hero synchronously so reload restores it", () => {
    visitLobby()

    // Click archer hero card
    cy.selectHero("archer")

    // The hero sync key should be written synchronously (no debounce)
    cy.window().then((win) => {
      const stored = win.localStorage.getItem(HERO_SYNC_KEY)
      expect(stored).to.eq("archer")
    })

    // Reload and verify hero selection is restored
    cy.reload()
    cy.get('[data-testid="home-root"]').should("be.visible")

    // The archer card should be in the center (active) position
    cy.get('[data-testid="hero-card-archer"][aria-pressed="true"]').should("have.length", 1)
  })

  it("does NOT show ResumeRunModal when no activeRun is persisted", () => {
    visitLobby()
    cy.get('[data-testid="resume-run-modal"]').should("not.exist")
  })

  it("shows ResumeRunModal when activeRun is seeded in localStorage", () => {
    // Seed a minimal activeRun BEFORE the app boots (research R7b): writing after
    // cy.visit would race the app's debounced save.
    const save = buildSeedSave({ activeRun: buildSeedRunSnapshot() })

    cy.visit("/", { onBeforeLoad: seedSave(save) })
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")
  })
})
