/**
 * CI game clock diagnostic (research R13).
 *
 * The game clock can run far slower than wall time on a GPU-less CI runner, which makes
 * tests that wait for seconds of game time exceed their wall-clock timeouts. This spec
 * measures the game-time/wall-time ratio and the frame rate, and prints one line to the
 * terminal log so the numbers show up in the GitHub job log. It is a health signal, not a
 * gate: the only assertions are that the samples arrived and that wall time moved forward.
 *
 * Anti-flake rules: the bridge listener is registered before the wait, no `cy.*` command
 * runs inside the Promise executor or the bridge callback, and there is no numeric `cy.wait`.
 */

import { getBridge } from "../support/bridge"

/** Mirrors COMBAT_STATS_EMIT_INTERVAL_MS in src/game/scenes/RunScene.ts (game time between events). */
const COMBAT_STATS_EMIT_INTERVAL_MS = 500
const SAMPLE_COUNT = 7
const INTERVAL_COUNT = SAMPLE_COUNT - 1
/** Generous bound: the whole point is to measure a slow clock, not to fail on one. */
const SAMPLES_TIMEOUT_MS = 120000

interface ClockSample {
  wallMs: number
  fps: number
}

describe("CI game clock (diagnostic)", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
  })

  it("measures the game clock speed against wall time (diagnostic)", () => {
    cy.startRun()

    let samplesReady: Promise<ClockSample[]>
    cy.window().then((win) => {
      samplesReady = new Promise<ClockSample[]>((resolve) => {
        const samples: ClockSample[] = []
        const stop = getBridge(win).on("run:combat-stats", ({ fps }) => {
          samples.push({ wallMs: Date.now(), fps })
          if (samples.length >= SAMPLE_COUNT) {
            stop()
            resolve(samples)
          }
        })
      })
    })

    cy.then(() => cy.wrap(samplesReady, { timeout: SAMPLES_TIMEOUT_MS })).then((result) => {
      const clockSamples = result as ClockSample[]
      const gameMs = INTERVAL_COUNT * COMBAT_STATS_EMIT_INTERVAL_MS
      const wallMs = clockSamples[clockSamples.length - 1].wallMs - clockSamples[0].wallMs
      const speed = wallMs > 0 ? gameMs / wallMs : 0
      const fpsValues = clockSamples.map((sample) => sample.fps)
      const fpsMin = Math.min(...fpsValues)
      const fpsMax = Math.max(...fpsValues)
      const fpsAvg = fpsValues.reduce((sum, value) => sum + value, 0) / fpsValues.length

      const line =
        `[game-clock] speed=${speed.toFixed(2)} (${gameMs} ms game in ${wallMs} ms wall) ` +
        `fps min=${fpsMin} avg=${fpsAvg.toFixed(1)} max=${fpsMax}`
      cy.log(line)
      cy.task("log", line)

      expect(clockSamples, "combat-stats samples").to.have.length(SAMPLE_COUNT)
      expect(wallMs, "wall time between first and last sample").to.be.greaterThan(0)
    })
  })
})
