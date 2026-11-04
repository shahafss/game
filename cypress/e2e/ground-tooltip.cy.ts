/**
 * Ground tooltip with the mouse E2E (feature 025, T023; US3 acceptance 1, 4-6; SC-005, SC-006).
 * Against the real server (DEV_TOOLS=1): a left click on a drop on the ground opens a label with
 * its name and the run keeps going; a click on empty ground closes it; picking the drop up closes
 * it. A touch never opens a tooltip: that is covered by the unit tests of `GroundTooltipSystem`
 * and by the user's play-test (this spec does not emulate touch).
 *
 * The drop's place is read from the next heartbeat (`snapshot.loot`), not computed, so an obstacle
 * that moved the drop (`resolvePoint`) cannot make the click miss. The camera centres the hero, so
 * the drop is on the canvas at its centre plus the world offset to the hero.
 */

import type { MidRunSnapshot } from "../../src/types/save"
import type { ItemId } from "../../src/types/ids"
import { buildWeaponItem } from "../support/storage"

const CANVAS = '[data-testid="game-canvas"] canvas'
const TOOLTIP = '[data-testid="ground-tooltip"]'
const LEVEL_UP_MODAL = '[data-testid="levelup-modal"]'
// Well outside the base pickup radius of 80 px (src/types/character.ts), so the drop stays put.
const DROP_OFFSET_X_PX = 160
const ITEM_NAME = "Sword of Dexterity"
// The camera follows the hero with a lerp: wait until it has settled before reading positions.
const CAMERA_SETTLE_MS = 1000
const PICKUP_TIMEOUT_MS = 15000
const KEY_RIGHT = { key: "ArrowRight", code: "ArrowRight", keyCode: 39 } as const

const item = buildWeaponItem("sword", { id: "e2e-tooltip" as ItemId, rarity: "rare" })

/** The click position of the drop on the canvas, from the heartbeat. */
const dropCanvasPoint = (snapshot: MidRunSnapshot, canvas: HTMLElement) => {
  const entry = snapshot.loot.find(
    (candidate) => candidate.type === "gear" && candidate.item.id === item.id
  )
  if (entry === undefined || entry.type !== "gear") throw new Error("the spawned drop is not in the heartbeat")
  const rect = canvas.getBoundingClientRect()
  return {
    x: Math.round(rect.width / 2 + (entry.x - snapshot.heroPosition.x)),
    y: Math.round(rect.height / 2 + (entry.y - snapshot.heroPosition.y)),
  }
}

const pressRight = (win: Window, type: "keydown" | "keyup"): void => {
  win.dispatchEvent(new KeyboardEvent(type, { ...KEY_RIGHT, bubbles: true }))
}

describe("Ground tooltip with the mouse", () => {
  beforeEach(() => {
    cy.newGuestSession()
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })
    cy.bridgeEmit("cmd:debug-invulnerable", {}) // touch damage would end the run
    cy.answerLevelUpIfOpen()
    cy.spawnLoot("gear", DROP_OFFSET_X_PX, 0, item)
    cy.wait(CAMERA_SETTLE_MS)
    // The next heartbeat holds the drop and the hero's place.
    cy.waitForHeartbeat()
  })

  it("opens a label with the name on a click, keeps the run going, and closes on empty ground", () => {
    cy.get<MidRunSnapshot>("@heartbeat").then((snapshot) => {
      cy.get(CANVAS).then(($canvas) => {
        const point = dropCanvasPoint(snapshot, $canvas[0])
        cy.get(CANVAS).click(point.x, point.y)
      })
      cy.get(TOOLTIP)
        .should("contain.text", ITEM_NAME)
        .should(($label) => {
          // Cypress's own visibility check calls this label hidden although it is drawn: the label
          // sits in the fixed App root with pointer-events: none, which makes Cypress's
          // elementFromPoint check fail. So check the rect inside the canvas and the computed
          // style (visibility, opacity) here instead.
          const style = getComputedStyle($label[0])
          expect(style.visibility, "label visibility").to.equal("visible")
          expect(style.opacity, "label opacity").not.to.equal("0")
          const labelRect = $label[0].getBoundingClientRect()
          const canvasRect = Cypress.$(CANVAS)[0].getBoundingClientRect()
          expect(labelRect.width, "label width").to.be.greaterThan(0)
          expect(labelRect.left, "label left").to.be.at.least(canvasRect.left)
          expect(labelRect.right, "label right").to.be.at.most(canvasRect.right)
          expect(labelRect.top, "label top").to.be.at.least(canvasRect.top)
          expect(labelRect.bottom, "label bottom").to.be.at.most(canvasRect.bottom)
        })

      // The run keeps going: the stage clock advances while the label is open.
      cy.waitForHeartbeat()
      cy.get<MidRunSnapshot>("@heartbeat").then((later) => {
        expect(later.stageTimeMs, "stage time while the label is open").to.be.greaterThan(
          snapshot.stageTimeMs
        )
      })
      cy.get(TOOLTIP).should("contain.text", ITEM_NAME)

      // A click on empty ground (the canvas corner) closes it.
      cy.get(CANVAS).click(8, 8)
      cy.get(TOOLTIP).should("not.exist")
    })
  })

  it("closes the label when the hero picks the drop up", () => {
    cy.get<MidRunSnapshot>("@heartbeat").then((snapshot) => {
      cy.get(CANVAS).then(($canvas) => {
        const point = dropCanvasPoint(snapshot, $canvas[0])
        cy.get(CANVAS).click(point.x, point.y)
      })
      cy.get(TOOLTIP).should("contain.text", ITEM_NAME)
    })

    // Walk right with the keyboard until the drop is collected.
    cy.window().then((win) => pressRight(win, "keydown"))
    cy.get(TOOLTIP, { timeout: PICKUP_TIMEOUT_MS }).should("not.exist")
    cy.window().then((win) => pressRight(win, "keyup"))

    // A level-up offer would also close the label (it pauses the run), so rule that out and check
    // that the drop is really gone from the next heartbeat.
    cy.get(LEVEL_UP_MODAL).should("not.exist")
    cy.waitForHeartbeat()
    cy.get<MidRunSnapshot>("@heartbeat").then((later) => {
      const stillThere = later.loot.some(
        (candidate) => candidate.type === "gear" && candidate.item.id === item.id
      )
      expect(stillThere, "the drop is still in the heartbeat after the label closed").to.equal(false)
    })
  })
})
