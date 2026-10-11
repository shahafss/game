/**
 * Happy-Path Smoke Test — six acts covering the full game seam:
 *   Boot → Run Start → Enemy Kill → Level Up → Heartbeat Save → Reload & Resume
 *
 * Anti-flake rules enforced here:
 *   - All waits use bridge events or testid visibility (never cy.wait(ms) for game logic)
 *   - The save is seeded BEFORE the app boots (onBeforeLoad), never after cy.visit
 *   - Bridge event listeners are registered BEFORE the action that triggers them
 *   - Mobile viewport (390×844) is set in cypress.config.ts — all assertions are
 *     touch-friendly (no hover-only interactions)
 */

import type { MidRunSnapshot } from "../../src/types/save"
import { getBridge } from "../support/bridge"
import { buildSeedSave, buildWeaponItem, readSave, seedSave } from "../support/storage"

const KILL_TIMEOUT_MS = 20000

// Strong loadout so Act 3 gets a real kill quickly and deterministically: a bow with huge
// damage (resolveEquippedWeapon reads it from baseStats.atk) and 520 px range, which reaches
// enemies early. No change to src/ is needed for this.
const STRONG_BOW = buildWeaponItem("bow", { baseStats: { atk: 9999, attackSpeed: 2 } })

describe("Happy Path — Boot to Resume", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("completes the full happy path in one continuous flow", () => {
    // ── Act 1: Boot (seeded save with the strong bow equipped on the warrior) ─
    const seededSave = buildSeedSave({
      inventory: [STRONG_BOW],
      heroEquipment: { warrior: { weapon: STRONG_BOW.id } },
    })
    cy.visit("/", { onBeforeLoad: seedSave(seededSave) })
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
    cy.startRun({ heroId: "warrior" })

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

      // The save must land in storage too (retries: the write is debounced by 250 ms).
      cy.window().should((win) => {
        expect(readSave(win)?.activeRun?.activeUpgrades).to.include(pickedKey)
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
