/**
 * Happy-Path Smoke Test — six acts covering the full game seam:
 *   Boot → Run Start → Enemy Kill → Level Up → Heartbeat Save → Reload & Resume
 *
 * Anti-flake rules enforced here:
 *   - All waits use bridge events or testid visibility (never cy.wait(ms) for game logic)
 *   - The account and its gear are set up on the server BEFORE the app boots
 *   - Bridge event listeners are registered BEFORE the action that triggers them
 *   - Mobile viewport (390×844) is set in cypress.config.ts — all assertions are
 *     touch-friendly (no hover-only interactions)
 */

import type { MidRunSnapshot } from "../../src/types/save"
import { getBridge } from "../support/bridge"
import type { ItemId } from "../../src/types/ids"
import { readActiveRunRecord } from "../support/storage"

const KILL_TIMEOUT_MS = 20000

// Strong loadout so Act 3 gets a real kill quickly: a legendary bow at level 10 (the maximum
// item level, which the dev DTO accepts), equipped on the archer (a bow is the archer's weapon,
// feature 031). The hero stands still and the bow reaches enemies early. The kill now depends on
// enemy HP and is no longer a one-shot.
const STRONG_BOW_GRANT = { baseId: "dex_bow", rarity: "legendary" as const, level: 10 }

describe("Happy Path — Boot to Resume", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("completes the full happy path in one continuous flow", () => {
    // ── Act 1: Boot (a new account with the strong bow equipped on the archer) ─
    cy.devGrant({ items: [STRONG_BOW_GRANT] }).then((state) => {
      const bow = state.inventory.find((item) => item.baseId === STRONG_BOW_GRANT.baseId)
      expect(bow, "granted bow").to.not.equal(undefined)
      cy.playerAction({ type: "equip", itemId: bow?.id as ItemId, heroId: "archer" })
    })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")

    // Bridge test hook must be exposed (PhaserBridge exposes it in DEV mode)
    cy.window().its("__bridge__").should("exist")

    // ── Act 2: Run Start ─────────────────────────────────────────────────────
    // cmd:debug-grant-xp must be ignored before a run starts. Bridge emits are synchronous,
    // so the flag is final in the same callback.
    cy.window().then((win) => {
      let offerSeen = false
      const stop = getBridge(win).on("run:levelup-offer", () => {
        offerSeen = true
      })
      getBridge(win).emit("cmd:debug-grant-xp", {})
      stop()
      expect(offerSeen, "level-up offer before the run started").to.equal(false)
    })

    // cy.startRun registers run:started BEFORE clicking start-battle so we
    // never miss the event even on fast hardware.
    cy.startRun({ heroId: "archer" })

    // The first heartbeat of the run (saved by beginRun before run:started) is a fresh start.
    cy.get("@startSnapshot").then((snapshotRaw) => {
      const snapshot = snapshotRaw as unknown as MidRunSnapshot | null
      expect(snapshot, "first heartbeat snapshot").to.not.equal(null)
      expect(snapshot?.currentLevel).to.equal(1)
      expect(snapshot?.currentXp).to.equal(0)
    })

    // Canvas is rendered with non-zero dimensions (Phaser actually painted)
    cy.get('[data-testid="game-canvas"] canvas').should(($c) => {
      const canvas = $c[0] as HTMLCanvasElement
      expect(canvas.width).to.be.greaterThan(0)
      expect(canvas.height).to.be.greaterThan(0)
    })

    // ── Act 3: Enemy Kill ────────────────────────────────────────────────────
    // A real kill emitted by the game (the stationary hero's strong bow fires at range).
    cy.waitForEnemyKill({ timeout: KILL_TIMEOUT_MS })

    // ── Act 4: Level Up ──────────────────────────────────────────────────────
    // cy.forceLevelUp uses an already-open natural offer, or emits the dev-only
    // cmd:debug-grant-xp, and yields the offered card keys.
    cy.forceLevelUp().then((offeredKeys) => {
      const pickedKey = offeredKeys[0]
      expect(pickedKey, "first offered card key").to.be.a("string").and.not.be.empty

      // Modal must be visible before we click (Cypress retries until timeout)
      cy.get('[data-testid="levelup-modal"]').should("be.visible")
      cy.get(`[data-testid="levelup-card-${pickedKey}"]`).click()

      // After pick: modal gone, game running (canvas still visible)
      cy.get('[data-testid="levelup-modal"]').should("not.exist")
      cy.get('[data-testid="game-canvas"]').should("be.visible")

      // ── Act 5: Heartbeat Save ──────────────────────────────────────────────
      // The next heartbeat must carry the upgrade we just picked.
      cy.waitForHeartbeat()
      cy.get("@heartbeat").then((snapshotRaw) => {
        const snapshot = snapshotRaw as unknown as MidRunSnapshot
        expect(snapshot.activeUpgrades).to.include(pickedKey)
      })

      // The run record in the browser carries the pick too (retries until it is written), and
      // the server still has the run active.
      cy.window().should((win) => {
        expect(readActiveRunRecord(win)?.snapshot?.activeUpgrades).to.include(pickedKey)
      })
      cy.playerState().then((state) => {
        expect(state.activeRunRef, "active run on the server").to.not.equal(null)
      })

      // ── Act 6: Reload & Resume ─────────────────────────────────────────────
      cy.reloadAndResume()

      // Game must be up again and the resume modal gone
      cy.get('[data-testid="game-canvas"]').should("be.visible")
      cy.get('[data-testid="resume-run-modal"]').should("not.exist")

      // The resumed run's first heartbeat still carries the picked upgrade
      cy.get("@startSnapshot").then((snapshotRaw) => {
        const snapshot = snapshotRaw as unknown as MidRunSnapshot | null
        expect(snapshot, "resumed run's first heartbeat").to.not.equal(null)
        expect(snapshot?.activeUpgrades).to.include(pickedKey)
      })
    })
  })
})
