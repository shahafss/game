/**
 * Hero leveling E2E (feature 003).
 * Proves the seams unit tests cannot:
 *  - the level bonus computed on the Vue side reaches the Phaser Player, for a new run and for
 *    a resumed run (a Warrior seeded with 3000 XP is level 4: 100 base HP + 60 archetype HP
 *    + 3 * 8 level HP = 184; the seeded `level: 3` is deliberately the old 0-based value, the
 *    app derives level 4 from XP);
 *  - the lobby card shows the derived level and no stat chips (removed 2026-10-12);
 *  - a real run that crosses a level boundary shows "Level up!" on the results screen
 *    (RunScene awards the XP before it emits `run:ended`), updates the lobby card without a
 *    reload, and saves the new level.
 */

import type { BridgeEventMap } from "../../src/types/events"
import { getBridge } from "../support/bridge"
import { buildSeedRunSnapshot, buildSeedSave, readSave, seedSave } from "../support/storage"

const RUN_START_TIMEOUT_MS = 15000
const LEVEL_FOUR_WARRIOR_MAX_HP = 184
/** Surrendering at wave 1 grants 50 XP, enough to cross from 999 XP to level 2. */
const MIN_SURRENDER_XP = 50

type HpChangedPayload = BridgeEventMap["run:hp-changed"]
type RunEndedPayload = BridgeEventMap["run:ended"]

const levelFourWarriorProgression = { warrior: { xp: 3000, level: 3 } }

/**
 * Resolves with the next `run:hp-changed` payload. The first emit happens in
 * `RunScene.beginRun()`, before `run:started`, so the listener must exist before the click.
 */
const nextHpChanged = (win: Window): Promise<HpChangedPayload> =>
  new Promise((resolve) => {
    getBridge(win).once("run:hp-changed", resolve)
  })

describe("Hero leveling", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("a levelled Warrior starts a run with the level bonus", () => {
    cy.visit("/", {
      onBeforeLoad: seedSave(buildSeedSave({ heroProgression: levelFourWarriorProgression })),
    })
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.selectHero("warrior")

    let firstHp: Promise<HpChangedPayload>
    cy.window().then((win) => {
      firstHp = nextHpChanged(win)
    })
    cy.get('[data-testid="start-battle"]').click()

    cy.then(() =>
      cy.wrap<Promise<HpChangedPayload>, HpChangedPayload>(firstHp, {
        timeout: RUN_START_TIMEOUT_MS,
      })
    ).then((payload) => {
      expect(payload.max, "max HP of the first run:hp-changed").to.equal(LEVEL_FOUR_WARRIOR_MAX_HP)
    })
  })

  it("a resumed run keeps the level bonus", () => {
    cy.visit("/", {
      onBeforeLoad: seedSave(
        buildSeedSave({
          heroProgression: levelFourWarriorProgression,
          activeRun: buildSeedRunSnapshot({ currentHp: 50 }),
        })
      ),
    })
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")

    let firstHp: Promise<HpChangedPayload>
    cy.window().then((win) => {
      firstHp = nextHpChanged(win)
    })
    cy.get('[data-testid="resume-run-confirm"]').click()

    cy.then(() =>
      cy.wrap<Promise<HpChangedPayload>, HpChangedPayload>(firstHp, {
        timeout: RUN_START_TIMEOUT_MS,
      })
    ).then((payload) => {
      expect(payload.max, "max HP of the first run:hp-changed").to.equal(LEVEL_FOUR_WARRIOR_MAX_HP)
    })
  })

  it("the lobby card shows the level and no stat chips", () => {
    cy.visit("/", {
      onBeforeLoad: seedSave(buildSeedSave({ heroProgression: levelFourWarriorProgression })),
    })
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.selectHero("warrior")

    cy.get('[data-testid="hero-card-warrior"][aria-pressed="true"]').within(() => {
      cy.get('[data-testid="hero-level-warrior"]').should("have.text", "Lv.4")
      cy.get('[data-testid^="hero-stat-"]').should("not.exist")
      cy.root().invoke("text").should("not.contain", "HP +")
    })
  })

  it("a run that crosses a level boundary shows Level up! and the lobby updates", () => {
    cy.visit("/", {
      onBeforeLoad: seedSave(
        buildSeedSave({ heroProgression: { warrior: { xp: 999, level: 0 } } })
      ),
    })
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })

    cy.get('[data-testid="hud-pause"]').click()

    let ended: Promise<RunEndedPayload>
    cy.window().then((win) => {
      ended = new Promise((resolve) => {
        getBridge(win).once("run:ended", resolve)
      })
    })
    cy.get('[data-testid="pause-surrender"]').click()
    cy.then(() =>
      cy.wrap<Promise<RunEndedPayload>, RunEndedPayload>(ended, {
        timeout: RUN_START_TIMEOUT_MS,
      })
    ).then((payload) => {
      expect(payload.rewards.xp, "XP awarded by the run").to.be.at.least(MIN_SURRENDER_XP)
    })

    cy.get('[data-testid="run-result-level-up"]').should("contain.text", "Level up!")
    cy.get('[data-testid="run-result-new-level"]').should("have.text", "Lv.2")

    cy.get('[data-testid="run-result-return"]').click()
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.get('[data-testid="hero-card-warrior"][aria-pressed="true"]').within(() => {
      cy.get('[data-testid="hero-level-warrior"]').should("have.text", "Lv.2")
    })

    // Retries: the save write is debounced by 250 ms.
    cy.window().should((win) => {
      const save = readSave(win)
      expect(save?.heroProgression.warrior?.level, "saved Warrior level").to.equal(2)
    })
  })
})
