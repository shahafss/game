/**
 * Lobby layout on phones (feature 015, T039): the Start Battle button stays fully inside the
 * viewport and at least 44 px tall, even with the taller stage card.
 */

const START_BUTTON_SELECTOR = '[data-testid="start-battle"]'
const MIN_TOUCH_TARGET_PX = 44

const PHONE_VIEWPORTS = [
  { name: "375x667", width: 375, height: 667 },
  { name: "390x844", width: 390, height: 844 },
]

describe("Lobby layout — Start Battle stays reachable", () => {
  PHONE_VIEWPORTS.forEach(({ name, width, height }) => {
    it(`keeps Start Battle fully on screen and at least 44 px tall (${name})`, () => {
      cy.newGuestSession()
      cy.viewport(width, height)
      cy.visit("/")
      cy.get('[data-testid="home-root"]').should("be.visible")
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
      cy.get('[data-testid="home-content"]').scrollTo("top", { duration: 0, ensureScrollable: false })
      cy.get('[data-component="hero-select-carousel"]').then(($carousel) => {
        expect($carousel[0].getBoundingClientRect().top).to.be.at.least(0)
      })
    })
  })
})
