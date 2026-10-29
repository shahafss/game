/**
 * Boss resume — a run saved in the 10:00 boss fight resumes in that fight (fix-boss-resume,
 * feature 015 T033, FR-048, SC-008): the clock stays at 10:00 (paused), the arena keeps its
 * centre, and the boss is alive with its saved hp and no regular enemy. The first heartbeat of a resumed run is saved by beginRun() before any frame is simulated,
 * so the boss cannot have taken damage yet and its saved hp is exact. Later heartbeats are not
 * used: the boss reaches and can kill the hero within seconds, which ends the run.
 */

import type { BridgeEventMap } from "../../src/types/events"
import type { MidRunSnapshot } from "../../src/types/save"
import { getBridge } from "../support/bridge"
import { buildSeedRunSnapshot } from "../support/storage"
import { seedResumableRun } from "../support/server"

const BOSS_TIME_MS = 600_000
const BOSS_INDEX = 2
const SAVED_BOSS_HP = 500
const HERO_POSITION = { x: 400, y: 300 }
const ARENA_CENTRE = { x: 400, y: 300 }
const HUD_TIMER = '[data-testid="hud-timer"]'
const CLOCK_HOLD_MS = 3_000
// Far enough from the hero that nothing touches it during the spec.
const BOSS_OFFSET_PX = 300

describe("Boss resume", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("restores a saved boss with its hp and keeps the boss fight clock", () => {
    const savedRun = buildSeedRunSnapshot({
      stageTimeMs: BOSS_TIME_MS,
      bossIndex: BOSS_INDEX,
      phase: {
        kind: "bossFight",
        bossIndex: BOSS_INDEX,
        arenaX: ARENA_CENTRE.x,
        arenaY: ARENA_CENTRE.y,
      },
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
    seedResumableRun(savedRun)
    cy.visit("/")
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")

    let started: Promise<unknown>
    const first: { snapshot: MidRunSnapshot | null } = { snapshot: null }
    // run:stage-clock payloads seen from the first heartbeat on; the resume emits it more than once.
    const clockEvents: Array<BridgeEventMap["run:stage-clock"]> = []
    const unsubscribers: Array<() => void> = []
    cy.window().then((win) => {
      started = new Promise((resolve) => {
        const bridge = getBridge(win)
        unsubscribers.push(
          bridge.on("run:heartbeat", ({ snapshot }) => {
            if (first.snapshot === null) first.snapshot = snapshot
          }),
          bridge.on("run:stage-clock", (payload) => clockEvents.push(payload)),
          bridge.on("run:started", () => resolve(true))
        )
      })
    })
    cy.get('[data-testid="resume-run-confirm"]').click()
    cy.then(() => cy.wrap(started, { timeout: 10000 }))
    // The boss walks to the hero during the 3 s hold below; keep the hero alive so the run cannot
    // end first on a slow CI machine.
    cy.window().then((win) => {
      getBridge(win).emit("cmd:debug-invulnerable", {})
    })

    cy.then(() => {
      const bosses = (first.snapshot?.enemies ?? []).filter((enemy) => enemy.archetypeId === "boss")
      expect(bosses, "bosses in the resumed heartbeat").to.have.length(1)
      expect(bosses[0].hp, "resumed boss hp").to.equal(SAVED_BOSS_HP)
      expect(bosses[0].x, "resumed boss x").to.be.closeTo(HERO_POSITION.x + BOSS_OFFSET_PX, 1)
      expect(first.snapshot?.stageTimeMs, "resumed stage time").to.equal(BOSS_TIME_MS)
      expect(first.snapshot?.phase, "resumed phase").to.deep.equal({
        kind: "bossFight",
        bossIndex: BOSS_INDEX,
        arenaX: ARENA_CENTRE.x,
        arenaY: ARENA_CENTRE.y,
      })
      const regularEnemies = (first.snapshot?.enemies ?? []).filter(
        (enemy) => enemy.archetypeId !== "boss"
      )
      expect(regularEnemies, "regular enemies in the resumed heartbeat").to.have.length(0)
    })

    // The clock is paused by the fight: the timer shows the fight and does not move.
    cy.get(HUD_TIMER).should("contain.text", `BOSS ${BOSS_INDEX}/3`)
    cy.wait(CLOCK_HOLD_MS)
    cy.get(HUD_TIMER).should("contain.text", `BOSS ${BOSS_INDEX}/3`)
    cy.then(() => {
      const clockMs = clockEvents.map((payload) => payload.stageTimeMs)
      expect(Math.max(...clockMs), "highest stage time seen").to.equal(BOSS_TIME_MS)
      expect(Math.min(...clockMs), "lowest stage time seen").to.equal(BOSS_TIME_MS)
    })

    // The re-broadcast after run:started is the last stage-clock event the HUD sees.
    cy.wrap(null).should(() => {
      expect(clockEvents[clockEvents.length - 1], "last run:stage-clock").to.deep.equal({
        stageTimeMs: BOSS_TIME_MS,
        display: "bossFight",
        bossIndex: BOSS_INDEX,
      })
    })

    cy.then(() => unsubscribers.forEach((unsubscribe) => unsubscribe()))
  })
})
