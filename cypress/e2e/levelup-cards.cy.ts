/**
 * Level-up screen at the Vue/Phaser seam (feature 030, US2: the build strip).
 *
 * A card picked on one level-up shows up in the build strip of the next one. The strip is fed by
 * the `build` the game sends with the offer, so this crosses the seam end to end.
 *
 * Anti-flake rules: the bridge listener is registered before the click, every wait is a bridge
 * event or a retrying assertion, and the account is created on the server before the app boots.
 */

import type { BridgeEventMap } from "../../src/types/events"
import { getBridge } from "../support/bridge"

const LEVEL_UP_APPLIED_TIMEOUT_MS = 8000
const PAUSE_WAIT_MS = 1500
const PAUSE_MAX_TRIES = 3

/**
 * Pause the run robustly: the scene ignores `cmd:pause` while a level-up offer holds it paused (and
 * the cards only show 250 ms after the offer). The listener is registered in the same callback as
 * the emit; if `run:paused` has not arrived shortly, an open offer is answered and the emit repeats.
 */
const pauseRun = (triesLeft: number): void => {
  const outcome = { paused: false }
  cy.window().then((win) => {
    const bridge = getBridge(win)
    return new Cypress.Promise<void>((resolve) => {
      const stop = bridge.once("run:paused", () => {
        outcome.paused = true
        resolve()
      })
      bridge.emit("cmd:pause", {})
      setTimeout(() => {
        stop()
        resolve()
      }, PAUSE_WAIT_MS)
    })
  })
  cy.then(() => {
    if (outcome.paused) return
    expect(triesLeft, "pause tries left").to.be.greaterThan(1)
    cy.answerLevelUpIfOpen()
    pauseRun(triesLeft - 1)
  })
}

describe("Level-up cards: build strip", () => {
  beforeEach(() => {
    cy.newGuestSession()
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })
  })

  it("shows a picked skill in the strip of the next level-up", () => {
    cy.forceLevelUp().then((offeredKeys) => {
      const pickedKey = offeredKeys[0]
      expect(pickedKey, "first offered card key").to.be.a("string").and.not.be.empty

      // The listener is registered before the click, so the event cannot be missed.
      let applied: Promise<BridgeEventMap["run:levelup-applied"]> | null = null
      cy.window().then((win) => {
        applied = new Promise((resolve) => {
          getBridge(win).once("run:levelup-applied", resolve)
        })
      })
      cy.get('[data-testid="levelup-modal"]').should("be.visible")
      cy.get(`[data-testid="levelup-card-${pickedKey}"]`).click()
      cy.then(() => cy.wrap(applied, { timeout: LEVEL_UP_APPLIED_TIMEOUT_MS }))
      cy.get('[data-testid="levelup-modal"]').should("not.exist")

      // The scene resumes a frame after the pick, and the dev XP grant is ignored while it is
      // paused, so the next heartbeat (saved by a running scene) comes first.
      cy.waitForHeartbeat()

      // The next level-up carries the pick in its build
      cy.forceLevelUp()
      cy.get('[data-testid="levelup-modal"]').should("be.visible")
      cy.get('[data-testid="build-strip"]').should("be.visible")
      cy.get(`[data-testid^="build-slot-"][data-card-key="${pickedKey}"]`)
        .should("have.length", 1)
        .and("have.attr", "data-level", "1")
    })
  })

  // Feature 030 Revision 1 (FR-032): the Pause screen lists the picked skill as an icon with a tooltip.
  it("lists a picked skill as an icon with a tooltip on the Pause screen", () => {
    cy.forceLevelUp().then((offeredKeys) => {
      const pickedKey = offeredKeys[0]
      let applied: Promise<BridgeEventMap["run:levelup-applied"]> | null = null
      cy.window().then((win) => {
        applied = new Promise((resolve) => {
          getBridge(win).once("run:levelup-applied", resolve)
        })
      })
      cy.get('[data-testid="levelup-modal"]').should("be.visible")
      // The catalog title as the card shows it (the catalog itself needs the "@/" alias, which
      // the Cypress bundler does not resolve)
      const pickedCard = { name: "" }
      cy.get(`[data-testid="levelup-card-${pickedKey}"] [data-testid="card-name"]`)
        .invoke("text")
        .then((name) => {
          pickedCard.name = name.trim()
        })
      cy.get(`[data-testid="levelup-card-${pickedKey}"]`).click()
      cy.then(() => cy.wrap(applied, { timeout: LEVEL_UP_APPLIED_TIMEOUT_MS }))
      cy.get('[data-testid="levelup-modal"]').should("not.exist")

      pauseRun(PAUSE_MAX_TRIES)

      // An extra answered offer may have raised the level, so only a lower bound is asserted
      cy.get(`[data-testid="acquired-skill-icon"][data-card-key="${pickedKey}"]`)
        .should("be.visible")
        .invoke("attr", "data-level")
        .then((level) => expect(Number(level)).to.be.at.least(1))
      // The tooltip closes by itself after 1 s (FR-030). Only the timer functions are faked, so the
      // game keeps running and the auto-close cannot race the assertions.
      cy.clock(Date.now(), ["setTimeout", "clearTimeout"])
      cy.get(`[data-testid="acquired-skill-icon"][data-card-key="${pickedKey}"]`).click()
      cy.get('[data-testid="acquired-skill-tooltip"]').should(
        "have.attr",
        "data-card-key",
        pickedKey
      )
      // The tooltip names the skill as the card did
      cy.then(() => {
        expect(pickedCard.name, "picked card name").to.not.be.empty
        cy.get('[data-testid="acquired-skill-tooltip-name"]').should("have.text", pickedCard.name)
      })
      // Let the auto-close fire, then restore the real timers for the rest of the spec
      cy.tick(1100)
      // Feature 030 Revision 3: Vue starts the faked leave timer only after two real animation frames
      cy.window().then(
        (win) =>
          new Cypress.Promise<void>((resolve) =>
            win.requestAnimationFrame(() =>
              win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve()))
            )
          )
      )
      cy.tick(300)
      cy.get('[data-testid="acquired-skill-tooltip"]').should("not.exist")
      cy.clock().then((clock) => clock.restore())

      cy.get('[data-testid="pause-resume"]').click()
      cy.get('[data-testid="pause-resume"]').should("not.exist")
    })
  })
})
