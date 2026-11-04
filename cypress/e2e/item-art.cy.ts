/**
 * Item art in the lobby E2E (feature 025, T013; US1 acceptance 1-7, FR-001-FR-007).
 * Against the real server (DEV_TOOLS=1) at 390x844, proves what unit tests cannot: the built icon
 * files load in the browser and the tiles, the Materials tab and the equip picker show them.
 *  - every gear tile in the inventory grid holds a loaded picture and no slot-outline SVG;
 *  - a rare and an epic copy of one base show different pictures;
 *  - every material tile holds a loaded picture and no emoji;
 *  - the equip picker rows show pictures.
 */

import type { MaterialId } from "../../src/types/material"

const GEAR_TILE = '[data-component="inventory-tiles"] [role="button"]'
const MATERIAL_TILE = '[data-testid="material-tile"]'
const MATERIALS: MaterialId[] = [
  "scroll_low",
  "scroll_medium",
  "scroll_high",
  "scroll_highest",
  "enhancement_stone",
  "purity_stone",
]

const openCharacter = (): void => {
  cy.visit("/")
  cy.get('[data-testid="home-root"]').should("be.visible")
  cy.contains("nav button", "Character").click()
  cy.get('[data-component="character-view"]').should("be.visible")
}

/**
 * The picture decoded to a real size, so its file URL worked, and it is not the fallback picture
 * (a broken icon URL would switch to the fallback, which loads). Use it inside `.should(...)`, so
 * Cypress retries until the image has loaded.
 */
const expectRealLoadedPicture = ($image: JQuery<HTMLElement>): void => {
  const image = $image[0] as HTMLImageElement
  expect(image.complete, "image complete").to.equal(true)
  expect(image.naturalWidth, "image width").to.be.greaterThan(0)
  expect(image.getAttribute("src"), "not the fallback").not.to.contain("fallback")
}

describe("Item art in the lobby", () => {
  beforeEach(() => {
    cy.newGuestSession()
    cy.devGrant({
      items: [
        { baseId: "plate_helm", rarity: "rare", level: 0 },
        { baseId: "plate_helm", rarity: "epic", level: 0 },
        { baseId: "dex_vest", rarity: "common", level: 0 },
        { baseId: "dex_ring", rarity: "common", level: 0 },
        { baseId: "dex_sword", rarity: "common", level: 0 },
      ],
      materials: Object.fromEntries(MATERIALS.map((material) => [material, 1])),
    })
  })

  it("shows a picture in every gear tile and none of the old slot outlines", () => {
    openCharacter()

    cy.get(GEAR_TILE).should("have.length", 5)
    cy.get(GEAR_TILE).each(($tile) => {
      cy.wrap($tile).find("img").should("have.length", 1).should(expectRealLoadedPicture)
      cy.wrap($tile).find("svg").should("not.exist")
      cy.wrap($tile).find("[data-slot-icon]").should("not.exist")
    })
  })

  it("shows different pictures for a rare and an epic copy of one base", () => {
    openCharacter()

    cy.get(`${GEAR_TILE} img[data-art-key$="-helmet"]`).then(($images) => {
      const sources = $images.toArray().map((image) => image.getAttribute("src"))
      expect(sources).to.have.length(2)
      expect(sources[0]).not.to.equal(sources[1])
    })
    cy.get(`${GEAR_TILE} img[data-art-key="archer1-armor"]`).should("have.length", 1)
  })

  it("shows a picture in every material tile and no emoji", () => {
    openCharacter()
    cy.get('[data-testid="inventory-tab-materials"]').click()
    cy.get('[data-testid="inventory-materials"]').should("be.visible")

    cy.get(MATERIAL_TILE).should("have.length", MATERIALS.length)
    cy.get(MATERIAL_TILE).each(($tile) => {
      cy.wrap($tile).find("img").should("have.length", 1).should(expectRealLoadedPicture)
      expect($tile.text()).not.to.match(/\p{Extended_Pictographic}/u)
    })
  })

  it("shows pictures in the equip picker", () => {
    openCharacter()

    cy.get('button[title="Equip Helmet"]').click()
    cy.get('[data-testid="picker-item-icon"]').should("have.length", 2)
    cy.get('[data-testid="picker-item-icon"] img').each(($image) => {
      cy.wrap($image).should(expectRealLoadedPicture)
    })
    cy.get('[data-testid="picker-item-icon"] svg').should("not.exist")
  })
})
