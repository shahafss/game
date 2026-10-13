/**
 * Boss resume — a boss alive at reload is still alive after the resume (fix-boss-resume).
 * The first heartbeat of a resumed run is saved by beginRun() before any frame is simulated,
 * so the boss cannot have taken damage yet and its saved hp is exact. Later heartbeats are not
 * used: the boss reaches and can kill the hero within seconds, which ends the run.
 */

import type { MidRunSnapshot } from "../../src/types/save"
import { getBridge } from "../support/bridge"
import { buildSeedRunSnapshot, buildSeedSave, seedSave } from "../support/storage"

const BOSS_WAVE = 10
const SAVED_BOSS_HP = 500
const HERO_POSITION = { x: 400, y: 300 }
// Far enough from the hero that nothing touches it during the spec.
const BOSS_OFFSET_PX = 300

describe("Boss resume", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("restores a saved boss with its hp and keeps the boss wave", () => {
    const savedRun = buildSeedRunSnapshot({
      currentWave: BOSS_WAVE,
      heroPosition: HERO_POSITION,
      enemies: [
        {
          archetypeId: "boss",
          isElite: false,
          x: HERO_POSITION.x + BOSS_OFFSET_PX,
          y: HERO_POSITION.y,
          hp: SAVED_BOSS_HP,
        },
      ],
    })
    cy.visit("/", { onBeforeLoad: seedSave(buildSeedSave({ activeRun: savedRun })) })
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")

    let started: Promise<unknown>
    const first: { snapshot: MidRunSnapshot | null } = { snapshot: null }
    // run:wave-changed payloads seen from the first heartbeat on; the resume emits it more than once.
    const waveEvents: Array<{ wave: number; isBossWave: boolean }> = []
    const unsubscribers: Array<() => void> = []
    cy.window().then((win) => {
      started = new Promise((resolve) => {
        const bridge = getBridge(win)
        unsubscribers.push(
          bridge.on("run:heartbeat", ({ snapshot }) => {
            if (first.snapshot === null) first.snapshot = snapshot
          }),
          bridge.on("run:wave-changed", (payload) => waveEvents.push(payload)),
          bridge.on("run:started", () => resolve(true))
        )
      })
    })
    cy.get('[data-testid="resume-run-confirm"]').click()
    cy.then(() => cy.wrap(started, { timeout: 10000 }))

    cy.then(() => {
      const bosses = (first.snapshot?.enemies ?? []).filter((enemy) => enemy.archetypeId === "boss")
      expect(bosses, "bosses in the resumed heartbeat").to.have.length(1)
      expect(bosses[0].hp, "resumed boss hp").to.equal(SAVED_BOSS_HP)
      expect(bosses[0].x, "resumed boss x").to.be.closeTo(HERO_POSITION.x + BOSS_OFFSET_PX, 1)
      expect(first.snapshot?.currentWave, "resumed wave").to.equal(BOSS_WAVE)
    })

    // The re-broadcast after run:started is the last wave-changed event the HUD sees.
    cy.wrap(null).should(() => {
      expect(waveEvents[waveEvents.length - 1], "last run:wave-changed").to.deep.equal({
        wave: BOSS_WAVE,
        isBossWave: true,
      })
    })

    cy.then(() => unsubscribers.forEach((unsubscribe) => unsubscribe()))
  })
})
