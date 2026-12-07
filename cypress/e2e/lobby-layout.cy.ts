/**
 * Lobby layout on phones (feature 015, T039; feature 042, T012, FR-015, SC-003, SC-004): the Start
 * Battle button stays fully inside the viewport and at least 44 px tall; at 390 x 844 the whole
 * lobby (hero carousel, stage card, Start Battle) fits without scrolling, with upright hero cards.
 */

import type { StageId } from "../../src/types/ids"
// A leaf module without imports, so the Cypress bundler resolves it; the same numbers the styles use.
import { portraitBoxAt } from "../../src/components/meta/heroCardLayout"

const START_BUTTON_SELECTOR = '[data-testid="start-battle"]'
const CONTENT_SELECTOR = '[data-testid="home-content"]'
const CAROUSEL_SELECTOR = '[data-component="hero-select-carousel"]'
const LOBBY_CARD_SELECTOR = '[data-testid="lobby-stage-card"]'
const MIN_TOUCH_TARGET_PX = 44
const PORTRAIT_TOLERANCE_PX = 4
const PX_PER_REM = 16
const SCROLL_TOLERANCE_PX = 1

const PHONE_VIEWPORTS = [
  { name: "375x667", width: 375, height: 667 },
  { name: "390x844", width: 390, height: 844 },
]
const PHONE_390 = { width: 390, height: 844 }

const visitLobby = (width: number, height: number): void => {
  cy.viewport(width, height)
  cy.visit("/")
  cy.get('[data-testid="home-root"]').should("be.visible")
}

const expectFullyInside = (selector: string, width: number, height: number): void => {
  cy.get(selector)
    .should("be.visible")
    .then(($element) => {
      const box = $element[0].getBoundingClientRect()
      expect(box.top, `${selector} top`).to.be.at.least(0)
      expect(box.bottom, `${selector} bottom`).to.be.at.most(height)
      expect(box.left, `${selector} left`).to.be.at.least(0)
      expect(box.right, `${selector} right`).to.be.at.most(width)
    })
}

// The lobby fits when nothing scrolls and the three blocks are fully on screen.
const expectLobbyFits = (): void => {
  cy.get(CONTENT_SELECTOR).should(($content) => {
    expect($content[0].scrollHeight, "home-content scrollHeight vs clientHeight").to.be.at.most(
      $content[0].clientHeight + SCROLL_TOLERANCE_PX
    )
  })
  expectFullyInside(CAROUSEL_SELECTOR, PHONE_390.width, PHONE_390.height)
  expectFullyInside(LOBBY_CARD_SELECTOR, PHONE_390.width, PHONE_390.height)
  expectFullyInside(START_BUTTON_SELECTOR, PHONE_390.width, PHONE_390.height)
}

describe("Lobby layout — Start Battle stays reachable", () => {
  PHONE_VIEWPORTS.forEach(({ name, width, height }) => {
    it(`keeps Start Battle fully on screen and at least 44 px tall (${name})`, () => {
      cy.newGuestSession()
      visitLobby(width, height)
      cy.get(START_BUTTON_SELECTOR)
        .should("be.visible")
        .then(($button) => {
          const box = $button[0].getBoundingClientRect()
          expect(box.height).to.be.at.least(MIN_TOUCH_TARGET_PX)
          expect(box.top).to.be.at.least(0)
          expect(box.bottom).to.be.at.most(height)
          expect(box.left).to.be.at.least(0)
          expect(box.right).to.be.at.most(width)
        })
      // The top of the content stays reachable: at scroll position 0 the hero carousel starts on screen.
      cy.get(CONTENT_SELECTOR).scrollTo("top", { duration: 0, ensureScrollable: false })
      cy.get(CAROUSEL_SELECTOR).then(($carousel) => {
        expect($carousel[0].getBoundingClientRect().top).to.be.at.least(0)
      })
    })
  })
})

describe("Lobby layout — one phone screen at 390 x 844 (feature 042)", () => {
  it("fits without scrolling, with an upright centre hero card and a big portrait", () => {
    cy.newGuestSession()
    visitLobby(PHONE_390.width, PHONE_390.height)
    expectLobbyFits()

    cy.get('[data-testid="hero-card-warrior"][aria-pressed="true"]').then(($card) => {
      const box = $card[0].getBoundingClientRect()
      expect(box.height, "centre card height vs width").to.be.greaterThan(box.width)
    })
    cy.get('[data-testid="hero-portrait-warrior"]:visible').then(($portrait) => {
      const box = $portrait[0].getBoundingClientRect()
      const expected = portraitBoxAt(PHONE_390.width, PX_PER_REM)
      expect(box.width, "portrait width").to.be.closeTo(expected.width, PORTRAIT_TOLERANCE_PX)
      expect(box.height, "portrait height").to.be.closeTo(expected.height, PORTRAIT_TOLERANCE_PX)
    })
  })

  it("selects a hero by tapping the half-hidden side card", () => {
    cy.newGuestSession()
    visitLobby(PHONE_390.width, PHONE_390.height)

    cy.selectHero("mage")
    cy.playerState().its("selectedHeroId").should("equal", "mage")
    cy.selectHero("archer")
    cy.playerState().its("selectedHeroId").should("equal", "archer")
  })

  it("still fits when the lobby card is at its tallest (far below the frontier, Hard locked)", () => {
    cy.newGuestSession()
    const stagesTwoToTen = Array.from({ length: 9 }, (_, index) => `stage_${index + 2}` as StageId)
    cy.devGrant({ unlockStages: stagesTwoToTen })
    visitLobby(PHONE_390.width, PHONE_390.height)
    // Stage 1 stays selected: far below the frontier, so the material drops line shows
    cy.get(`${LOBBY_CARD_SELECTOR} [data-testid="stage-material-factor"]`).should("be.visible")
    cy.get(`${LOBBY_CARD_SELECTOR} [data-testid="hard-locked-hint"]`).should("be.visible")
    expectLobbyFits()
  })
})
