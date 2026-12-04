/**
 * Class-locked equipment E2E (feature 031, T018; replaces class-sets.cy.ts).
 * Against the real server (DEV_TOOLS=1), a new guest with a Bow, a Cloth Hood, a Plate Helm and a
 * Ring of Dexterity (all common, +0, unequipped) proves the seams unit tests cannot:
 *  - the server refuses an equip of a wrong-class item with 409 ITEM_WRONG_CLASS and changes nothing;
 *  - the Warrior's Character screen shows the lock line instead of Equip on a Cloth item, equips a
 *    ring (no class), and lists only the Plate helm in the helmet picker (no class-match marker);
 *  - the Mage sees Equip on the same Cloth item and can equip it;
 *  - the Blacksmith inventory tooltip shows the lock line for the Archer's bow on the Warrior;
 *  - no set row exists on the Character screen.
 */

import type { ApiErrorBody } from "../../src/types/api"
import type { ItemId } from "../../src/types/ids"

const LOCK_TEXT_MAGE = "Can be equipped by Mage only"
const LOCK_TEXT_ARCHER = "Can be equipped by Archer only"

/**
 * The tile art key of each item (src/itemArt/art.ts): the look of armor-like gear joined with its
 * slot (common Cloth -> "shaman1", Plate -> "knight1"), the base id for a weapon or ring.
 */
const TILE_ART_KEY: Record<string, string> = {
  cloth_hood: "shaman1-helmet",
  plate_helm: "knight1-helmet",
  dex_bow: "dex_bow",
  dex_ring: "dex_ring",
}

/** Taps the inventory tile of the item with the base id. */
const tapTile = (baseId: string): void => {
  cy.get(`[data-component="inventory-tiles"] img[data-art-key="${TILE_ART_KEY[baseId]}"]`)
    .parents('[role="button"]')
    .first()
    .click({ force: true })
}

const openCharacter = (): void => {
  cy.contains("nav button", "Character").click()
  cy.get('[data-component="character-view"]').should("be.visible")
}

describe("Class-locked equipment", () => {
  let bowId = ""
  let hoodId = ""

  beforeEach(() => {
    cy.newGuestSession()
    cy.devGrant({
      items: [
        { baseId: "dex_bow", rarity: "common", level: 0 },
        { baseId: "cloth_hood", rarity: "common", level: 0 },
        { baseId: "plate_helm", rarity: "common", level: 0 },
        { baseId: "dex_ring", rarity: "common", level: 0 },
      ],
    }).then((state) => {
      bowId = state.inventory.find((item) => item.baseId === "dex_bow")?.id ?? ""
      hoodId = state.inventory.find((item) => item.baseId === "cloth_hood")?.id ?? ""
      expect(bowId, "bow id").not.to.equal("")
      expect(hoodId, "hood id").not.to.equal("")
    })
  })

  it("refuses a wrong-class equip on the server and leaves the state unchanged", () => {
    cy.playerState().then((before) => {
      cy.playerAction(
        { type: "equip", itemId: bowId as ItemId, heroId: "warrior" },
        { failOnStatusCode: false }
      ).then((response) => {
        expect(response.status).to.equal(409)
        expect((response.body as ApiErrorBody).code).to.equal("ITEM_WRONG_CLASS")
      })
      cy.playerState().then((after) => {
        expect(after.heroEquipment).to.deep.equal(before.heroEquipment)
        expect(after.inventory).to.deep.equal(before.inventory)
      })
    })
  })

  it("locks wrong-class items on the Character screen, then lets the Mage wear the hood", () => {
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    openCharacter()

    tapTile("cloth_hood")
    cy.get('[data-testid="item-class-lock"]').should("have.text", LOCK_TEXT_MAGE)
    cy.contains("button", /^Equip$/).should("not.exist")

    // A ring has no class: Equip works.
    tapTile("dex_ring")
    cy.get('[data-testid="item-class-lock"]').should("not.exist")
    cy.contains("button", /^Equip$/).click()
    cy.get('button[title="Equip Ring"]').should("not.exist")

    // Only the Plate helm fits the Warrior.
    cy.get('button[title="Equip Helmet"]').click()
    cy.contains("span", "Select Helmet").should("be.visible")
    cy.get('[data-testid="picker-item-icon"]').should("have.length", 1)
    cy.contains("span", "Plate Helm").should("exist")
    cy.contains("span", "Cloth Hood").should("not.exist")
    cy.get('[data-testid="class-match"]').should("not.exist")
    cy.contains("span", "Plate Helm").click()
    cy.contains("span", "Select Helmet").should("not.exist")

    // No set line any more.
    cy.get('[data-testid="class-set-row"]').should("not.exist")

    // The Mage can wear the hood.
    cy.get('[data-testid="tab-battle"]').click()
    cy.selectHero("mage")
    openCharacter()
    cy.get('[data-component="inventory-tiles"][data-pending="false"]').should("exist")
    tapTile("cloth_hood")
    cy.get('[data-testid="item-class-lock"]').should("not.exist")
    cy.contains("button", /^Equip$/).click()
    cy.get('button[title="Equip Helmet"]').should("not.exist")
    cy.playerState().then((state) => {
      expect(state.heroEquipment.mage?.helmet).to.equal(hoodId)
    })
  })

  it("shows the lock line in the Blacksmith inventory", () => {
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.contains("nav button", "Blacksmith").click()
    tapTile("dex_bow")
    cy.get('[data-testid="item-class-lock"]').should("have.text", LOCK_TEXT_ARCHER)
  })
})
