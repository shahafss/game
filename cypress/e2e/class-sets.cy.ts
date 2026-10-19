/**
 * Class set bonuses E2E (feature 009, T011).
 * Against the real server (DEV_TOOLS=1), proves the seams unit tests cannot:
 *  - a Warrior wearing two own-class pieces (Sword of Dexterity and Plate Helm, common, +0) sees the
 *    set line "Plate Set 2/5 ⓘ" (tapping it opens the "Gear stats bonus" chart with only the
 *    "2 pieces: +10%" row highlighted), the helmet raises the panel's HP by 33
 *    (30 + 10%), not 30, and both worn slot cards and their two inventory tiles carry the `class-match` marker;
 *  - a run started afterwards reports the same eight stats as the panel (the first
 *    `run:stats-changed` of the run, emitted by `RunScene.beginRun()` before `run:started`);
 *  - with the Mage shown, nothing of the Warrior's set counts: "Cloth Set 0/5", and no item carries the marker.
 */

import type { BridgeEventMap } from "../../src/types/events"
import type { StatKey } from "../../src/types/character"
import { getBridge } from "../support/bridge"

type RunStatsPayload = BridgeEventMap["run:stats-changed"]
type StatNumbers = Record<StatKey, number>

const RUN_START_TIMEOUT_MS = 15000

const STAT_KEYS_IN_PANEL: readonly StatKey[] = [
  "atk",
  "hp",
  "def",
  "moveSpeed",
  "attackSpeed",
  "critChance",
  "critDmg",
  "pickupRadius",
]

/** Half of the last digit the panel shows for each stat (CharacterStatsPanel formats). */
const PANEL_HALF_STEP: Record<StatKey, number> = {
  atk: 0.5,
  hp: 0.5,
  def: 0.05,
  moveSpeed: 0.5,
  attackSpeed: 0.005,
  critChance: 0.005,
  critDmg: 0.005,
  pickupRadius: 0.5,
}

/** Plate Helm hp 30 (specs/008-gear-slots/contracts/gear-catalog.md) raised by the 2-piece +10%. */
const HELM_HP_WITH_SET_BONUS = 33

const WARRIOR_TWO_PIECE_LINE = "Plate Set 2/5"
const MAGE_NO_PIECE_LINE = "Cloth Set 0/5"

/** The panel's text for a stat as a number: "1.15x" -> 1.15, "5%" -> 0.05, "220" -> 220. */
const parsePanelValue = (key: StatKey, text: string): number => {
  const parsed = Number.parseFloat(text.replace(/[x%]/g, ""))
  return key === "critChance" ? parsed / 100 : parsed
}

const readPanelValue = (key: StatKey): Cypress.Chainable<number> =>
  cy
    .get(`[data-testid="stat-total-${key}"]`)
    .invoke("text")
    .then((text) => parsePanelValue(key, text))

/** Reads every stat total of the Character Stats panel, one after the other. */
const readPanelStats = (): Cypress.Chainable<StatNumbers> => {
  const stats = {} as StatNumbers
  STAT_KEYS_IN_PANEL.forEach((key) => {
    readPanelValue(key).then((value) => {
      stats[key] = value
    })
  })
  return cy.then(() => stats)
}

/** Opens the picker of a slot on the Character screen and picks the item by its display name. */
const equipThroughSlotCard = (slotLabel: string, displayName: string): void => {
  cy.get(`button[title="Equip ${slotLabel}"]`).click()
  cy.contains("span", `Select ${slotLabel}`).should("be.visible")
  cy.contains("span", displayName).click()
  cy.contains("span", `Select ${slotLabel}`).should("not.exist")
  cy.get(`button[title="Equip ${slotLabel}"]`).should("not.exist")
}

describe("Class set bonuses", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("applies the set bonus on the Warrior, in the run, and not on the Mage", () => {
    cy.devGrant({
      items: [
        { baseId: "dex_sword", rarity: "common", level: 0 },
        { baseId: "plate_helm", rarity: "common", level: 0 },
      ],
    })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.contains("nav button", "Character").click()
    cy.get('[data-component="character-view"]').should("be.visible")

    cy.get('[data-testid="class-set-line"]').should("contain.text", "Plate Set 0/5")

    equipThroughSlotCard("Weapon", "Sword of Dexterity")
    cy.get('[data-testid="class-set-line"]').should("contain.text", "Plate Set 1/5")

    let hpWithSword = 0
    readPanelValue("hp").then((hp) => {
      hpWithSword = hp
    })

    equipThroughSlotCard("Helmet", "Plate Helm")
    cy.get('[data-testid="class-set-line"]').should("contain.text", WARRIOR_TWO_PIECE_LINE)

    // The helmet adds 33 to the panel's HP: its 30 plus the 10% set bonus.
    cy.get('[data-testid="stat-total-hp"]').should(($total) => {
      const shown = parsePanelValue("hp", $total.text())
      expect(shown, "HP in the stats panel").to.be.closeTo(
        hpWithSword + HELM_HP_WITH_SET_BONUS,
        PANEL_HALF_STEP.hp * 2 + 1e-9
      )
    })

    // Tapping the line opens the tier chart with only the 2-piece row highlighted.
    cy.get('[data-testid="class-set-tooltip"]').should("not.exist")
    cy.get('[data-testid="class-set-line"]').click()
    cy.get('[data-testid="class-set-tooltip"]').should("contain.text", "Gear stats bonus")
    cy.get('[data-testid="class-set-tier"][data-current="true"]')
      .should("have.length", 1)
      .and("contain.text", "2 pieces: +10%")
    cy.get('[data-testid="class-set-line"]').click()
    cy.get('[data-testid="class-set-tooltip"]').should("not.exist")

    // A tap on the row beside the line (outside the line itself) closes the chart too.
    cy.get('[data-testid="class-set-line"]').click()
    cy.get('[data-testid="class-set-tooltip"]').should("exist")
    cy.get('[data-testid="class-set-row"]').click("left")
    cy.get('[data-testid="class-set-tooltip"]').should("not.exist")

    // Exactly the two worn slot cards and their two inventory tiles carry the class marker.
    cy.get(
      ["left", "center", "right"]
        .map((column) => `[data-testid="slot-column-${column}"] [data-testid="class-match"]`)
        .join(", ")
    ).should("have.length", 2)
    cy.get('[data-component="inventory-tiles"]')
      .find('[data-testid="class-match"]')
      .should("have.length", 2)

    let panelStats: StatNumbers
    readPanelStats().then((stats) => {
      panelStats = stats
    })

    // With the Mage shown, the Warrior's pieces count for nothing.
    cy.contains("nav button", "Home").click()
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.selectHero("mage")
    cy.contains("nav button", "Character").click()
    cy.get('[data-component="character-view"]').should("be.visible")
    cy.get('[data-testid="class-set-line"]').should("contain.text", MAGE_NO_PIECE_LINE)
    cy.get('[data-testid="class-match"]').should("have.length", 0)

    // The first run:stats-changed is emitted before run:started, so listen before the click.
    let firstRunStats: Promise<RunStatsPayload>
    cy.contains("nav button", "Home").click()
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.window().then((win) => {
      firstRunStats = new Promise((resolve) => {
        getBridge(win).once("run:stats-changed", resolve)
      })
    })
    cy.startRun({ heroId: "warrior" })

    cy.then(() =>
      cy.wrap<Promise<RunStatsPayload>, RunStatsPayload>(firstRunStats, {
        timeout: RUN_START_TIMEOUT_MS,
      })
    ).then(({ stats }) => {
      STAT_KEYS_IN_PANEL.forEach((key) => {
        expect(stats[key], `${key} in the run`).to.be.closeTo(
          panelStats[key],
          PANEL_HALF_STEP[key] + 1e-9
        )
      })
    })
  })
})
