/**
 * Special skill cooldown at the Vue/Phaser seam (US3, FR-010 to FR-013, SC-004).
 *
 * The game owns the cooldown: it counts play time only, so it freezes while the game is
 * paused (pause menu or level-up offer), and every new, restarted or resumed run starts ready.
 *
 * Anti-flake rules: bridge listeners are registered before the action that triggers them, the
 * save is never written after boot, and every wait is a bridge event, a frame signal or a
 * retrying assertion. The one fixed wait is the documented FR-011 stimulus (real time passing
 * while the game is paused).
 */

import type { BridgeEventMap } from "../../src/types/events"
import { getBridge } from "../support/bridge"
import { readSave } from "../support/storage"

type CooldownPayload = BridgeEventMap["run:special-cooldown"]

/** Longest cooldown drift allowed between two paused readings: one frame at 30 fps (SC-004). */
const MAX_PAUSED_DRIFT_MS = 34
/** Real time that passes while the game is paused; the stimulus for FR-011. */
const PAUSED_REAL_TIME_MS = 1500
const NEXT_EVENT_TIMEOUT_MS = 5000
const RUN_START_TIMEOUT_MS = 15000

interface CooldownRecorder {
  events: CooldownPayload[]
  /** For every `run:started`, the index in `events` where the following events begin. */
  runStartIndexes: number[]
  stop: () => void
}

/** Records every `run:special-cooldown` payload and marks where each run started. */
const recordCooldown = (win: Window): CooldownRecorder => {
  const bridge = getBridge(win)
  const recorder: CooldownRecorder = { events: [], runStartIndexes: [], stop: () => undefined }
  const stopStarted = bridge.on("run:started", () => {
    recorder.runStartIndexes.push(recorder.events.length)
  })
  const stopCooldown = bridge.on("run:special-cooldown", (payload) => {
    recorder.events.push(payload)
  })
  recorder.stop = () => {
    stopStarted()
    stopCooldown()
  }
  return recorder
}

/** The first cooldown event emitted after the most recent `run:started`, if any. */
const firstEventAfterLatestStart = (recorder: CooldownRecorder): CooldownPayload | undefined => {
  const startIndex = recorder.runStartIndexes[recorder.runStartIndexes.length - 1]
  return startIndex === undefined ? undefined : recorder.events[startIndex]
}

/** Emits `cmd:use-special-skill` once. */
const useSpecialSkill = (): void => {
  cy.window().then((win) => {
    getBridge(win).emit("cmd:use-special-skill", {})
  })
}

/**
 * Phaser 4 queues `scene.pause()` until the next SceneManager step, so wait for two animation
 * frames before reading a paused cooldown. This waits on a frame signal, not a fixed delay.
 */
const waitForTwoFrames = (): void => {
  cy.window().then((win) => {
    return new Promise<void>((resolve) => {
      win.requestAnimationFrame(() => {
        win.requestAnimationFrame(() => resolve())
      })
    })
  })
}

/**
 * While the game is paused: read the cooldown (R1), let real time pass, read it again (R2) and
 * assert it did not move by more than one frame. Yields R2.
 */
const assertCooldownFrozen = (): Cypress.Chainable<CooldownPayload> => {
  waitForTwoFrames()
  return cy.requestCooldown().then((first) => {
    expect(first.remainingMs, "cooldown reading right after pausing").to.be.greaterThan(0)
    // The passage of real time is the FR-011 stimulus here, not a wait for game logic.
    cy.wait(PAUSED_REAL_TIME_MS)
    return cy.requestCooldown().then((second) => {
      expect(second.remainingMs, "cooldown reading after real time passed").to.be.greaterThan(0)
      expect(
        first.remainingMs - second.remainingMs,
        "cooldown progress while paused"
      ).to.be.at.most(MAX_PAUSED_DRIFT_MS)
      return second
    })
  })
}

describe("Special skill cooldown", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
  })

  it("starts ready, accepts one activation, and freezes while paused (FR-010, FR-011, FR-013)", () => {
    let recorder: CooldownRecorder
    cy.window().then((win) => {
      recorder = recordCooldown(win)
    })
    cy.startRun()

    // The first event after run:started reports a ready skill.
    cy.then(() => {
      expect(
        firstEventAfterLatestStart(recorder),
        "first cooldown event of the run"
      ).to.deep.include({
        remainingMs: 0,
      })
    })

    // Two activations back to back: the game accepts one and rejects the other.
    cy.window().then((win) => {
      const eventsBefore = recorder.events.length
      getBridge(win).emit("cmd:use-special-skill", {})
      getBridge(win).emit("cmd:use-special-skill", {})
      const activationEvents = recorder.events.slice(eventsBefore)
      expect(activationEvents, "events for two back-to-back activations").to.have.length(1)
      expect(activationEvents[0].remainingMs).to.equal(activationEvents[0].cooldownMs)
    })

    // Pause menu: the cooldown freezes.
    cy.bridgeEmit("cmd:pause", {})
    assertCooldownFrozen().then((frozen) => {
      // Debug XP is ignored while paused: bridge emits are synchronous, so the flag is final
      // in the same callback.
      cy.window().then((win) => {
        let offerSeen = false
        const stop = getBridge(win).on("run:levelup-offer", () => {
          offerSeen = true
        })
        getBridge(win).emit("cmd:debug-grant-xp", {})
        stop()
        expect(offerSeen, "level-up offer while paused").to.equal(false)
      })

      // Resume: the cooldown counts again.
      let nextProgress: Promise<CooldownPayload>
      cy.window().then((win) => {
        nextProgress = new Promise<CooldownPayload>((resolve) => {
          getBridge(win).once("run:special-cooldown", resolve)
        })
        getBridge(win).emit("cmd:resume", {})
      })
      cy.then(() =>
        cy.wrap<Promise<CooldownPayload>, CooldownPayload>(nextProgress, {
          timeout: NEXT_EVENT_TIMEOUT_MS,
        })
      ).then((progressEvent) => {
        expect(progressEvent.remainingMs, "progress after resume").to.be.lessThan(
          frozen.remainingMs
        )
      })
    })
  })

  it("freezes while a level-up offer is open (FR-011)", () => {
    cy.startRun()
    useSpecialSkill()

    cy.forceLevelUp().then((offeredKeys) => {
      expect(offeredKeys[0], "first offered card key").to.be.a("string").and.not.be.empty
      assertCooldownFrozen()
      cy.get(`[data-testid="levelup-card-${offeredKeys[0]}"]`).click()
      cy.get('[data-testid="levelup-modal"]').should("not.exist")
    })
  })

  it("starts a restarted run ready (FR-013)", () => {
    let recorder: CooldownRecorder
    cy.window().then((win) => {
      recorder = recordCooldown(win)
    })
    cy.startRun()

    // Wait until the skill is ready, then use it and make sure it is really cooling down.
    cy.wrap(null).should(() => {
      expect(
        recorder.events.some((event) => event.remainingMs === 0),
        "a ready cooldown event"
      ).to.equal(true)
    })
    useSpecialSkill()
    cy.wrap(null).should(() => {
      expect(
        recorder.events.some((event) => event.remainingMs === event.cooldownMs),
        "an activation cooldown event"
      ).to.equal(true)
    })

    cy.restartRun()
    cy.then(() => {
      expect(
        firstEventAfterLatestStart(recorder),
        "first cooldown event after the restart"
      ).to.deep.include({ remainingMs: 0 })
      expect(recorder.runStartIndexes, "run starts seen").to.have.length(2)
    })
  })

  it("starts a resumed run ready (FR-013)", () => {
    cy.startRun()

    // Make sure the skill is cooling down, and that the run has been saved after that.
    useSpecialSkill()
    cy.requestCooldown().then((cooling) => {
      expect(cooling.remainingMs, "cooldown before the reload").to.be.greaterThan(0)
    })
    cy.waitForHeartbeat()
    cy.window().should((win) => {
      expect(readSave(win)?.activeRun, "saved active run").to.not.equal(null)
    })

    // Reload and resume. The recorder is registered on the new page before the resume click.
    cy.reload()
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")
    let recorder: CooldownRecorder
    let started: Promise<BridgeEventMap["run:started"]>
    cy.window().then((win) => {
      recorder = recordCooldown(win)
      started = new Promise<BridgeEventMap["run:started"]>((resolve) => {
        getBridge(win).once("run:started", resolve)
      })
    })
    cy.get('[data-testid="resume-run-confirm"]').click()
    cy.then(() => cy.wrap(started, { timeout: RUN_START_TIMEOUT_MS }))
    cy.then(() => {
      recorder.stop()
      expect(
        firstEventAfterLatestStart(recorder),
        "first cooldown event of the resumed run"
      ).to.deep.include({ remainingMs: 0 })
    })
  })
})
