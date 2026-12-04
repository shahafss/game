/// <reference types="cypress" />
// Helpers for the stage picker (feature 042 Revision 1: transform carousel with peeking slides).
// Plain functions, not commands: specs import them.

const PICKER = '[data-testid="stage-picker"]'
export const CENTRED_SLIDE_SELECTOR = `${PICKER} [data-component="stage-slide"][data-centered="true"]`

/** The stage card inside the centred slide (neighbours peek in, so "visible" proves nothing). */
export const centeredStageCard = (): Cypress.Chainable<JQuery<HTMLElement>> =>
  cy.get(CENTRED_SLIDE_SELECTOR).find('[data-testid^="stage-card-"]')

/**
 * Steps the picker to the stage at `cardIndex` with ArrowRight / ArrowLeft on the document
 * (one stage per press), then waits until that slide is the centred one. It reads the centred
 * index once, so call it while the strip is at rest.
 */
export const pickerGoToStage = (cardIndex: number): void => {
  cy.get(CENTRED_SLIDE_SELECTOR)
    .invoke("attr", "data-card-index")
    .then((currentText) => {
      const delta = cardIndex - Number(currentText)
      const key = delta > 0 ? "{rightarrow}" : "{leftarrow}"
      if (delta !== 0) cy.get("body").type(key.repeat(Math.abs(delta)))
      cy.get(CENTRED_SLIDE_SELECTOR).should("have.attr", "data-card-index", String(cardIndex))
    })
}
