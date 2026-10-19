/**
 * Gear slots E2E (feature 008, T018 and T022, SC-002).
 * Against the real server (DEV_TOOLS=1), proves the seams unit tests cannot:
 *  - a weapon, armor, helmet, gloves, boots, amulet and ring (all seven slots) are equipped through
 *    their slot cards on the Character screen, and each equip moves the Character Stats panel by
 *    exactly the item's stats (common, +0: the catalog base stats, see
 *    specs/008-gear-slots/contracts/gear-catalog.md);
 *  - a run started afterwards reports the same eight stats as the panel (the first
 *    `run:stats-changed` of the run, emitted by `RunScene.beginRun()` before `run:started`);
 *  - the "Armor" inventory filter lists the three items and no weapon or jewelry, "Jewelry" and
 *    "Weapon" list theirs, "All" lists everything.
 * The tiles carry no item name, so the filter is checked by counting tiles. The slot picker rows
 * show the catalog display name (T023).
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

/**
 * Half of the last digit the panel shows for each stat (CharacterStatsPanel formats). The panel
 * rounds, so a value read from it is within this distance of the real one.
 */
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

/** One item to equip: its slot card, catalog base id and display name, and its stats (common, +0). */
interface GearPiece {
  readonly slotLabel: string
  readonly baseId: string
  readonly displayName: string
  readonly stats: Partial<StatNumbers>
}

/**
 * The seven pieces, with the catalog base stats of the contract table
 * (specs/008-gear-slots/contracts/gear-catalog.md). Order of equipping: the three new slots first,
 * then the four that existed before.
 *
 * Feature 009 adds class set bonuses (2 own-class pieces raise those pieces by 10%), and this test
 * expects each equip to move the panel by exactly the item's catalog stats (Constitution III). The
 * Warrior therefore wears only one own-class piece (the sword): the helmet is Leather Cap and the
 * armor is Cloth Robe, not the plate pieces.
 */
const LEATHER_CAP: GearPiece = {
  slotLabel: "Helmet",
  baseId: "leather_cap",
  displayName: "Leather Cap",
  stats: { hp: 10, moveSpeed: 10, attackSpeed: 0.1 },
}
const LEATHER_GLOVES: GearPiece = {
  slotLabel: "Gloves",
  baseId: "leather_gloves",
  displayName: "Leather Gloves",
  stats: { moveSpeed: 10, attackSpeed: 0.15 },
}
const CLOTH_SANDALS: GearPiece = {
  slotLabel: "Boots",
  baseId: "cloth_sandals",
  displayName: "Cloth Sandals",
  stats: { atk: 2, moveSpeed: 10, critDmg: 0.1 },
}
const DEX_SWORD: GearPiece = {
  slotLabel: "Weapon",
  baseId: "dex_sword",
  displayName: "Sword of Dexterity",
  stats: { atk: 12, attackSpeed: 0.25 },
}
const CLOTH_ROBE: GearPiece = {
  slotLabel: "Armor",
  baseId: "cloth_robe",
  displayName: "Cloth Robe",
  stats: { hp: 20, atk: 4, critChance: 0.08 },
}
const VITALITY_AMULET: GearPiece = {
  slotLabel: "Amulet",
  baseId: "vitality_amulet",
  displayName: "Amulet of Vitality",
  stats: { hp: 40, def: 2 },
}
const MIGHT_RING: GearPiece = {
  slotLabel: "Ring",
  baseId: "might_ring",
  displayName: "Ring of Might",
  stats: { atk: 5, hp: 20 },
}
const ALL_SEVEN_PIECES: readonly GearPiece[] = [
  LEATHER_CAP,
  LEATHER_GLOVES,
  CLOTH_SANDALS,
  DEX_SWORD,
  CLOTH_ROBE,
  VITALITY_AMULET,
  MIGHT_RING,
]

const ARMOR_LIKE_ITEM_COUNT = 3
const JEWELRY_ITEM_COUNT = 1
const WEAPON_ITEM_COUNT = 1

const INVENTORY_TILE_SELECTOR = '[data-component="inventory-tiles"] [role="button"]'
const INVENTORY_GRID_SELECTOR = '[data-component="inventory-grid"]'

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

/** The stats plus the given gear stats. */
const addStats = (base: StatNumbers, bonus: Partial<StatNumbers>): StatNumbers => {
  const sum = { ...base }
  STAT_KEYS_IN_PANEL.forEach((key) => {
    sum[key] = base[key] + (bonus[key] ?? 0)
  })
  return sum
}

/**
 * Retries until every stat of the panel equals `expected`. A shown value of a real value `v` is
 * within one half step of `v`, and the baseline it was computed from was rounded too, so the
 * tolerance is one full step.
 */
const expectPanelStats = (expected: StatNumbers, description: string): void => {
  STAT_KEYS_IN_PANEL.forEach((key) => {
    cy.get(`[data-testid="stat-total-${key}"]`).should(($total) => {
      const shown = parsePanelValue(key, $total.text())
      expect(shown, `${description}: ${key} in the stats panel`).to.be.closeTo(
        expected[key],
        PANEL_HALF_STEP[key] * 2 + 1e-9
      )
    })
  })
}

/**
 * Opens the picker of a slot on the Character screen and picks the item by its display name. The
 * picker is teleported above the bottom tab bar (FR-009), so the click needs no `force`.
 */
const equipThroughSlotCard = (slotLabel: string, displayName: string): void => {
  cy.get(`button[title="Equip ${slotLabel}"]`).click()
  cy.contains("span", `Select ${slotLabel}`).should("be.visible")
  cy.contains("span", displayName).click()
  cy.contains("span", `Select ${slotLabel}`).should("not.exist")
  // The slot now holds the item, so its empty card is gone.
  cy.get(`button[title="Equip ${slotLabel}"]`).should("not.exist")
}

const clickFilter = (label: string): void => {
  cy.get(INVENTORY_GRID_SELECTOR).contains("button", label).click()
}

describe("Gear slots", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("equips all seven slots, and the run starts with their stats", () => {
    cy.devGrant({
      items: ALL_SEVEN_PIECES.map((piece) => ({
        baseId: piece.baseId,
        rarity: "common",
        level: 0,
      })),
    })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.contains("nav button", "Character").click()
    cy.get('[data-component="character-view"]').should("be.visible")

    // No locked placeholder: all seven slots are real cards.
    ;["Weapon", "Amulet", "Gloves", "Armor", "Ring", "Boots", "Helmet"].forEach((slotLabel) => {
      cy.get(`button[title="Equip ${slotLabel}"]`).should("exist")
    })

    let baseline: StatNumbers
    readPanelStats().then((stats) => {
      baseline = stats
    })

    // Each equip moves the panel by exactly the item's stats; the expected totals add up piece by
    // piece, so one wrong slot is caught at the step where it happens.
    const equippedSoFar: GearPiece[] = []
    ALL_SEVEN_PIECES.forEach((piece) => {
      equipThroughSlotCard(piece.slotLabel, piece.displayName)
      cy.then(() => {
        equippedSoFar.push(piece)
        const expected = equippedSoFar.reduce(
          (total, worn) => addStats(total, worn.stats),
          baseline
        )
        expectPanelStats(expected, `with ${equippedSoFar.map((worn) => worn.baseId).join(", ")}`)
      })
    })

    // The server holds all seven equips, on the Warrior.
    cy.playerState().then((state) => {
      const worn = state.heroEquipment.warrior ?? {}
      const baseIdOf = (itemId: string | undefined): string | undefined =>
        state.inventory.find((item) => item.id === itemId)?.baseId
      ALL_SEVEN_PIECES.forEach((piece) => {
        const slot = piece.slotLabel.toLowerCase() as keyof typeof worn
        expect(baseIdOf(worn[slot]), `${piece.slotLabel} on the server`).to.equal(piece.baseId)
      })
    })

    // The panel totals that the run has to match.
    let panelStats: StatNumbers
    readPanelStats().then((stats) => {
      panelStats = stats
    })

    // The first run:stats-changed is emitted in RunScene.beginRun() before run:started, so the
    // listener must exist before the click.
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
      // The run holds the gear on top of the hero, not the hero alone.
      const gearHp = ALL_SEVEN_PIECES.reduce((total, piece) => total + (piece.stats.hp ?? 0), 0)
      expect(stats.hp, "run HP includes the gear").to.be.at.least(
        baseline.hp + gearHp - PANEL_HALF_STEP.hp
      )
    })
  })

  it("filters the inventory by slot group", () => {
    cy.devGrant({
      items: [
        { baseId: "leather_cap", rarity: "common", level: 0 },
        { baseId: "leather_gloves", rarity: "common", level: 0 },
        { baseId: "cloth_sandals", rarity: "common", level: 0 },
        { baseId: "dex_amulet", rarity: "common", level: 0 },
        { baseId: "dex_sword", rarity: "common", level: 0 },
      ],
    })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.contains("nav button", "Character").click()
    cy.get('[data-component="character-view"]').should("be.visible")

    const everyItemCount = ARMOR_LIKE_ITEM_COUNT + JEWELRY_ITEM_COUNT + WEAPON_ITEM_COUNT

    cy.get(INVENTORY_TILE_SELECTOR).should("have.length", everyItemCount)

    clickFilter("Armor")
    cy.get(INVENTORY_TILE_SELECTOR).should("have.length", ARMOR_LIKE_ITEM_COUNT)

    clickFilter("Jewelry")
    cy.get(INVENTORY_TILE_SELECTOR).should("have.length", JEWELRY_ITEM_COUNT)

    clickFilter("Weapon")
    cy.get(INVENTORY_TILE_SELECTOR).should("have.length", WEAPON_ITEM_COUNT)

    clickFilter("All")
    cy.get(INVENTORY_TILE_SELECTOR).should("have.length", everyItemCount)
  })
})
