/**
 * Special skill cooldown at the Vue/Phaser seam (US3, FR-010 to FR-013, SC-004).
 *
 * The game owns the cooldown: it counts play time only, so it freezes while the game is
 * paused (pause menu or level-up offer), and every new or restarted run starts ready. A resumed
 * run keeps the cooldown it was saved with (feature 038, FR-008): a reload is no longer a free
 * special skill refresh.
 *
 * Anti-flake rules: bridge listeners are registered before the action that triggers them, the
 * save is never written after boot, and every wait is a bridge event, a frame signal or a
 * retrying assertion. The one fixed wait is the documented FR-011 stimulus (real time passing
 * while the game is paused).
 */

import type { BridgeEventMap } from "../../src/types/events"
import type { MidRunSnapshot } from "../../src/types/save"
import { getBridge } from "../support/bridge"
import { readActiveRunRecord } from "../support/storage"

type CooldownPayload = BridgeEventMap["run:special-cooldown"]

/** Longest cooldown drift allowed between two paused readings: one frame at 30 fps (SC-004). */
const MAX_PAUSED_DRIFT_MS = 34
/** Real time that passes while the game is paused; the stimulus for FR-011. */
const PAUSED_REAL_TIME_MS = 1500
const NEXT_EVENT_TIMEOUT_MS = 5000
const RUN_START_TIMEOUT_MS = 15000
/** Void Blink targeting lasts 2 s of play time (FR-020); the E2E lower bound allows jitter. */
const MIN_TARGETING_ELAPSED_MS = 1900
/** Phaser game time can run slower than wall time, so the wait for the auto-blink is generous. */
const AUTO_BLINK_TIMEOUT_MS = 15000
/** The idle hero can be nudged by enemy contact, so the landing distance bound is loose. */
const MIN_AUTO_BLINK_DISTANCE_PX = 150
/** How far the resumed run's first cooldown reading may be from the saved one (feature 038). */
const RESTORED_COOLDOWN_TOLERANCE_MS = 1000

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

interface AutoBlinkWatcher {
  /** Wall-clock time (taken inside the listener) of the first progress event, or null. */
  autoBlinkedAt: number | null
  /**
   * Resolves with `autoBlinkedAt`. Rejects at once when a level-up offer arrives while
   * targeting is still open: a natural level-up pauses the scene and ruins the timing.
   */
  whenBlinked: Promise<number>
}

/**
 * Watches for the automatic Void Blink: the Mage's cooldown is held at its full length while
 * targeting is open, so the first event with 0 < remainingMs < cooldownMs is the first
 * progress event after the blink fired. Both listeners are removed once the promise settles.
 */
const watchAutoBlink = (win: Window): AutoBlinkWatcher => {
  const bridge = getBridge(win)
  let stopListening = (): void => undefined
  const watcher: AutoBlinkWatcher = {
    autoBlinkedAt: null,
    whenBlinked: Promise.resolve(0),
  }
  watcher.whenBlinked = new Promise<number>((resolve, reject) => {
    const stopCooldown = bridge.on("run:special-cooldown", (payload) => {
      if (
        watcher.autoBlinkedAt === null &&
        payload.remainingMs > 0 &&
        payload.remainingMs < payload.cooldownMs
      ) {
        watcher.autoBlinkedAt = Date.now()
        resolve(watcher.autoBlinkedAt)
      }
    })
    const stopLevelUp = bridge.on("run:levelup-offer", () => {
      // A level-up after the blink is harmless: only targeting must stay uninterrupted.
      if (watcher.autoBlinkedAt === null) reject(new Error("level-up during targeting"))
    })
    stopListening = () => {
      stopCooldown()
      stopLevelUp()
    }
  })
  // Unsubscribe once settled, and mark a rejection as handled so it cannot surface as an
  // unhandled rejection before the test awaits it.
  watcher.whenBlinked.then(stopListening, stopListening)
  return watcher
}

/**
 * Waits for the automatic blink and yields its wall-clock time. No upper bound beyond the
 * timeout: game time can run slower than wall time, and the exact limit is proven by the
 * unit tests. A level-up during targeting fails the test at once.
 */
const waitForAutoBlink = (getWatcher: () => AutoBlinkWatcher): Cypress.Chainable<number> =>
  cy.then(() =>
    cy.wrap<Promise<number>, number>(getWatcher().whenBlinked, { timeout: AUTO_BLINK_TIMEOUT_MS })
  )

describe("Special skill cooldown", () => {
  beforeEach(() => {
    cy.newGuestSession()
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

  // Feature 038 (FR-008, US3 scenario 1): this test was "starts a resumed run ready (FR-013)". A
  // resume now restores the saved cooldown, so the ring shows the saved time left and the skill
  // cannot be used at once after Continue.
  it("resumes the special skill with its saved cooldown (feature 038, FR-008)", () => {
    cy.startRun()

    // Make sure the skill is cooling down, and that the run has been saved after that.
    useSpecialSkill()
    cy.requestCooldown().then((cooling) => {
      expect(cooling.remainingMs, "cooldown before the reload").to.be.greaterThan(0)
    })
    cy.waitForHeartbeat()
    cy.get<MidRunSnapshot>("@heartbeat").then((snapshot) => {
      expect(snapshot.specialCooldownMs, "cooldown in the save").to.be.greaterThan(0)
    })
    // Pause at once: the cooldown stops, and so does the heartbeat (it runs on game time), so no
    // later save can store a ready skill before the reload.
    cy.bridgeEmit("cmd:pause", {})
    waitForTwoFrames()
    // The run is saved in the browser (the record resumes it) and is active on the server.
    cy.window().should((win) => {
      expect(readActiveRunRecord(win)?.snapshot, "saved run snapshot").to.not.equal(null)
    })
    cy.playerState().then((state) => {
      expect(state.activeRunRef, "active run on the server").to.not.equal(null)
    })

    // Reload and resume. The recorder is registered on the new page before the resume click.
    cy.reload()
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")
    let recorder: CooldownRecorder
    let started: Promise<BridgeEventMap["run:started"]>
    let savedCooldownMs = 0
    cy.window().then((win) => {
      // The record the resume reads, taken while the modal is open: no later save can race it.
      const saved = readActiveRunRecord(win)?.snapshot?.specialCooldownMs
      expect(saved, "saved special cooldown").to.be.a("number").and.greaterThan(0)
      savedCooldownMs = saved ?? 0
      recorder = recordCooldown(win)
      started = new Promise<BridgeEventMap["run:started"]>((resolve) => {
        getBridge(win).once("run:started", resolve)
      })
    })
    cy.get('[data-testid="resume-run-confirm"]').click()
    cy.then(() => cy.wrap(started, { timeout: RUN_START_TIMEOUT_MS }))
    cy.window().then((win) => {
      const first = firstEventAfterLatestStart(recorder)
      expect(first, "first cooldown event of the resumed run").to.not.equal(undefined)
      expect(first?.remainingMs, "restored time left").to.be.closeTo(
        savedCooldownMs,
        RESTORED_COOLDOWN_TOLERANCE_MS
      )
      // Right after Continue the saved time has not run out: the game rejects the activation (no
      // event), as for a second activation back to back.
      const eventsBefore = recorder.events.length
      getBridge(win).emit("cmd:use-special-skill", {})
      expect(
        recorder.events.slice(eventsBefore),
        "events for an activation right after Continue"
      ).to.have.length(0)
      recorder.stop()
    })
  })

  it("auto-blinks the Mage when the 2 s targeting window runs out (FR-020, SC-007)", () => {
    cy.startRun({ heroId: "mage" })
    let startPosition: MidRunSnapshot["heroPosition"]
    cy.get<MidRunSnapshot>("@startSnapshot").then((snapshot) => {
      startPosition = snapshot.heroPosition
    })

    // The listener is registered before the command, so it cannot miss the blink.
    let watcher: AutoBlinkWatcher
    let activatedAt = 0
    cy.window().then((win) => {
      watcher = watchAutoBlink(win)
      activatedAt = Date.now()
      getBridge(win).emit("cmd:use-special-skill", {})
    })

    // No upper bound: game time can run slower than wall time; T035 proves the exact limit.
    waitForAutoBlink(() => watcher).then((blinkedAt) => {
      expect(
        blinkedAt - activatedAt,
        "time between activation and the automatic blink"
      ).to.be.at.least(MIN_TARGETING_ELAPSED_MS)
    })

    // The next heartbeat is saved after the blink, so it reports the landing position.
    cy.waitForHeartbeat()
    cy.get<MidRunSnapshot>("@heartbeat").then((snapshot) => {
      const distance = Math.hypot(
        snapshot.heroPosition.x - startPosition.x,
        snapshot.heroPosition.y - startPosition.y
      )
      expect(distance, "distance from the start position after the auto-blink").to.be.at.least(
        MIN_AUTO_BLINK_DISTANCE_PX
      )
    })
  })

  it("does not count paused time against the Void Blink targeting window (FR-020)", () => {
    cy.startRun({ heroId: "mage" })

    let watcher: AutoBlinkWatcher
    let activatedAt = 0
    cy.window().then((win) => {
      watcher = watchAutoBlink(win)
      activatedAt = Date.now()
      getBridge(win).emit("cmd:use-special-skill", {})
    })

    // Pause straight away; Phaser queues the pause, so wait for two animation frames.
    cy.bridgeEmit("cmd:pause", {})
    waitForTwoFrames()
    cy.requestCooldown().then((held) => {
      expect(held.remainingMs, "cooldown held while targeting is open").to.equal(held.cooldownMs)
    })

    // The passage of real time is the FR-020 stimulus here, not a wait for game logic.
    cy.wait(PAUSED_REAL_TIME_MS)
    cy.requestCooldown().then((held) => {
      expect(held.remainingMs, "cooldown still held after real time passed").to.equal(
        held.cooldownMs
      )
    })
    cy.then(() => {
      expect(watcher.autoBlinkedAt, "auto-blink while paused").to.equal(null)
    })

    cy.bridgeEmit("cmd:resume", {})
    waitForAutoBlink(() => watcher).then((blinkedAt) => {
      expect(
        blinkedAt - activatedAt,
        "time between activation and the automatic blink, including the paused time"
      ).to.be.at.least(MIN_TARGETING_ELAPSED_MS + PAUSED_REAL_TIME_MS - 100)
    })
  })
})
