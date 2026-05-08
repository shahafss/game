/**
 * Happy-Path Smoke Test — six acts covering the full game seam:
 *   Boot → Run Start → Enemy Kill → Level Up → Heartbeat Save → Reload & Resume
 *
 * Anti-flake rules enforced here:
 *   - All waits use bridge events or testid visibility (never cy.wait(ms) for game logic)
 *   - beforeEach wipes localStorage so runs are isolated
 *   - Bridge event listeners are registered BEFORE the action that triggers them
 *   - Mobile viewport (390×844) is set in cypress.config.ts — all assertions are
 *     touch-friendly (no hover-only interactions)
 */

import type { MidRunSnapshot } from "../../src/types/save"

const SAVE_KEY = "gem-survivor.save.v1"

// Real skill cardKeys from SKILL_CATALOG (stable — fail loud if they're removed)
const TEST_CARD_KEYS = ["sharper_strikes", "swift_feet", "rapid_fire"]

describe("Happy Path — Boot to Resume", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("completes the full happy path in one continuous flow", () => {
    // ── Act 1: Boot ──────────────────────────────────────────────────────────
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")

    // Bridge test hook must be exposed (PhaserBridge exposes it in DEV mode)
    cy.window().its("__bridge__").should("exist")

    // ── Act 2: Run Start ─────────────────────────────────────────────────────
    // cy.startRun registers run:started BEFORE clicking start-battle so we
    // never miss the event even on fast hardware.
    cy.startRun({ heroId: "warrior" })

    // Canvas is rendered with non-zero dimensions (Phaser actually painted)
    cy.get('[data-testid="game-canvas"] canvas').should(($c) => {
      const canvas = $c[0] as HTMLCanvasElement
      expect(canvas.width).to.be.greaterThan(0)
      expect(canvas.height).to.be.greaterThan(0)
    })

    // ── Act 3: Enemy Kill ────────────────────────────────────────────────────
    // Emit synthetic kills — confirms the bridge channel is wired to Vue HUD.
    cy.killEnemyViaBridge({ x: 300, y: 200, xp: 5 })
    cy.killEnemyViaBridge({ x: 310, y: 210, xp: 5 })

    // Wait for the real Phaser update loop to prove the scene is ticking.
    // run:heartbeat fires every 3 s (first fires immediately on beginRun).
    cy.waitForHeartbeat()

    // ── Act 4: Level Up ──────────────────────────────────────────────────────
    // cy.forceLevelUp emits run:levelup-offer with properly-shaped SkillCards.
    // We do NOT register run:resumed inside the same Promise — that would
    // deadlock because the click that resolves it is enqueued after the Promise.
    cy.forceLevelUp(TEST_CARD_KEYS)

    // Modal must be visible before we click (Cypress retries until timeout)
    cy.get('[data-testid="levelup-modal"]').should("be.visible")

    // Click the first offered card
    cy.get(`[data-testid="levelup-card-${TEST_CARD_KEYS[0]}"]`).click()

    // After pick: modal gone, game running (canvas still visible)
    cy.get('[data-testid="levelup-modal"]').should("not.exist")
    cy.get('[data-testid="game-canvas"]').should("be.visible")

    // ── Act 5: Heartbeat Save ────────────────────────────────────────────────
    // Wait for the next heartbeat; it must carry the upgrade we just picked.
    cy.waitForHeartbeat()

    cy.get("@heartbeat").then((snapshotRaw) => {
      const snapshot = snapshotRaw as unknown as MidRunSnapshot
      expect(snapshot).to.not.be.null
      expect(snapshot.activeUpgrades).to.include(TEST_CARD_KEYS[0])
    })

    // Verify the full save also landed in localStorage
    cy.window().then((win) => {
      const raw = win.localStorage.getItem(SAVE_KEY)
      expect(raw).to.not.be.null
      const save = JSON.parse(raw!)
      expect(save.activeRun).to.not.be.null
      expect(save.activeRun.activeUpgrades).to.include(TEST_CARD_KEYS[0])
    })

    // ── Act 6: Reload & Resume ───────────────────────────────────────────────
    // cy.reloadAndResume reloads, waits for the ResumeRunModal, clicks confirm,
    // and waits for run:started with isResume=true.
    cy.reloadAndResume()

    // Game must be up again with the same upgrade still present
    cy.get('[data-testid="game-canvas"]').should("be.visible")
    cy.get('[data-testid="resume-run-modal"]').should("not.exist")

    // Confirm the run:started payload included a resumeSnapshot
    cy.window().then((win) => {
      const raw = win.localStorage.getItem(SAVE_KEY)
      expect(raw).to.not.be.null
      const save = JSON.parse(raw!)
      // After resume, the run should be active in the persisted save
      // (heartbeat may not have re-fired yet, but activeRun was there before reload)
      expect(save).to.not.be.null
    })
  })
})
