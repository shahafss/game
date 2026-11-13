/**
 * Upgrades to +15 E2E (feature 010, T016; SC-001, FR-005, FR-009, FR-015).
 * Against the real server (DEV_TOOLS=1), proves the seams unit tests cannot:
 *  - the Blacksmith anvil shows the +11 attempt of a +10 item as the spec table says (1,750 gold,
 *    14 diamonds, 3 scrolls of the item's rank, "Success 40%", 30% chance of level -1), and one attempt charges
 *    exactly that whatever the outcome, with the item ending at +9, +10 or +11;
 *  - without any material the Upgrade button is disabled and the anvil names what is missing;
 *  - five +11 class pieces make the Warrior's paper doll show the +11 aura, and taking one away
 *    removes it;
 *  - T020 (research R12 performance gate): in a real run, the +15 weapon sprite and the +15 armor
 *    sub-container each carry one Glow filter that covers only the object plus its padding, never
 *    the whole screen; at +5 there is no filter.
 * Base ids and names: specs/008-gear-slots/contracts/gear-catalog.md.
 * Feature 011 T023 (reason: the Blacksmith redesign): the Upgrade button is read by its
 * `upgrade-button` hook, because the Upgrade | Enhance switch also has a button named "Upgrade".
 * The dismantle scroll notice was removed (FR-019a), and this spec never read it.
 */

import type { ItemId } from "../../src/types/ids"
import { waitForPlayerState } from "../support/server"

const PLUS_ELEVEN_GOLD = 1750
const PLUS_ELEVEN_DIAMONDS = 14
// Feature 012 FR-003: the +10 -> +11 step costs 3 scrolls of the item's rank.
const PLUS_ELEVEN_SCROLLS = 3

const START_GOLD = 20000
const START_DIAMONDS = 200
const START_SCROLLS = 5

/** Opens the Blacksmith and selects the only item in the inventory. */
const openAnvilWithOnlyItem = (): void => {
  cy.visit("/")
  cy.get('[data-testid="home-root"]').should("be.visible")
  cy.contains("nav button", "Blacksmith").click()
  // The click is forced (kept from before feature 032, which moved the DEV grant row below the tiles).
  cy.get('[data-component="inventory-tiles"] [role="button"]')
    .should("have.length", 1)
    .click({ force: true })
  // feature 032: below 54rem the anvil is reached by scrolling the Blacksmith page
  cy.get('[data-testid="anvil-cost-block"]').scrollIntoView().should("be.visible")
}

/** Opens the picker of a slot on the Character screen and picks the item by its display name. */
const equipThroughSlotCard = (slotLabel: string, displayName: string): void => {
  // An equip is ignored while the previous one is still pending.
  cy.get('[data-component="inventory-tiles"][data-pending="false"]').should("exist")
  cy.get(`button[title="Equip ${slotLabel}"]`).click()
  cy.contains("span", `Select ${slotLabel}`).should("be.visible")
  cy.contains("span", displayName).click()
  cy.contains("span", `Select ${slotLabel}`).should("not.exist")
  cy.get(`button[title="Equip ${slotLabel}"]`).should("not.exist")
}

describe("Upgrades to +15", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("shows the +11 attempt of a +10 item and charges exactly that", () => {
    cy.devGrant({
      gold: START_GOLD,
      diamonds: START_DIAMONDS,
      materials: { scroll_low: START_SCROLLS },
      items: [{ baseId: "dex_sword", rarity: "common", level: 10 }],
    })
    openAnvilWithOnlyItem()

    cy.get('[data-testid="anvil-cost-gold"]').should("contain.text", "1,750")
    cy.get('[data-testid="anvil-cost-diamonds"]').should(
      "contain.text",
      String(PLUS_ELEVEN_DIAMONDS)
    )
    cy.get('[data-testid="anvil-cost-scrolls"]').should("contain.text", String(PLUS_ELEVEN_SCROLLS))
    cy.get('[data-testid="anvil-success"]').should("have.text", "Success 40%")
    cy.get('[data-testid="anvil-on-failure"]').should(
      "have.text",
      "On failure: 30% chance of level −1"
    )
    cy.get('[data-testid="anvil-missing"]').should("not.exist")

    cy.get('[data-testid="upgrade-button"]').should("not.be.disabled").click()

    // Feature 012 T006: the scroll pill is gone, so wait for the server state to show the spend
    // (whatever the outcome); then the state is exact.
    waitForPlayerState(
      (state) => (state.materials.scroll_low ?? 0) === START_SCROLLS - PLUS_ELEVEN_SCROLLS,
      "three Low scrolls spent"
    )
    cy.playerState().then((state) => {
      expect(state.gold, "gold").to.equal(START_GOLD - PLUS_ELEVEN_GOLD)
      expect(state.diamonds, "diamonds").to.equal(START_DIAMONDS - PLUS_ELEVEN_DIAMONDS)
      expect(state.materials.scroll_low, "Low scrolls").to.equal(
        START_SCROLLS - PLUS_ELEVEN_SCROLLS
      )
      expect(state.inventory).to.have.length(1)
      expect(state.inventory[0].level, "item level").to.be.oneOf([9, 10, 11])
    })
  })

  it("disables the upgrade and names the missing materials", () => {
    cy.devReset()
    cy.devGrant({ items: [{ baseId: "dex_sword", rarity: "common", level: 10 }] })
    openAnvilWithOnlyItem()

    cy.get('[data-testid="upgrade-button"]').should("be.disabled")
    cy.get('[data-testid="anvil-missing"]')
      .should("contain.text", "more gold")
      .and("contain.text", "more diamonds")
      .and("contain.text", "more Low scroll")
  })

  it("shows the +11 hero aura only while all five class pieces are +11", () => {
    cy.devGrant({
      items: [
        { baseId: "dex_sword", rarity: "common", level: 11 },
        { baseId: "plate_cuirass", rarity: "common", level: 11 },
        { baseId: "plate_helm", rarity: "common", level: 11 },
        { baseId: "plate_gauntlets", rarity: "common", level: 11 },
        { baseId: "plate_greaves", rarity: "common", level: 11 },
      ],
    })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.contains("nav button", "Character").click()
    cy.get('[data-component="character-view"]').should("be.visible")
    cy.get("[data-aura-step]").should("not.exist")

    equipThroughSlotCard("Weapon", "Sword of Dexterity")
    equipThroughSlotCard("Armor", "Plate Cuirass")
    equipThroughSlotCard("Helmet", "Plate Helm")
    equipThroughSlotCard("Gloves", "Plate Gauntlets")
    cy.get("[data-aura-step]").should("not.exist")
    equipThroughSlotCard("Boots", "Plate Greaves")
    cy.get('[data-aura-step="11"]').should("have.length", 1)

    // Unequip the helmet through its filled slot card and picker.
    cy.get('[data-testid="slot-column-center"] [role="button"]').first().click()
    cy.contains("button", "Unequip").click()
    cy.get('button[title="Equip Helmet"]').should("exist")
    cy.get("[data-aura-step]").should("not.exist")
  })
})

// ─── T020: the weapon and armor outline filters stay small (research R12) ────────────────────

/** What the bounds check reads from a Phaser game object that may carry filters. */
interface FilterHostProbe {
  width: number
  height: number
  filtersFocusContext: boolean
  filterCamera: { width: number; height: number } | null
  filters: { internal: { getActive: () => unknown[] } } | null
  willRenderFilters: () => boolean
}

interface HeroProbe {
  weaponSprite: FilterHostProbe
  // Feature 017 (R17): the weapon's base scale (the weapon type's heightPx / 256, a getter on
  // Player) replaces the old fixed WEAPON_SPRITE_SCALE; the weapon Glow undoes it.
  weaponBaseScale: number
  armorContainer: FilterHostProbe
}

interface RunSceneProbe {
  player: HeroProbe
}

interface GameProbe {
  scene: { getScene: (key: string) => RunSceneProbe }
  scale: { width: number; height: number }
}

const GLOW_DISTANCE_PX = 10
const GLOW_PADDING_FUDGE = 1.5
// The filter area may be at most this share of the canvas width: far from a full-screen pass.
const MAX_CANVAS_SHARE = 1 / 3

const readGame = (win: Window): GameProbe =>
  (win as unknown as { __bridge__: { game: GameProbe } }).__bridge__.game

const readHero = (win: Window): HeroProbe => readGame(win).scene.getScene("RunScene").player

const activeFilterCount = (host: FilterHostProbe): number =>
  host.filters === null ? 0 : host.filters.internal.getActive().length

/** Grants a common warrior weapon and armor at the level, equips both, and opens a run. */
const startRunWithGearAt = (level: number): void => {
  cy.devGrant({
    items: [
      { baseId: "dex_sword", rarity: "common", level },
      { baseId: "plate_cuirass", rarity: "common", level },
    ],
  }).then((state) => {
    for (const baseId of ["dex_sword", "plate_cuirass"]) {
      const item = state.inventory.find((owned) => owned.baseId === baseId)
      expect(item, `granted ${baseId}`).to.not.equal(undefined)
      cy.playerAction({ type: "equip", itemId: item?.id as ItemId, heroId: "warrior" })
    }
  })
  cy.visit("/")
  cy.get('[data-testid="home-root"]').should("be.visible")
  cy.startRun({ heroId: "warrior" })
}

describe("Hero item outline in a run", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("covers only the +15 weapon and armor, never the screen", () => {
    startRunWithGearAt(15)

    // The filter camera is sized by the renderer, so wait until both have been drawn once.
    cy.window().should((win) => {
      const hero = readHero(win)
      expect(activeFilterCount(hero.weaponSprite), "weapon filters").to.equal(1)
      expect(activeFilterCount(hero.armorContainer), "armor filters").to.equal(1)
      expect(hero.weaponSprite.willRenderFilters(), "weapon renders filters").to.equal(true)
      expect(hero.armorContainer.willRenderFilters(), "armor renders filters").to.equal(true)
      expect(hero.weaponSprite.filterCamera?.width, "weapon area drawn").to.be.greaterThan(1)
      expect(hero.armorContainer.filterCamera?.width, "armor area drawn").to.be.greaterThan(1)
    })

    cy.window().then((win) => {
      const hero = readHero(win)
      const canvasWidth = readGame(win).scale.width
      const maxArea = canvasWidth * MAX_CANVAS_SHARE
      const weaponArea = hero.weaponSprite.filterCamera as { width: number; height: number }
      const armorArea = hero.armorContainer.filterCamera as { width: number; height: number }
      cy.task(
        "log",
        `T020 measured: canvas ${canvasWidth}x${readGame(win).scale.height}; ` +
          `weapon focusContext=${hero.weaponSprite.filtersFocusContext} ` +
          `object=${hero.weaponSprite.width}x${hero.weaponSprite.height} ` +
          `area=${weaponArea.width}x${weaponArea.height}; ` +
          `armor focusContext=${hero.armorContainer.filtersFocusContext} ` +
          `object=${hero.armorContainer.width}x${hero.armorContainer.height} ` +
          `area=${armorArea.width}x${armorArea.height}`
      )

      expect(hero.weaponSprite.filtersFocusContext, "weapon focuses the context").to.equal(false)
      expect(hero.armorContainer.filtersFocusContext, "armor focuses the context").to.equal(false)
      expect(hero.armorContainer.width, "armor container is sized").to.be.greaterThan(0)
      expect(hero.armorContainer.height, "armor container is sized").to.be.greaterThan(0)

      // The area is the object plus padding: the glow reaches `distance` pixels (times the
      // Glow scale) past the edge on each side. The weapon's scale undoes its sprite scale.
      const weaponPadding = GLOW_DISTANCE_PX / hero.weaponBaseScale
      const armorPadding = GLOW_DISTANCE_PX
      expect(weaponArea.width, "weapon area width").to.be.at.most(
        (hero.weaponSprite.width + 2 * weaponPadding) * GLOW_PADDING_FUDGE
      )
      expect(weaponArea.height, "weapon area height").to.be.at.most(
        (hero.weaponSprite.height + 2 * weaponPadding) * GLOW_PADDING_FUDGE
      )
      expect(armorArea.width, "armor area width").to.be.at.most(
        (hero.armorContainer.width + 2 * armorPadding) * GLOW_PADDING_FUDGE
      )
      expect(armorArea.height, "armor area height").to.be.at.most(
        (hero.armorContainer.height + 2 * armorPadding) * GLOW_PADDING_FUDGE
      )
      // The weapon filter works in the weapon PNG's own pixels (drawn at weaponBaseScale), so
      // compare what it covers on screen.
      expect(weaponArea.width, "weapon area is below the canvas").to.be.below(canvasWidth)
      expect(weaponArea.width * hero.weaponBaseScale, "weapon area on screen").to.be.below(maxArea)
      expect(weaponArea.height * hero.weaponBaseScale, "weapon area on screen").to.be.below(maxArea)
      expect(armorArea.width, "armor area is far below the canvas").to.be.below(maxArea)
      expect(armorArea.height, "armor area is far below the canvas").to.be.below(maxArea)
    })
  })

  it("has no filter at all with the weapon and armor at +5", () => {
    startRunWithGearAt(5)

    cy.window().should((win) => {
      const hero = readHero(win)
      expect(activeFilterCount(hero.weaponSprite), "weapon filters").to.equal(0)
      expect(activeFilterCount(hero.armorContainer), "armor filters").to.equal(0)
      expect(hero.weaponSprite.willRenderFilters(), "weapon renders filters").to.not.equal(true)
      expect(hero.armorContainer.willRenderFilters(), "armor renders filters").to.not.equal(true)
    })
  })
})
