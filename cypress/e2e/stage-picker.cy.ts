/**
 * Stage picker (feature 042, US2, SC-002): the lobby shows the selected stage; the picker browses
 * and only Select changes the selection (on the server too). X and Escape leave it unchanged.
 */

import type { StageId } from "../../src/types/ids"
import { waitForPlayerState } from "../support/server"
import { CENTRED_SLIDE_SELECTOR, centeredStageCard, pickerGoToStage } from "../support/stagePicker"

const PICKER = '[data-testid="stage-picker"]'
const PICKER_SELECT = '[data-testid="stage-picker-select"]'
const PICKER_CLOSE = '[data-testid="stage-picker-close"]'
const LOBBY_CARD = '[data-testid="lobby-stage-card"]'
const CHANGE_HINT = '[data-testid="stage-change-hint"]'
const STAGE_1 = "stage_1" as StageId
const STAGE_2 = "stage_2" as StageId
const STAGE_3 = "stage_3" as StageId
const NO_SELECT_WAIT_MS = 1000
const MIN_TOUCH_TARGET_PX = 44
const TRACK = `${PICKER} [data-component="stage-track"]`
const DRAG_STEP_MS = 16
const DRAG_STEP_PX = 90
const DRAG_MOVES = 6
const SETTLE_WAIT_MS = 800
const MIN_FLING_STAGES = 3
const MAX_FLING_STAGES = 10
const DRAG_POINTER_ID = 7
const SLOW_STEP_PX = 4
const OUTSIDE_DRAG_PX = 150
const SLOW_RELEASE_REST_MS = 150
const MIN_OUTSIDE_STAGES = 2
const CAROUSEL = `${PICKER} [data-component="stage-carousel"]`

/** Dispatches mouse pointer events on the track from the AUT window, with real time between them. */
const mouseDrag = (
  events: {
    type: "pointerdown" | "pointermove" | "pointerup"
    x: number
    buttons: number
    /** Wait this long after the event instead of one drag step. */
    afterMs?: number
  }[],
  target: "track" | "body" = "track"
): void => {
  cy.window().then(async (appWindow) => {
    const track = appWindow.document.querySelector(TRACK) as HTMLElement
    for (const [index, entry] of events.entries()) {
      const element =
        entry.type === "pointerup" && target === "body" ? appWindow.document.body : track
      element.dispatchEvent(
        new appWindow.PointerEvent(entry.type, {
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          button: 0,
          buttons: entry.buttons,
          pointerId: DRAG_POINTER_ID,
          pointerType: "mouse",
          clientX: entry.x,
          clientY: 300,
        })
      )
      if (index < events.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, entry.afterMs ?? DRAG_STEP_MS))
      }
    }
  })
}

const centredIndex = (): Cypress.Chainable<number> =>
  cy.get(CENTRED_SLIDE_SELECTOR).invoke("attr", "data-card-index").then(Number)

const openPicker = (): void => {
  cy.get(`${LOBBY_CARD} ${CHANGE_HINT}`).click()
  cy.get(PICKER).should("be.visible")
}

describe("Stage picker", () => {
  beforeEach(() => {
    cy.newGuestSession()
    cy.devGrant({ unlockStages: [STAGE_2, STAGE_3] })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
  })

  it("selects only on Select, and X or Escape leave the selection alone", () => {
    // Registered before the picker opens, so a request sent at any time after that is counted.
    let selectStageRequests = 0
    cy.intercept("POST", "**/player/actions", (request) => {
      if (request.body?.action?.type === "selectStage") selectStageRequests += 1
    })
    openPicker()
    pickerGoToStage(2)
    centeredStageCard().should("have.attr", "data-testid", "stage-card-stage_3")
    // Browsing alone selects nothing: no selectStage request is sent, and the server keeps the old stage.
    cy.wait(NO_SELECT_WAIT_MS)
    cy.then(() => expect(selectStageRequests).to.equal(0))
    cy.playerState().its("selectedStageId").should("equal", STAGE_1)

    cy.get(PICKER_SELECT).should("be.enabled").click()
    cy.get(PICKER).should("not.exist")
    cy.get(`${LOBBY_CARD} [data-testid="stage-card-stage_3"]`).should("be.visible")
    waitForPlayerState((state) => state.selectedStageId === STAGE_3, "stage_3 selected")

    // Open again, look at stage 2, close with X: the lobby still shows stage 3.
    openPicker()
    pickerGoToStage(1)
    centeredStageCard().should("have.attr", "data-testid", "stage-card-stage_2")
    cy.get(PICKER_CLOSE).click()
    cy.get(PICKER).should("not.exist")
    cy.get(`${LOBBY_CARD} [data-testid="stage-card-stage_3"]`).should("be.visible")
    cy.playerState().its("selectedStageId").should("equal", STAGE_3)

    // Escape closes too.
    openPicker()
    cy.get("body").type("{esc}")
    cy.get(PICKER).should("not.exist")
    cy.get(`${LOBBY_CARD} [data-testid="stage-card-stage_3"]`).should("be.visible")
  })

  it("has no dots or arrows, and big touch targets for X and Select", () => {
    openPicker()
    cy.get(`${PICKER} [data-testid^="stage-dot"]`).should("not.exist")
    cy.get(
      `${PICKER} [aria-label="Previous stage"], ${PICKER} [aria-label="Next stage"], ${PICKER} [aria-label^="Go to stage"]`
    ).should("not.exist")
    for (const selector of [PICKER_CLOSE, PICKER_SELECT]) {
      cy.get(selector).then(($button) => {
        const { width, height } = $button[0].getBoundingClientRect()
        expect(width, `${selector} width`).to.be.at.least(MIN_TOUCH_TARGET_PX)
        expect(height, `${selector} height`).to.be.at.least(MIN_TOUCH_TARGET_PX)
      })
    }
  })

  it("has no jump chips, and its only buttons are X and Select", () => {
    openPicker()
    cy.get(`${PICKER} [data-testid^="stage-jump"]`).should("not.exist")
    cy.get(`${PICKER} button`).should("have.length", 2)
    cy.get(PICKER_CLOSE).should("exist")
    cy.get(PICKER_SELECT).should("exist")
  })

  it("shows both neighbours peeking in, with a gap to the centred card", () => {
    openPicker()
    pickerGoToStage(1)
    // The slide centred at the midpoint is not yet at rest; the assertions retry until it settles.
    cy.get(`${PICKER} [data-component="stage-carousel"]`).should(($viewport) => {
      const viewport = $viewport[0].getBoundingClientRect()
      const rectOf = (index: number): DOMRect =>
        (
          $viewport[0].querySelector(
            `[data-card-index="${index}"] [data-testid^="stage-card-"]`
          ) as HTMLElement
        ).getBoundingClientRect()
      const before = rectOf(0)
      const centre = rectOf(1)
      const after = rectOf(2)
      expect(before.left, "left neighbour is only partly visible").to.be.lessThan(viewport.left)
      expect(after.right, "right neighbour is only partly visible").to.be.greaterThan(
        viewport.right
      )
      expect(before.right, "left neighbour peeks in").to.be.greaterThan(viewport.left)
      expect(after.left, "right neighbour peeks in").to.be.lessThan(viewport.right)
      expect(centre.left - before.right, "gap left").to.be.greaterThan(0)
      expect(after.left - centre.right, "gap right").to.be.greaterThan(0)
    })
  })

  it("moves more than one stage, at most 10, on a fast mouse drag", () => {
    openPicker()
    centredIndex().should("equal", 0)
    const moves = Array.from({ length: DRAG_MOVES }, (_unused, moveIndex) => ({
      type: "pointermove" as const,
      x: 300 - DRAG_STEP_PX * (moveIndex + 1),
      buttons: 1,
    }))
    mouseDrag([
      { type: "pointerdown", x: 300, buttons: 1 },
      ...moves,
      // One more step on from the last move, so the final 16 ms interval carries movement itself.
      { type: "pointerup", x: 300 - DRAG_STEP_PX * (DRAG_MOVES + 1), buttons: 0 },
    ])
    // Wait past the longest settle, then read once: the centred slide changes on every frame.
    cy.wait(SETTLE_WAIT_MS)
    centredIndex().then((index) => {
      expect(index, "stages moved").to.be.at.least(MIN_FLING_STAGES)
      expect(index, "stages moved").to.be.at.most(MAX_FLING_STAGES)
    })
  })

  // Feature 042 Revision 2 (FR-007e, research R12): the part of a swipe past the carousel's edge
  // counts 3x. The pointer rests before the release, so the release speed is 0 and only the strip's
  // own movement counts: 1:1 it would be about one stage for this travel, with the gain over two.
  it("moves the strip at least two stages on a slow mouse drag ending 150 px past its left edge", () => {
    openPicker()
    centredIndex().should("equal", 0)
    cy.get(CAROUSEL).then(($carousel) => {
      const rect = $carousel[0].getBoundingClientRect()
      const startX = Math.round(rect.left + rect.width / 2)
      const endX = Math.round(rect.left - OUTSIDE_DRAG_PX)
      const stepCount = Math.ceil((startX - endX) / SLOW_STEP_PX)
      const moves: Parameters<typeof mouseDrag>[0] = Array.from(
        { length: stepCount },
        (_unused, moveIndex) => ({
          type: "pointermove" as const,
          x: Math.max(endX, startX - SLOW_STEP_PX * (moveIndex + 1)),
          buttons: 1,
        })
      )
      const lastMove = moves[moves.length - 1]
      moves[moves.length - 1] = { ...lastMove, afterMs: SLOW_RELEASE_REST_MS }
      mouseDrag([
        { type: "pointerdown", x: startX, buttons: 1 },
        ...moves,
        { type: "pointerup", x: endX, buttons: 0 },
      ])
    })
    cy.wait(SETTLE_WAIT_MS)
    centredIndex().then((index) => {
      expect(index, "stages moved").to.be.at.least(MIN_OUTSIDE_STAGES)
    })
  })

  it("ends a mouse drag released outside, and the strip stays put on further moves", () => {
    openPicker()
    mouseDrag(
      [
        { type: "pointerdown", x: 300, buttons: 1 },
        { type: "pointermove", x: 270, buttons: 1 },
        { type: "pointermove", x: 240, buttons: 1 },
        // The release lands on the body, so the carousel never sees it.
        { type: "pointerup", x: 240, buttons: 0 },
        { type: "pointermove", x: 200, buttons: 0 },
      ],
      "body"
    )
    centredIndex().should("equal", 0)
    cy.get(CENTRED_SLIDE_SELECTOR).then(($slide) => {
      const settledIndex = $slide.attr("data-card-index")
      mouseDrag([
        { type: "pointermove", x: 100, buttons: 0 },
        { type: "pointermove", x: 50, buttons: 0 },
      ])
      cy.wait(NO_SELECT_WAIT_MS / 2)
      cy.get(CENTRED_SLIDE_SELECTOR).should("have.attr", "data-card-index", settledIndex)
    })
  })
})
