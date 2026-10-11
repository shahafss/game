/// <reference types="cypress" />
import type { BridgeEventKey, BridgeEventMap } from "../../src/types/events"
import type { MidRunSnapshot } from "../../src/types/save"
import { getBridge } from "./bridge"

// Rules for every helper below (research R7):
//  - No `cy.*` command runs inside a Promise executor or a bridge callback.
//  - Register the bridge listener BEFORE the action that triggers the event, keep the
//    resulting Promise in a local variable, issue the cy action, then `cy.wrap(promise)`.
//  - Bridge emits are synchronous, so a listener registered earlier always sees the event.

const RUN_START_TIMEOUT_MS = 15000
const HEARTBEAT_TIMEOUT_MS = 10000
const LEVEL_UP_TIMEOUT_MS = 8000
const COOLDOWN_TIMEOUT_MS = 5000

const LEVEL_UP_MODAL_SELECTOR = '[data-testid="levelup-modal"]'
const LEVEL_UP_CARD_PREFIX = "levelup-card-"

/** Resolves with the payload of the next `event`. Registers the listener immediately. */
const nextBridgeEvent = <K extends BridgeEventKey>(
  win: Window,
  event: K
): Promise<BridgeEventMap[K]> =>
  new Promise<BridgeEventMap[K]>((resolve) => {
    getBridge(win).once(event, resolve)
  })

/**
 * Captures the first `run:heartbeat` snapshot synchronously into `holder.snapshot`.
 * `beginRun()` saves its first heartbeat before it emits `run:started`, so by the time
 * `run:started` resolves the holder is already filled.
 */
interface SnapshotHolder {
  snapshot: MidRunSnapshot | null
  stop: () => void
}

const captureFirstHeartbeat = (win: Window): SnapshotHolder => {
  const holder: SnapshotHolder = { snapshot: null, stop: () => undefined }
  holder.stop = getBridge(win).on("run:heartbeat", ({ snapshot }) => {
    if (holder.snapshot === null) holder.snapshot = snapshot
  })
  return holder
}

// ─── Bridge helpers (window.__bridge__ is exposed by PhaserBridge in dev/test) ──

/**
 * Register a one-shot listener on the bridge and yield the payload of the next event.
 * Use: cy.bridgeOn("run:started").then((payload) => ...)
 */
Cypress.Commands.add("bridgeOn", <K extends BridgeEventKey>(event: K) => {
  return cy.window().then((win) => nextBridgeEvent(win, event))
})

/** Emit a bridge event from the test. */
Cypress.Commands.add(
  "bridgeEmit",
  <K extends BridgeEventKey>(event: K, payload: BridgeEventMap[K]) => {
    cy.window().then((win) => {
      getBridge(win).emit(event, payload)
    })
  }
)

/**
 * Select a hero in the lobby carousel. The carousel renders every hero three times (loop
 * illusion), so `hero-card-<id>` matches 3 buttons; click the first visible one and wait until
 * the copy at the centre reports aria-pressed="true".
 */
Cypress.Commands.add("selectHero", (heroId: string) => {
  const cardSelector = `[data-testid="hero-card-${heroId}"]`
  cy.get(`${cardSelector}:visible`).first().click()
  cy.get(`${cardSelector}[aria-pressed="true"]`).should("have.length", 1)
})

/**
 * Click START BATTLE for the given heroId (defaults to warrior) and wait for run:started.
 * Also aliases the first heartbeat snapshot of the run as `@startSnapshot`. Fails when the
 * game emitted no `run:heartbeat` before `run:started`.
 */
Cypress.Commands.add("startRun", ({ heroId = "warrior" } = {}) => {
  cy.selectHero(heroId)

  let started: Promise<BridgeEventMap["run:started"]>
  let firstSnapshot: SnapshotHolder
  cy.window().then((win) => {
    started = nextBridgeEvent(win, "run:started")
    firstSnapshot = captureFirstHeartbeat(win)
  })
  cy.get('[data-testid="start-battle"]').click()
  cy.then(() => cy.wrap(started, { timeout: RUN_START_TIMEOUT_MS }))

  cy.then(() => {
    firstSnapshot.stop()
    // beginRun() must save and emit a heartbeat before run:started (FR-005).
    expect(firstSnapshot.snapshot, "run:heartbeat emitted before run:started").to.not.equal(null)
    return cy.wrap(firstSnapshot.snapshot)
  }).as("startSnapshot")
  cy.get('[data-testid="game-canvas"]').should("be.visible")
})

/**
 * Open the pause menu via the bridge, click Restart and wait for the restarted run.
 * Yields the restarted run's first heartbeat snapshot (saved by beginRun before run:started)
 * and asserts it belongs to a fresh run. The wave alone cannot tell a stale heartbeat of the
 * old run from a fresh one, because the old run is also at wave 1. `beginRun()` resets
 * `runElapsedMs` to 0 and saves before any `update()`, so it is the only save with
 * `elapsedTime === 0`. Any heartbeat saved after the first frame, timer or level-up has
 * `elapsedTime > 0` (for example a timer heartbeat of the old run at about 3000 ms), so
 * `elapsedTime === 0` proves the snapshot is the restarted run's own. Needs the `pause-restart`
 * test id on the PauseOverlay Restart button.
 */
Cypress.Commands.add("restartRun", () => {
  let started: Promise<BridgeEventMap["run:started"]>
  let firstSnapshot: SnapshotHolder
  cy.window().then((win) => {
    getBridge(win).emit("cmd:pause", {})
  })
  cy.get('[data-testid="pause-restart"]').should("be.visible")
  // Register just before the restart click so only the restarted run's heartbeat is captured.
  cy.window().then((win) => {
    started = nextBridgeEvent(win, "run:started")
    firstSnapshot = captureFirstHeartbeat(win)
  })
  cy.get('[data-testid="pause-restart"]').click()
  cy.then(() => cy.wrap(started, { timeout: RUN_START_TIMEOUT_MS }))
  cy.then(() => {
    firstSnapshot.stop()
    // beginRun() must save and emit a heartbeat before run:started (FR-005).
    expect(firstSnapshot.snapshot, "run:heartbeat emitted before run:started").to.not.equal(null)
    const restartedSnapshot = firstSnapshot.snapshot as MidRunSnapshot
    expect(restartedSnapshot.currentWave, "restarted run starts at wave 1").to.equal(1)
    expect(restartedSnapshot.elapsedTime, "restarted run starts at elapsed time 0").to.equal(0)
    return cy.wrap(restartedSnapshot)
  })
})

/**
 * Yield the card keys of the open level-up offer.
 * If the modal is already open (a natural level-up from a real kill), read the keys from the
 * rendered cards and emit nothing: the paused scene would ignore the debug command.
 * Otherwise emit the dev-only `cmd:debug-grant-xp` and yield the keys of the real offer.
 */
Cypress.Commands.add("forceLevelUp", () => {
  // Check, listener registration and emit happen in one callback, so no game frame can run
  // between the modal check and the debug command.
  return cy.window().then({ timeout: LEVEL_UP_TIMEOUT_MS }, (win) => {
    const openCards = win.document.querySelectorAll(`[data-testid^="${LEVEL_UP_CARD_PREFIX}"]`)
    if (win.document.querySelector(LEVEL_UP_MODAL_SELECTOR) !== null) {
      return Promise.resolve(
        Array.from(openCards).map((element) =>
          (element.getAttribute("data-testid") ?? "").slice(LEVEL_UP_CARD_PREFIX.length)
        )
      )
    }
    const offer = nextBridgeEvent(win, "run:levelup-offer").then(({ cards }) =>
      cards.map((card) => card.cardKey)
    )
    getBridge(win).emit("cmd:debug-grant-xp", {})
    return offer
  })
})

/**
 * Wait for the next run:heartbeat event (fires after every save, every 3 s).
 * Yields the snapshot and exposes it as the alias "@heartbeat".
 */
Cypress.Commands.add("waitForHeartbeat", () => {
  let heartbeat: Promise<MidRunSnapshot>
  cy.window().then((win) => {
    heartbeat = nextBridgeEvent(win, "run:heartbeat").then(({ snapshot }) => snapshot)
  })
  cy.then(() => cy.wrap(heartbeat, { timeout: HEARTBEAT_TIMEOUT_MS })).as("heartbeat")
})

/**
 * Reload the page, assert the ResumeRunModal appears, then click confirm.
 * Waits for run:started and aliases the resumed run's first heartbeat snapshot as
 * `@startSnapshot`. Fails when no heartbeat was emitted before run:started.
 */
Cypress.Commands.add("reloadAndResume", () => {
  cy.reload()
  cy.get('[data-testid="resume-run-modal"]').should("be.visible")

  let started: Promise<BridgeEventMap["run:started"]>
  let firstSnapshot: SnapshotHolder
  cy.window().then((win) => {
    started = nextBridgeEvent(win, "run:started")
    firstSnapshot = captureFirstHeartbeat(win)
  })
  cy.get('[data-testid="resume-run-confirm"]').click()
  cy.then(() => cy.wrap(started, { timeout: RUN_START_TIMEOUT_MS }))

  cy.then(() => {
    firstSnapshot.stop()
    // beginRun() must save and emit a heartbeat before run:started (FR-005).
    expect(firstSnapshot.snapshot, "run:heartbeat emitted before run:started").to.not.equal(null)
    return cy.wrap(firstSnapshot.snapshot)
  }).as("startSnapshot")
})

/**
 * Emit the dev-only `cmd:debug-emit-cooldown` and yield the resulting
 * `run:special-cooldown` payload (works while paused).
 */
Cypress.Commands.add("requestCooldown", () => {
  return cy.window().then((win) => {
    const cooldown = nextBridgeEvent(win, "run:special-cooldown")
    getBridge(win).emit("cmd:debug-emit-cooldown", {})
    return cy.wrap(cooldown, { timeout: COOLDOWN_TIMEOUT_MS })
  })
})

/** Yield the payload of the first real `run:enemy-killed` emitted by the game. */
Cypress.Commands.add("waitForEnemyKill", ({ timeout }: { timeout: number }) => {
  let kill: Promise<BridgeEventMap["run:enemy-killed"]>
  cy.window().then((win) => {
    kill = nextBridgeEvent(win, "run:enemy-killed")
  })
  return cy.then(() => cy.wrap(kill, { timeout }))
})

// ─── TypeScript declarations ──────────────────────────────────────────────────
declare global {
  namespace Cypress {
    interface Chainable {
      bridgeOn<K extends BridgeEventKey>(event: K): Chainable<BridgeEventMap[K]>
      bridgeEmit<K extends BridgeEventKey>(event: K, payload: BridgeEventMap[K]): void
      selectHero(heroId: string): void
      startRun(opts?: { heroId?: string }): void
      restartRun(): Chainable<MidRunSnapshot>
      forceLevelUp(): Chainable<string[]>
      waitForHeartbeat(): Chainable<MidRunSnapshot>
      reloadAndResume(): void
      requestCooldown(): Chainable<BridgeEventMap["run:special-cooldown"]>
      waitForEnemyKill(opts: { timeout: number }): Chainable<BridgeEventMap["run:enemy-killed"]>
    }
  }
}

export {}
