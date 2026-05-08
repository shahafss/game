/// <reference types="cypress" />
import type { BridgeEventKey, BridgeEventMap } from "../../src/types/events"
import type { MidRunSnapshot } from "../../src/types/save"
import type { SkillCard } from "../../src/types/skills"

// ─── Bridge helpers (window.__bridge__ is exposed by PhaserBridge in dev/test) ──

/**
 * Register a one-shot listener on the bridge and return a Cypress alias
 * that resolves with the payload when the event fires.
 * Use: cy.bridgeOn("run:started").as("started"); cy.get("@started")
 */
Cypress.Commands.add("bridgeOn", <K extends BridgeEventKey>(event: K) => {
  return cy.window().then((win) => {
    const bridge = (win as unknown as { __bridge__: { once: <E extends BridgeEventKey>(e: E, h: (p: BridgeEventMap[E]) => void) => void } }).__bridge__
    return new Cypress.Promise<BridgeEventMap[K]>((resolve) => {
      bridge.once(event, (payload) => resolve(payload as BridgeEventMap[K]))
    })
  })
})

/**
 * Emit a bridge event from the test.
 */
Cypress.Commands.add("bridgeEmit", <K extends BridgeEventKey>(event: K, payload: BridgeEventMap[K]) => {
  cy.window().then((win) => {
    const bridge = (win as unknown as { __bridge__: { emit: <E extends BridgeEventKey>(e: E, p: BridgeEventMap[E]) => void } }).__bridge__
    bridge.emit(event, payload)
  })
})

/**
 * Click START BATTLE for the given heroId (defaults to warrior).
 * Waits for run:started before resolving.
 */
Cypress.Commands.add("startRun", ({ heroId = "warrior" } = {}) => {
  cy.get(`[data-testid="hero-card-${heroId}"]`).click()
  // Register the run:started listener BEFORE clicking start so we don't miss it
  cy.window().then((win) => {
    const bridge = (win as unknown as { __bridge__: { once: <K extends BridgeEventKey>(e: K, h: (p: BridgeEventMap[K]) => void) => void } }).__bridge__
    return new Cypress.Promise<void>((resolve) => {
      bridge.once("run:started", () => resolve())
      cy.get('[data-testid="start-battle"]').click()
    })
  })
  cy.get('[data-testid="game-canvas"]').should("be.visible")
})

/**
 * Emit a synthetic run:enemy-killed event via the bridge.
 * The HUD kill counter should increment.
 */
Cypress.Commands.add("killEnemyViaBridge", (opts = { x: 100, y: 100, xp: 5 }) => {
  cy.bridgeEmit("run:enemy-killed", opts)
})

/**
 * Force a level-up offer by emitting run:levelup-offer with deterministic cards.
 * Pass real cardKeys from the game's SKILL_CATALOG for a realistic test.
 */
Cypress.Commands.add("forceLevelUp", (cardKeys: string[] = ["base_arrow_dmg", "base_arrow_count", "base_arrow_pierce"]) => {
  cy.window().then((win) => {
    const bridge = (win as unknown as { __bridge__: { emit: <K extends BridgeEventKey>(e: K, p: BridgeEventMap[K]) => void } }).__bridge__
    // Build minimal SkillCard shapes for the modal
    const cards: SkillCard[] = cardKeys.map((cardKey) => ({
      id: `test-${cardKey}` as SkillCard["id"],
      cardKey,
      title: cardKey,
      description: `Test card: ${cardKey}`,
      rarity: "common" as const,
      effect: { kind: "stat-bonus" as const, bonuses: { atk: 1 } },
      weight: 1,
      level: 1,
      maxLevel: 5,
      isMega: false,
    }))
    bridge.emit("run:levelup-offer", { cards })
  })
})

/**
 * Wait for the next run:heartbeat event (fires every 3s, first is immediate).
 * Returns the snapshot via a Cypress alias "@heartbeat".
 */
Cypress.Commands.add("waitForHeartbeat", () => {
  cy.window().then((win) => {
    const bridge = (win as unknown as { __bridge__: { once: <K extends BridgeEventKey>(e: K, h: (p: BridgeEventMap[K]) => void) => void } }).__bridge__
    return new Cypress.Promise<MidRunSnapshot>((resolve) => {
      bridge.once("run:heartbeat", ({ snapshot }) => resolve(snapshot))
    })
  }).as("heartbeat")
})

/**
 * Reload the page and assert the ResumeRunModal appears, then click confirm.
 * Waits for run:started with isResume:true before resolving.
 */
Cypress.Commands.add("reloadAndResume", () => {
  cy.reload()
  cy.get('[data-testid="resume-run-modal"]').should("be.visible")
  cy.window().then((win) => {
    const bridge = (win as unknown as { __bridge__: { once: <K extends BridgeEventKey>(e: K, h: (p: BridgeEventMap[K]) => void) => void } }).__bridge__
    return new Cypress.Promise<void>((resolve) => {
      bridge.once("run:started", () => resolve())
      cy.get('[data-testid="resume-run-confirm"]').click()
    })
  })
})

// ─── TypeScript declarations ──────────────────────────────────────────────────
declare global {
  namespace Cypress {
    interface Chainable {
      bridgeOn<K extends BridgeEventKey>(event: K): Chainable<BridgeEventMap[K]>
      bridgeEmit<K extends BridgeEventKey>(event: K, payload: BridgeEventMap[K]): void
      startRun(opts?: { heroId?: string }): void
      killEnemyViaBridge(opts?: { x: number; y: number; xp: number }): void
      forceLevelUp(cardKeys?: string[]): void
      waitForHeartbeat(): void
      reloadAndResume(): void
    }
  }
}

export {}
