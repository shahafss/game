/**
 * Hero leveling E2E (feature 003).
 * Proves the seams unit tests cannot:
 *  - the level bonus computed on the Vue side reaches the Phaser Player, for a new run and for
 *    a resumed run (a Warrior granted 3000 XP is level 4: 100 base HP + 60 archetype HP
 *    + 3 * 8 level HP = 184; the server derives the level from the XP);
 *  - the lobby card shows the derived level and no stat chips (removed 2026-10-12);
 *  - a real run that crosses a level boundary shows "Level up!" on the results screen
 *    (the Vue gameplay sync awards the XP on `run:ended`), updates the lobby card without a
 *    reload, and the server holds the new level.
 */

import type { BridgeEventMap } from "../../src/types/events"
import type { ItemId } from "../../src/types/ids"
import { getBridge } from "../support/bridge"
import { buildSeedRunSnapshot } from "../support/storage"
import { seedResumableRun, waitForPlayerState } from "../support/server"

const RUN_START_TIMEOUT_MS = 15000
const LEVEL_FOUR_WARRIOR_MAX_HP = 184
/** Surrendering at wave 1 grants 50 XP, enough to cross from 999 XP to level 2. */
const MIN_SURRENDER_XP = 50

type HpChangedPayload = BridgeEventMap["run:hp-changed"]
type RunEndedPayload = BridgeEventMap["run:ended"]

const LEVEL_FOUR_XP = 3000

/** A level 4 Mage: 100 base HP + 3 * 2 level HP (the Mage has no archetype HP bonus). */
const LEVEL_FOUR_MAGE_MAX_HP = 106
const BASE_MAX_HP = 100

/** Catalog base `dex_vest` (armor), common, level 0: +40 max HP. */
const VEST_HP = 40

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
    cy.newGuestSession()
  })

  it("a levelled Warrior starts a run with the level bonus", () => {
    cy.devGrant({ heroXp: { warrior: LEVEL_FOUR_XP } })
    cy.visit("/")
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
    cy.devGrant({ heroXp: { warrior: LEVEL_FOUR_XP } })
    seedResumableRun(buildSeedRunSnapshot({ currentHp: 50 }))
    cy.visit("/")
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
    cy.devGrant({ heroXp: { warrior: LEVEL_FOUR_XP } })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.selectHero("warrior")

    cy.get('[data-testid="hero-card-warrior"][aria-pressed="true"]').within(() => {
      cy.get('[data-testid="hero-level-warrior"]').should("have.text", "Lv.4")
      cy.get('[data-testid^="hero-stat-"]').should("not.exist")
      cy.root().invoke("text").should("not.contain", "HP +")
    })
  })

  it("a run that crosses a level boundary shows Level up! and the lobby updates", () => {
    cy.devGrant({ heroXp: { warrior: 999 } })
    cy.visit("/")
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

    // The server holds the new level (the end report was applied before the results screen).
    waitForPlayerState((state) => state.heroProgression.warrior?.level === 2, "Warrior at level 2")
  })

  // The engine booted with the Warrior selected, so these cases change the hero after
  // RunScene.create() ran and prove the live cmd:sync-loadout path (US3-1, US3-2).
  it("a hero selected in the lobby starts the run with its own stats", () => {
    cy.devGrant({ heroXp: { mage: LEVEL_FOUR_XP } })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")

    let firstHp: Promise<HpChangedPayload>
    cy.window().then((win) => {
      firstHp = nextHpChanged(win)
    })
    cy.startRun({ heroId: "mage" })

    cy.then(() => cy.wrap<Promise<HpChangedPayload>, HpChangedPayload>(firstHp)).then((payload) => {
      // Warrior stats would give 184 and a missing loadout would give 100.
      expect(payload.max, "max HP of the first run:hp-changed").to.equal(LEVEL_FOUR_MAGE_MAX_HP)
    })
  })

  it("gear equipped on the hero chosen in the lobby is in the run", () => {
    cy.devGrant({ items: [{ baseId: "dex_vest", rarity: "common", level: 0 }] }).then((state) => {
      const vest = state.inventory.find((item) => item.baseId === "dex_vest")
      expect(vest, "granted vest").to.not.equal(undefined)
      cy.playerAction({ type: "equip", itemId: vest?.id as ItemId, heroId: "mage" })
    })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")

    let firstHp: Promise<HpChangedPayload>
    cy.window().then((win) => {
      firstHp = nextHpChanged(win)
    })
    cy.startRun({ heroId: "mage" })

    cy.then(() => cy.wrap<Promise<HpChangedPayload>, HpChangedPayload>(firstHp)).then((payload) => {
      expect(payload.max, "max HP of the first run:hp-changed").to.equal(BASE_MAX_HP + VEST_HP)
    })
  })
})
