/**
 * Blacksmith on a phone E2E (feature 032, T002; FR-001, FR-002, SC-002).
 * Against the real server (DEV_TOOLS=1), at 390x844 and 375x812, with 21 gear items, proves what
 * unit tests cannot (happy-dom does not lay out):
 *  - the Blacksmith tiles are as wide as the Character tab's tiles;
 *  - the first two tile rows are fully on screen at scroll position 0, inside every box that
 *    clips them (a `clientHeight` check would pass while a parent clips the box; research R1);
 *  - exactly one currency bar is on the page;
 *  - without `force`, a tile can be tapped, then Upgrade, and after switching to Enhance,
 *    Enhance, each scrolling into view as a real tap would.
 * Base ids and names: specs/008-gear-slots/contracts/gear-catalog.md.
 */

import { waitForPlayerState } from "../support/server"

const TILES = '[data-component="inventory-tiles"]'
const TILE_BUTTONS = `${TILES} [role="button"]`
const PLATE_HELM_TILE_ART_KEY = "knight1-helmet"
const VISIBLE_ROWS = 2
const TOLERANCE_PX = 1
const START_GOLD = 5000
const START_DIAMONDS = 50

const GEAR_BASE_IDS = [
  "dex_sword",
  "dex_bow",
  "dex_staff",
  "dex_vest",
  "dex_amulet",
  "dex_ring",
  "plate_cuirass",
  "cloth_robe",
  "plate_helm",
  "leather_cap",
  "cloth_hood",
  "plate_gauntlets",
  "leather_gloves",
  "cloth_wraps",
  "plate_greaves",
  "leather_boots",
  "cloth_sandals",
  "vitality_amulet",
  "fury_amulet",
  "might_ring",
  "reach_ring",
]

const VIEWPORTS: ReadonlyArray<{ width: number; height: number }> = [
  { width: 390, height: 844 },
  { width: 375, height: 812 },
]

interface Box {
  top: number
  bottom: number
  left: number
  right: number
}

const toBox = (rect: DOMRect): Box => ({
  top: rect.top,
  bottom: rect.bottom,
  left: rect.left,
  right: rect.right,
})

/** Asserts that `inner` lies fully inside `outer`, within the tolerance. */
const expectInside = (inner: Box, outer: Box, label: string): void => {
  expect(inner.top, `${label}: top`).to.be.at.least(outer.top - TOLERANCE_PX)
  expect(inner.bottom, `${label}: bottom`).to.be.at.most(outer.bottom + TOLERANCE_PX)
  expect(inner.left, `${label}: left`).to.be.at.least(outer.left - TOLERANCE_PX)
  expect(inner.right, `${label}: right`).to.be.at.most(outer.right + TOLERANCE_PX)
}

const boxOf = (selector: string): Cypress.Chainable<Box> =>
  cy.get(selector).then(($element) => toBox($element[0].getBoundingClientRect()))

const firstTileWidth = (): Cypress.Chainable<number> =>
  cy
    .get(TILE_BUTTONS)
    .first()
    .then(($tile) => $tile[0].getBoundingClientRect().width)

const closeItemTooltip = (): void => {
  // A tap outside the inventory closes the tooltip, as enhancement.cy.ts does.
  cy.contains(
    '[data-testid="upgrade-anvil"] span, [data-testid="enhance-anvil"] span',
    "Anvil"
  ).click()
}

VIEWPORTS.forEach(({ width, height }) => {
  describe(`Blacksmith on a phone, ${width}x${height}`, () => {
    beforeEach(() => {
      cy.viewport(width, height)
      cy.newGuestSession()
      cy.devGrant({
        gold: START_GOLD,
        diamonds: START_DIAMONDS,
        materials: { scroll_low: 1, enhancement_stone: 1 },
        items: GEAR_BASE_IDS.map((baseId) => ({ baseId, rarity: "common" as const })),
      })
      cy.visit("/")
      cy.get('[data-testid="home-root"]').should("be.visible")
    })

    const openBlacksmith = (): void => {
      cy.contains("nav button", "Blacksmith").click()
      cy.get('[data-testid="blacksmith-scroll"]').should("exist")
      cy.get(TILE_BUTTONS).should("have.length", GEAR_BASE_IDS.length)
    }

    it("(1) gives the tiles the Character tab's width", () => {
      cy.contains("nav button", "Character").click()
      cy.get('[data-component="character-view"]').should("be.visible")
      cy.get(TILE_BUTTONS).should("have.length", GEAR_BASE_IDS.length)
      firstTileWidth().then((characterTileWidth) => {
        openBlacksmith()
        firstTileWidth().then((blacksmithTileWidth) => {
          expect(
            Math.abs(blacksmithTileWidth - characterTileWidth),
            "tile width difference"
          ).to.be.at.most(TOLERANCE_PX)
        })
      })
    })

    it("(2) shows the first two tile rows inside every clipping box", () => {
      openBlacksmith()
      cy.window().then((win) => {
        const windowBox: Box = { top: 0, bottom: win.innerHeight, left: 0, right: win.innerWidth }
        boxOf(TILES).then((tilesBox) => {
          boxOf('[data-testid="blacksmith-inventory-scroll"]').then((inventoryScrollBox) => {
            boxOf('[data-testid="blacksmith-scroll"]').then((scrollBox) => {
              cy.get(TILE_BUTTONS).then(($tiles) => {
                const tileBoxes = $tiles
                  .toArray()
                  .map((tile) => toBox(tile.getBoundingClientRect()))
                const rowTops = Array.from(
                  new Set(tileBoxes.map((box) => Math.round(box.top)))
                ).sort((a, b) => a - b)
                const firstRowsTops = rowTops.slice(0, VISIBLE_ROWS)
                expect(firstRowsTops, "rows found").to.have.length(VISIBLE_ROWS)
                const firstRowsTiles = tileBoxes.filter((box) =>
                  firstRowsTops.includes(Math.round(box.top))
                )
                firstRowsTiles.forEach((tileBox, index) => {
                  expectInside(tileBox, tilesBox, `tile ${index} in the tile area`)
                  expectInside(tileBox, inventoryScrollBox, `tile ${index} in the inventory scroll`)
                  expectInside(tileBox, scrollBox, `tile ${index} in the Blacksmith scroll`)
                  expectInside(tileBox, windowBox, `tile ${index} in the window`)
                })
              })
            })
          })
        })
      })
    })

    it("(3) shows exactly one currency bar", () => {
      openBlacksmith()
      cy.get('[data-testid="currency-bar"]').should("have.length", 1).and("be.visible")
    })

    it("selects a tile, upgrades and enhances with plain taps", () => {
      cy.contains("nav button", "Blacksmith").click()
      cy.get(TILE_BUTTONS).should("have.length", GEAR_BASE_IDS.length)

      // (4) No `force`: nothing may cover the tile, and the button scrolls into view.
      cy.get(`${TILES} img[data-art-key="${PLATE_HELM_TILE_ART_KEY}"]`)
        .parents('[role="button"]')
        .first()
        .click()
      closeItemTooltip()
      cy.get('[data-testid="upgrade-button"]').scrollIntoView().should("be.visible").click()
      // The banner lasts only 2.2 s, so the upgrade is read from the player state.
      waitForPlayerState(
        (state) => state.inventory.some((item) => item.baseId === "plate_helm" && item.level === 1),
        "the Plate Helm at +1"
      )

      // (5) Enhance mode: the button scrolls into view and a plain click works.
      cy.get('[data-testid="mode-enhance"]').scrollIntoView().click()
      cy.get('[data-testid="enhance-anvil"]').should("exist")
      cy.get('[data-testid="enhance-button"]')
        .scrollIntoView()
        .should("be.visible")
        .and("not.be.disabled")
        .click()
      waitForPlayerState(
        (state) => (state.materials.enhancement_stone ?? 0) === 0,
        "the enhancement stone spent"
      )
    })
  })
})

const boxOfText = (text: string): Cypress.Chainable<Box> =>
  cy.contains(text).then((subject) => {
    const element = (subject as unknown as JQuery<HTMLElement>)[0]
    if (element === undefined) throw new Error(`No element contains "${text}"`)
    return toBox(element.getBoundingClientRect())
  })

describe("Blacksmith on a phone with an empty inventory, 375x812", () => {
  const EMPTY_INVENTORY_TEXT = "No items yet"
  const ANVIL_EMPTY_TEXT = "Select an item"

  beforeEach(() => {
    cy.viewport(375, 812)
    cy.newGuestSession()
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
  })

  it("(T023) shows the empty-inventory text on screen and keeps the anvil's empty state apart", () => {
    cy.contains("nav button", "Blacksmith").click()
    cy.get('[data-testid="blacksmith-scroll"]').should("exist")
    cy.get(TILE_BUTTONS).should("have.length", 0)

    cy.get('[data-testid="blacksmith-scroll"]').scrollTo("top")
    cy.contains(EMPTY_INVENTORY_TEXT).should("be.visible")
    cy.window().then((win) => {
      const windowBox: Box = { top: 0, bottom: win.innerHeight, left: 0, right: win.innerWidth }
      boxOfText(EMPTY_INVENTORY_TEXT).then((inventoryBox) => {
        expectInside(inventoryBox, windowBox, "empty-inventory text in the window")
      })
    })

    // The anvil's empty state is reached by scrolling; both rects are read at that same position.
    cy.get('[data-testid="blacksmith-scroll"]').scrollTo("bottom")
    cy.contains(ANVIL_EMPTY_TEXT).scrollIntoView().should("be.visible")
    boxOfText(EMPTY_INVENTORY_TEXT).then((inventoryBox) => {
      boxOfText(ANVIL_EMPTY_TEXT).then((anvilBox) => {
        const overlaps =
          inventoryBox.top < anvilBox.bottom &&
          anvilBox.top < inventoryBox.bottom &&
          inventoryBox.left < anvilBox.right &&
          anvilBox.left < inventoryBox.right
        expect(overlaps, "the two empty texts overlap").to.equal(false)
      })
    })
  })
})
