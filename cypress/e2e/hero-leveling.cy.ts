/**
 * Hero leveling E2E (feature 003).
 * Proves the seams unit tests cannot:
 *  - the level bonus computed on the Vue side reaches the Phaser Player, for a new run and for
 *    a resumed run (a Warrior granted the XP of level 4 is level 4: 100 base HP + 60 archetype HP
 *    + 3 * 8 level HP = 184; the server derives the level from the XP);
 *  - the lobby card shows the derived level and no stat chips (removed 2026-10-12);
 *  - a real run that crosses a level boundary shows "Level up!" on the results screen
 *    (the Vue gameplay sync awards the XP on `run:ended`), updates the lobby card without a
 *    reload, and the server holds the new level.
 */

import type { BridgeEventMap } from "../../src/types/events"
import type { ItemId } from "../../src/types/ids"
import {
  HERO_XP_FOR_ONE_MINUTE,
  ONE_MINUTE_MS,
  XP_FOR_LEVEL_2,
  XP_FOR_LEVEL_4,
  XP_FOR_LEVEL_8,
} from "../support/heroXp"
import { getBridge } from "../support/bridge"
import { buildGearItem, buildSeedRunSnapshot } from "../support/storage"
import { seedResumableRun, waitForPlayerState } from "../support/server"

const RUN_START_TIMEOUT_MS = 15000
/** Close enough to the hero for the pickup magnet to take a drop. */
const PICKUP_NEAR_OFFSET_PX = 30
const LEVEL_FOUR_WARRIOR_MAX_HP = 184
/** Surrendering at 01:00 of stage time grants this much XP, enough to cross from one XP below level 2. */
const MIN_SURRENDER_XP = HERO_XP_FOR_ONE_MINUTE

type HpChangedPayload = BridgeEventMap["run:hp-changed"]
type RunEndedPayload = BridgeEventMap["run:ended"]

/** A level 4 Mage: 100 base HP + 3 * 2 level HP (the Mage has no archetype HP bonus). */
const LEVEL_FOUR_MAGE_MAX_HP = 106
const BASE_MAX_HP = 100

/** Catalog base `cloth_robe` (the Mage's armor, feature 031), common, level 0: +20 max HP. */
const ROBE_HP = 20

/** Dev-grant XP from cypress/support/heroXp (checked against the game's curve by a unit test). */
const LEVEL_FOUR_XP_FROM_CURVE = XP_FOR_LEVEL_4
const LEVEL_FOUR_XP = LEVEL_FOUR_XP_FROM_CURVE
/** One XP short of level 2 (feature 014: the rising curve replaced the flat 1,000 per level). */
const ONE_XP_BELOW_LEVEL_TWO = XP_FOR_LEVEL_2 - 1
const LEVEL_EIGHT_XP_FROM_CURVE = XP_FOR_LEVEL_8

const pointsText = (points: number): string => `${points} ${points === 1 ? "point" : "points"}`

/** Opens the Skills tab; the tree shows the hero selected in the lobby. */
const openSkills = (): void => {
  cy.contains("nav button", "Skills").click()
  cy.get('[data-testid="skill-tree-canvas"]').should("be.visible")
}

const openHome = (): void => {
  cy.get('[data-testid="tab-battle"]').click()
  cy.get('[data-testid="home-root"]').should("be.visible")
}

/** Opens a node's detail panel. A second tap on the selected node closes it again. */
const selectNode = (nodeId: string): void => {
  cy.get(`[data-testid="skill-node-${nodeId}"]`).scrollIntoView().click()
}

const expectRank = (nodeId: string, expectedRank: number): void => {
  cy.get(`[data-testid="skill-node-${nodeId}"]`).should(
    "have.attr",
    "data-rank",
    String(expectedRank)
  )
}

/** Buys one rank of the selected node; a prompt to confirm a fork choice must not appear. */
const rankUpNode = (nodeId: string, expectedRank: number): void => {
  cy.get('[data-testid="skill-rank-up"]').click()
  cy.get('[data-testid="skill-fork-confirm"]').should("not.exist")
  expectRank(nodeId, expectedRank)
}

/** Buys the first rank of a fork side: the confirmation must appear and be accepted. */
const rankUpForkNode = (nodeId: string, expectedRank: number): void => {
  cy.get('[data-testid="skill-rank-up"]').click()
  cy.get('[data-testid="skill-fork-confirm-yes"]').click()
  expectRank(nodeId, expectedRank)
}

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
    cy.devGrant({ heroXp: { warrior: ONE_XP_BELOW_LEVEL_TWO } })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })
    // E2E runs are dev runs: jump the stage clock to 01:00 so the surrender earns the known XP.
    cy.window().then((win) => {
      getBridge(win).emit("cmd:debug-jump-to-time", { stageTimeMs: ONE_MINUTE_MS })
    })

    cy.get('[data-testid="hud-pause"]').click()

    let ended: Promise<RunEndedPayload>
    cy.window().then((win) => {
      ended = new Promise((resolve) => {
        getBridge(win).once("run:ended", resolve)
      })
    })
    cy.surrenderFromPause()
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
    // The robe, not the Leather vest: armor is worn only by its own class (feature 031).
    cy.devGrant({ items: [{ baseId: "cloth_robe", rarity: "common", level: 0 }] }).then((state) => {
      const robe = state.inventory.find((item) => item.baseId === "cloth_robe")
      expect(robe, "granted robe").to.not.equal(undefined)
      cy.playerAction({ type: "equip", itemId: robe?.id as ItemId, heroId: "mage" })
    })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")

    let firstHp: Promise<HpChangedPayload>
    cy.window().then((win) => {
      firstHp = nextHpChanged(win)
    })
    cy.startRun({ heroId: "mage" })

    cy.then(() => cy.wrap<Promise<HpChangedPayload>, HpChangedPayload>(firstHp)).then((payload) => {
      expect(payload.max, "max HP of the first run:hp-changed").to.equal(BASE_MAX_HP + ROBE_HP)
    })
  })

  describe("per-hero passive points and the skill tree", () => {
    it("points come from the hero's own levels and the tree forks lock", () => {
      cy.devGrant({ heroXp: { archer: LEVEL_FOUR_XP_FROM_CURVE } })
      cy.visit("/")
      cy.get('[data-testid="home-root"]').should("be.visible")
      cy.selectHero("archer")
      openSkills()
      cy.get('[data-testid="hero-passive-points"]').should("have.text", pointsText(3))

      // The Warrior has no levels, so no points.
      openHome()
      cy.selectHero("warrior")
      openSkills()
      cy.get('[data-testid="hero-passive-points"]').should("have.text", pointsText(0))

      // Spend the Archer's three points on Vitality.
      openHome()
      cy.selectHero("archer")
      openSkills()
      selectNode("vitality")
      rankUpNode("vitality", 1)
      rankUpNode("vitality", 2)
      rankUpNode("vitality", 3)
      cy.get('[data-testid="hero-passive-points"]').should("have.text", pointsText(0))

      // Level 8 gives 4 more points: finish Vitality, then choose the Might branch.
      // devGrant adds XP, so grant the difference between level 8 and level 4.
      cy.devGrant({ heroXp: { archer: LEVEL_EIGHT_XP_FROM_CURVE - LEVEL_FOUR_XP_FROM_CURVE } })
      cy.reload()
      cy.get('[data-testid="home-root"]').should("be.visible")
      cy.selectHero("archer")
      openSkills()
      cy.get('[data-testid="hero-passive-points"]').should("have.text", pointsText(4))
      selectNode("vitality")
      rankUpNode("vitality", 4)
      selectNode("strength")
      rankUpForkNode("strength", 1)
      cy.get('[data-testid="hero-passive-points"]').should("have.text", pointsText(2))
      cy.get('[data-testid="skill-node-toughness"]').should("have.attr", "data-state", "forkLocked")
      cy.get('[data-testid="skill-node-quickstep"]').should("have.attr", "data-state", "forkLocked")

      // Another hero's tree is independent: the Mage's Guard branch is not locked.
      openHome()
      cy.selectHero("mage")
      openSkills()
      cy.get('[data-testid="skill-node-toughness"]').should("have.attr", "data-state", "waiting")
      cy.get('[data-testid="skill-node-strength"]').should("have.attr", "data-rank", "0")
    })
  })
})

// Feature 038 (FR-005, SC-006): the run plays with the loadout the server returned at start, so the
// lobby's gear pushes (cmd:sync-loadout) stop for the whole run, and resume after it.
describe("Lobby loadout pushes", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("sends no cmd:sync-loadout during a run, and one after a gear change in the lobby", () => {
    cy.devGrant({ items: [{ baseId: "plate_helm", rarity: "common", level: 0 }] })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")

    // The spy is registered before Start. A push while the start request is still in flight (before
    // the run is active) is harmless: the run takes its loadout from cmd:start-run. So the count is
    // taken again when the run has started, and must not grow from then on.
    const pushes = { count: 0, atRunStart: 0, inLobby: 0 }
    cy.window().then((win) => {
      getBridge(win).on("cmd:sync-loadout", () => {
        pushes.count += 1
      })
    })
    cy.startRun({ heroId: "warrior" })
    cy.then(() => {
      pushes.atRunStart = pushes.count
    })
    cy.bridgeEmit("cmd:debug-invulnerable", {})

    // Loot reports and saves are what used to refresh the lobby's state during a run.
    cy.spawnLoot("gear", PICKUP_NEAR_OFFSET_PX, 0, buildGearItem("e2e-sync-gear"))
    cy.waitForHeartbeat()
    cy.waitForHeartbeat()
    cy.then(() => {
      // A burst before Start would be noticed here.
      expect(pushes.atRunStart, "pushes before the run started").to.be.at.most(2)
      expect(pushes.count, "cmd:sync-loadout pushes during the run").to.equal(pushes.atRunStart)
    })

    cy.get('[data-testid="hud-pause"]').click()
    cy.surrenderFromPause()
    cy.get('[data-testid="run-result-return"]').click()
    cy.get('[data-testid="home-root"]').should("be.visible")

    cy.then(() => {
      pushes.inLobby = pushes.count
    })

    // Back in the lobby a gear change reaches the idle scene again.
    cy.contains("nav button", "Character").click()
    cy.get('[data-component="character-view"]').should("be.visible")
    cy.get('[data-component="inventory-tiles"][data-pending="false"]').should("exist")
    cy.get('button[title="Equip Helmet"]').click()
    cy.contains("span", "Select Helmet").should("be.visible")
    cy.contains("span", "Plate Helm").click()
    cy.get('button[title="Equip Helmet"]').should("not.exist")
    cy.wrap(pushes).should((recorded) => {
      expect(recorded.count, "pushes after the lobby equip").to.be.greaterThan(recorded.inLobby)
    })
  })
})
