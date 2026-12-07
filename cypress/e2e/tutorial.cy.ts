/**
 * New player tutorial (feature 044): the welcome, the tour, the blocked controls, the forced first
 * battle, the closing, Skip, Replay and the restarts. Every test opts in with `cy.showTutorial()`
 * (the support file keeps the tutorial off otherwise), except the one that checks the shield.
 */

import { TUTORIAL_SCRIPT } from "../../src/data/tutorial.config"
import type { PlayerStateDto } from "../../src/types/api"
import type { BridgeEventMap } from "../../src/types/events"
import type { TutorialLine } from "../../src/types/tutorial"
import { getBridge } from "../support/bridge"
import { XP_FOR_LEVEL_2 } from "../support/heroXp"

const OVERLAY = '[data-testid="tutorial-overlay"]'
const LINE = '[data-testid="tutorial-line"]'
const GUIDE = '[data-testid="tutorial-guide"]'
const HIGHLIGHT = '[data-testid="tutorial-highlight"]'
const SKIP = '[data-testid="tutorial-skip"]'
const RUN_START_TIMEOUT_MS = 30000
const RUN_ENDED_TIMEOUT_MS = 10000
const PHONE_SIZES: ReadonlyArray<readonly [number, number]> = [
  [390, 844],
  [375, 667],
]
// SC-001: the whole tour in at most this many taps.
const MAX_TOUR_CLICKS = 30
const EDGE_TOLERANCE_PX = 1
// scrollHeight and clientHeight round differently, so a fitting line can differ by one pixel.
const LAYOUT_ROUNDING_PX = 1
// FR-047: Skip is at least 2.75rem (44 px) high. FR-048: the guide's left edge is within 2rem (32 px).
const MIN_SKIP_HEIGHT_PX = 44
const MAX_GUIDE_LEFT_PX = 32
const DESKTOP_VIEWPORT: readonly [number, number] = [1280, 800]
// Revision 1, FR-048: the 788 px tree is taller than the view at 390 x 844 and at 1280 x 800, so its
// three lines light only its top part; no other line of any tour is capped for a new guest.
const CAPPED_LINE_IDS: readonly string[] = ["skills-2", "skills-3", "skills-4"]
const ALL_LINES: readonly TutorialLine[] = [
  ...TUTORIAL_SCRIPT.tour,
  ...TUTORIAL_SCRIPT.startBattle,
  ...TUTORIAL_SCRIPT.closing,
  ...TUTORIAL_SCRIPT.skillsTour,
  ...TUTORIAL_SCRIPT.blacksmithTour,
]

interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

const rectOf = (element: Element): Rect => {
  const box = element.getBoundingClientRect()
  return { left: box.left, top: box.top, right: box.right, bottom: box.bottom }
}

const intersects = (first: Rect, second: Rect): boolean =>
  first.left < second.right - EDGE_TOLERANCE_PX &&
  second.left < first.right - EDGE_TOLERANCE_PX &&
  first.top < second.bottom - EDGE_TOLERANCE_PX &&
  second.top < first.bottom - EDGE_TOLERANCE_PX

const isInsideBounds = (inner: Rect, bounds: Rect): boolean =>
  inner.left >= bounds.left - EDGE_TOLERANCE_PX &&
  inner.top >= bounds.top - EDGE_TOLERANCE_PX &&
  inner.right <= bounds.right + EDGE_TOLERANCE_PX &&
  inner.bottom <= bounds.bottom + EDGE_TOLERANCE_PX

const windowBounds = (win: Window): Rect => ({
  left: 0,
  top: 0,
  right: win.innerWidth,
  bottom: win.innerHeight,
})

let clickCount = 0

/** A click on the dim area, away from the guide block: the overlay counts it as a tap. */
const clickAway = (): void => {
  clickCount += 1
  cy.get("body").click(3, 3)
}

/**
 * Taps the current line: one click completes it while it types out, one more moves on. A line that
 * was already done only needs the second click, so the first click is verified before the second.
 */
const tapThroughLine = (): void => {
  cy.get(LINE)
    .invoke("attr", "data-line-id")
    .then((lineId) => {
      clickAway()
      cy.get(LINE).should(($line) => {
        const moved = $line.attr("data-line-id") !== lineId
        expect(moved || $line.attr("data-done") === "true", "line completed or moved on").to.equal(
          true
        )
      })
      cy.get(LINE).then(($line) => {
        if ($line.attr("data-line-id") === lineId) clickAway()
      })
    })
}

const expectLine = (lineId: string): void => {
  cy.get(LINE).should("have.attr", "data-line-id", lineId)
}

const expectLineDone = (lineId: string): void => {
  cy.get(LINE).should("have.attr", "data-line-id", lineId).and("have.attr", "data-done", "true")
}

/** Taps through the tour until the line `lineId` shows (a `button` line is passed with Ready!). */
const tapUntilLine = (lineId: string): void => {
  const tourLines = TUTORIAL_SCRIPT.tour
  const index = tourLines.findIndex((line) => line.id === lineId)
  if (index < 0) throw new Error(`Unknown tour line ${lineId}`)
  for (let position = 0; position < index; position += 1) {
    const line = tourLines[position]
    expectLine(line.id)
    if (line.wait === "button") {
      expectLineDone(line.id)
      cy.get('[data-testid="tutorial-ready"]').click()
    } else {
      tapThroughLine()
    }
  }
  expectLine(lineId)
}

/** True when the topmost element at the point is inside the overlay (so a click is not for the lobby). */
const topElementInOverlay = (x: number, y: number): Cypress.Chainable<boolean> =>
  cy.document().then((doc) => {
    const top = doc.elementFromPoint(x, y)
    return top !== null && top.closest(OVERLAY) !== null
  })

const expectBlockedAt = (x: number, y: number, what: string): void => {
  topElementInOverlay(x, y).then((blocked) => {
    expect(blocked, `${what} is covered by the overlay at (${x}, ${y})`).to.equal(true)
  })
}

/** The centre of an element's box clipped to the viewport. */
const centreOf = (selector: string): Cypress.Chainable<{ x: number; y: number }> =>
  cy.get(selector).then(($element) =>
    cy.window().then((win) => {
      const box = $element[0].getBoundingClientRect()
      const left = Math.max(box.left, 0)
      const right = Math.min(box.right, win.innerWidth)
      const top = Math.max(box.top, 0)
      const bottom = Math.min(box.bottom, win.innerHeight)
      return { x: (left + right) / 2, y: (top + bottom) / 2 }
    })
  )

/**
 * The geometry rules of a line (FR-010, FR-047, FR-048, SC-005, SC-011, SC-012, SC-014). The lit box
 * is the highlight's box (Revision 1, FR-048: a tall lit thing lights its top part). Every line: Skip is
 * inside the window, at least 44 px high and clear of the guide and the highlight; the guide's left edge is
 * near the window's left edge; the line text fits without scrolling.
 */
const expectLayoutOfLine = (lineId: string): void => {
  const scriptLine = ALL_LINES.find((candidate) => candidate.id === lineId)
  if (scriptLine === undefined) throw new Error(`Unknown line ${lineId}`)
  const target = scriptLine.target
  cy.window().should((win) => {
    const doc = win.document
    const guide = doc.querySelector(GUIDE)
    expect(guide, "guide block").to.not.equal(null)
    const guideBox = rectOf(guide as Element)
    expect(isInsideBounds(guideBox, windowBounds(win)), "guide fully in the viewport").to.equal(
      true
    )
    expect(guideBox.left, "guide's left edge near the left edge").to.be.within(
      -EDGE_TOLERANCE_PX,
      MAX_GUIDE_LEFT_PX
    )
    const skip = doc.querySelector(SKIP)
    expect(skip, "Skip button").to.not.equal(null)
    const skipBox = rectOf(skip as Element)
    expect(isInsideBounds(skipBox, windowBounds(win)), "Skip fully in the viewport").to.equal(true)
    expect(skipBox.bottom - skipBox.top, "Skip height").to.be.at.least(
      MIN_SKIP_HEIGHT_PX - EDGE_TOLERANCE_PX
    )
    expect(intersects(skipBox, guideBox), "Skip does not cover the guide").to.equal(false)
    const highlight = doc.querySelector(HIGHLIGHT)
    if (target === null) {
      expect(highlight, `no highlight on ${lineId}`).to.equal(null)
    } else {
      const lit = doc.querySelector(`[data-tutorial-target="${target}"]`)
      expect(lit, `lit element ${target}`).to.not.equal(null)
      expect(highlight, `highlight on ${lineId}`).to.not.equal(null)
      const litBox = rectOf(lit as Element)
      const highlightBox = rectOf(highlight as Element)
      const viewport = (lit as Element).closest("[data-tutorial-viewport]")
      const bounds = viewport === null ? windowBounds(win) : rectOf(viewport)
      expect(isInsideBounds(highlightBox, bounds), `highlight of ${target} inside its bounds`).to.equal(true)
      expect(intersects(highlightBox, guideBox), `guide does not cover ${target}`).to.equal(false)
      expect(intersects(highlightBox, skipBox), `Skip does not cover ${target}`).to.equal(false)
      doc.querySelectorAll('[data-testid="tutorial-dim"]').forEach((panel) => {
        expect(intersects(highlightBox, rectOf(panel)), `no dim panel over ${target}`).to.equal(false)
      })
      const expectCapped = CAPPED_LINE_IDS.includes(lineId)
      expect(highlight?.getAttribute("data-capped"), `data-capped on ${lineId}`).to.equal(
        String(expectCapped)
      )
      expect(Math.abs(highlightBox.top - litBox.top), `highlight top of ${target}`).to.be.at.most(
        LAYOUT_ROUNDING_PX
      )
      if (!expectCapped) {
        expect(Math.abs(highlightBox.left - litBox.left), `highlight left of ${target}`).to.be.at.most(
          LAYOUT_ROUNDING_PX
        )
        expect(Math.abs(highlightBox.right - litBox.right), `highlight right of ${target}`).to.be.at.most(
          LAYOUT_ROUNDING_PX
        )
        expect(Math.abs(highlightBox.bottom - litBox.bottom), `highlight bottom of ${target}`).to.be.at.most(
          LAYOUT_ROUNDING_PX
        )
      }
    }
    const line = doc.querySelector(LINE) as HTMLElement
    expect(line.scrollHeight, "line text fits without scrolling").to.be.at.most(
      line.clientHeight + LAYOUT_ROUNDING_PX
    )
  })
}

/**
 * Walks `tap` and `button` lines as a fast tapper: completes each line, checks its layout, then moves
 * on (a `button` line with Ready!, a `tap` line with one more tap; the last line of a phase ends it).
 */
const walkLines = (
  lines: readonly TutorialLine[],
  extraCheck?: (line: TutorialLine) => void
): void => {
  lines.forEach((line) => {
    expectLine(line.id)
    clickAway()
    expectLineDone(line.id)
    expectLayoutOfLine(line.id)
    extraCheck?.(line)
    if (line.wait === "button") {
      clickCount += 1
      cy.get('[data-testid="tutorial-ready"]').click()
    } else if (line.wait === "tap") {
      clickAway()
    }
  })
}

/** A point in the visible part of a hero card that is not the centred one, and its hero id. */
const sideHeroCardPoint = (): Cypress.Chainable<{ x: number; y: number; heroId: string }> =>
  cy.get('[data-component="hero-select-carousel"]').then(($carousel) => {
    const carouselBox = $carousel[0].getBoundingClientRect()
    const carouselMiddle = (carouselBox.left + carouselBox.right) / 2
    const cards = Array.from($carousel[0].querySelectorAll('[data-testid^="hero-card-"]'))
    const candidates = cards
      .map((card) => {
        const box = card.getBoundingClientRect()
        const left = Math.max(box.left, carouselBox.left)
        const right = Math.min(box.right, carouselBox.right)
        const heroId = (card.getAttribute("data-testid") ?? "").replace("hero-card-", "")
        return { heroId, left, right, top: box.top, bottom: box.bottom, box }
      })
      .filter((card) => card.right - card.left > 10)
      .filter((card) => {
        const cardMiddle = (card.box.left + card.box.right) / 2
        return Math.abs(cardMiddle - carouselMiddle) > card.box.width / 2
      })
    expect(candidates.length, "a visible side hero card").to.be.greaterThan(0)
    const side = candidates[0]
    return {
      x: (side.left + side.right) / 2,
      y: (side.top + side.bottom) / 2,
      heroId: side.heroId,
    }
  })

const startNewPlayer = (): void => {
  cy.showTutorial()
  cy.newGuestSession()
  cy.seedDeviceKey()
}

/**
 * Listens for the next `run:started` now and returns the step that waits for it. Queue the click
 * that starts the run between the two: a wait queued before the click would never end.
 */
const listenForRunStarted = (): (() => Cypress.Chainable<BridgeEventMap["run:started"]>) => {
  const holder: { promise: Promise<BridgeEventMap["run:started"]> | null } = { promise: null }
  cy.window().then((win) => {
    holder.promise = new Promise((resolve) => {
      getBridge(win).once("run:started", resolve)
    })
  })
  return () =>
    cy.then(() =>
      cy.wrap<Promise<BridgeEventMap["run:started"]>, BridgeEventMap["run:started"]>(
        holder.promise as Promise<BridgeEventMap["run:started"]>,
        { timeout: RUN_START_TIMEOUT_MS }
      )
    )
}

/** Opens the lobby on the START BATTLE step and starts the first battle through the lit button. */
const startFirstBattle = (): void => {
  cy.playerAction({ type: "tutorial", event: "tourDone" })
  cy.visit("/")
  expectLine("start-1")
  const awaitStarted = listenForRunStarted()
  cy.get('[data-testid="start-battle"]').click()
  awaitStarted()
  cy.get('[data-testid="game-canvas"]').should("be.visible")
}

/** Ends the run from the pause menu and returns to the lobby. */
const surrenderToLobby = (): void => {
  cy.get('[data-testid="hud-pause"]').click()
  let ended: Promise<BridgeEventMap["run:ended"]>
  cy.window().then((win) => {
    ended = new Promise((resolve) => {
      getBridge(win).once("run:ended", resolve)
    })
  })
  cy.surrenderFromPause()
  cy.then(() =>
    cy.wrap<Promise<BridgeEventMap["run:ended"]>, BridgeEventMap["run:ended"]>(ended, {
      timeout: RUN_ENDED_TIMEOUT_MS,
    })
  )
  cy.get('[data-testid="run-result-return"]').click()
  cy.get('[data-testid="home-root"]').should("exist")
}

// No value import from ../support/server here: Cypress bundles a spec's imports separately from the
// support file, so a second copy of that module would register its own tutorial-off seed, which
// `cy.showTutorial()` cannot take back.
const POLL_ATTEMPTS = 20
const POLL_INTERVAL_MS = 250

/** Polls the server's player state until `check` holds (the app saves in the background). */
const waitForPlayerState = (
  check: (state: PlayerStateDto) => boolean,
  description: string,
  attemptsLeft = POLL_ATTEMPTS
): Cypress.Chainable<PlayerStateDto> =>
  cy.playerState().then((state) => {
    if (check(state)) return cy.wrap(state, { log: false })
    if (attemptsLeft <= 1) throw new Error(`Player state never showed: ${description}`)
    cy.wait(POLL_INTERVAL_MS, { log: false })
    return waitForPlayerState(check, description, attemptsLeft - 1)
  })

const tutorialStepIs = (step: PlayerStateDto["tutorialStep"]): Cypress.Chainable<PlayerStateDto> =>
  waitForPlayerState((state) => state.tutorialStep === step, `tutorialStep ${step}`)

describe("New player tutorial", () => {
  beforeEach(() => {
    clickCount = 0
  })

  it("welcomes a new guest: a click completes the line, the next click moves on", () => {
    startNewPlayer()
    cy.visit("/")
    cy.get(OVERLAY).should("be.visible")
    expectLine("welcome-1")
    cy.get(LINE).should("have.attr", "data-done", "false")
    cy.get("body").click(3, 3)
    expectLineDone("welcome-1")
    cy.get("body").click(3, 3)
    expectLine("welcome-2")
  })

  it("runs the whole tour in script order with every lit thing fully visible", () => {
    startNewPlayer()
    cy.visit("/")
    // A player who taps as fast as possible: one tap completes the line, one more moves on.
    walkLines(TUTORIAL_SCRIPT.tour)
    expectLine("start-1")
    expectLayoutOfLine("start-1")
    cy.then(() => {
      expect(clickCount, "taps for the whole tour").to.be.at.most(MAX_TOUR_CLICKS)
    })
    tutorialStepIs("tourDone")
  })

  PHONE_SIZES.forEach(([width, height]) => {
    it(`blocks the account button and hero cards at ${width} x ${height}`, () => {
      cy.viewport(width, height)
      startNewPlayer()
      cy.visit("/")
      tapUntilLine("heroes-1")
      expectLineDone("heroes-1")

      // A normal heroes line: a side hero card is covered and a click there changes nothing.
      let selectedBefore = ""
      cy.playerState().then((state) => {
        selectedBefore = state.selectedHeroId
      })
      sideHeroCardPoint().then(({ x, y }) => {
        expectBlockedAt(x, y, "side hero card on a normal line")
        cy.get("body").click(x, y)
        cy.wait(500)
        cy.playerState().then((state) => {
          expect(state.selectedHeroId, "selected hero after a blocked click").to.equal(
            selectedBefore
          )
        })
        // The click was a tap in the overlay: the finished line moved on.
        expectLine("heroes-2")
      })

      // The pick line: the account button stays blocked, even at its lowest visible point.
      tapThroughLine()
      expectLine("heroes-3")
      tapThroughLine()
      expectLine("heroes-pick")
      expectLineDone("heroes-pick")
      cy.get('[data-testid="account-button"]').then(($button) => {
        cy.window().then((win) => {
          const box = $button[0].getBoundingClientRect()
          const centre = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }
          const lowest = {
            x: centre.x,
            y: Math.min(box.bottom, win.innerHeight) - 1,
          }
          expectBlockedAt(centre.x, centre.y, "account button centre")
          expectBlockedAt(lowest.x, lowest.y, "account button lowest visible point")
          cy.get("body").click(lowest.x, lowest.y)
          cy.get('[data-testid="account-view"]').should("not.exist")
        })
      })
    })
  })

  it("lets the hero pick work, then forces START BATTLE", () => {
    startNewPlayer()
    cy.visit("/")
    tapUntilLine("heroes-pick")
    expectLineDone("heroes-pick")
    let pickedHeroId = ""
    sideHeroCardPoint().then(({ heroId }) => {
      pickedHeroId = heroId
      cy.selectHero(heroId)
    })
    cy.then(() => {
      waitForPlayerState(
        (state) => state.selectedHeroId === pickedHeroId,
        `selected hero ${pickedHeroId}`
      )
    })
    cy.get('[data-testid="tutorial-ready"]').click()
    expectLine("stage-1")

    // The remaining tour lines, then START BATTLE.
    tapThroughLine()
    expectLine("stage-2")
    tapThroughLine()
    expectLine("stage-3")
    tapThroughLine()
    expectLine("tabs-1")
    tapThroughLine()
    expectLine("start-1")
    expectLineDone("start-1")
    expectLayoutOfLine("start-1")

    const blockedSelectors = [
      '[data-testid="tab-blacksmith"]',
      '[data-testid="tab-character"]',
      '[data-testid="tab-battle"]',
      '[data-testid="tab-skills"]',
      '[data-testid="tab-shop"]',
      '[data-testid="account-button"]',
      '[data-testid="lobby-stage-card"]',
      '[data-testid="difficulty-normal"]',
      '[data-testid="difficulty-hard"]',
    ]
    blockedSelectors.forEach((selector) => {
      centreOf(selector).then(({ x, y }) => {
        expectBlockedAt(x, y, selector)
      })
    })
    sideHeroCardPoint().then(({ x, y }) => {
      expectBlockedAt(x, y, "side hero card")
    })
    centreOf('[data-testid="start-battle"]').then(({ x, y }) => {
      cy.document().then((doc) => {
        const top = doc.elementFromPoint(x, y)
        expect(
          top?.closest('[data-testid="start-battle"]'),
          "START BATTLE is reachable"
        ).to.not.equal(null)
      })
    })
    tutorialStepIs("tourDone")
  })

  it("runs the forced first battle and the closing", () => {
    startNewPlayer()
    startFirstBattle()
    cy.get(OVERLAY).should("not.exist")
    waitForPlayerState((state) => state.tutorialStep === "battleStarted", "battleStarted")

    surrenderToLobby()
    expectLine("closing-1")
    tapThroughLine()

    // Revision 1, FR-053: the closing asks for the Character tab, then tours the Character screen.
    expectLine("closing-tab")
    cy.get('[data-testid="tutorial-continue"]').should("not.exist")
    clickAway()
    expectLineDone("closing-tab")
    clickAway()
    expectLine("closing-tab")
    cy.get('[data-testid="tutorial-continue"]').should("not.exist")
    expectLayoutOfLine("closing-tab")
    cy.get('[data-testid="tab-character"]').click()

    TUTORIAL_SCRIPT.closing.slice(2).forEach((line) => {
      expectLine(line.id)
      clickAway()
      expectLineDone(line.id)
      expectLayoutOfLine(line.id)
      cy.get(OVERLAY).should("have.attr", "data-target", line.target ?? "none")
      clickAway()
    })
    cy.get(OVERLAY).should("not.exist")
    tutorialStepIs("finished")
    cy.get('[data-testid="tab-character"]').should("be.visible")

    // The short battle's XP or loot must not bring a side tour in on the reload.
    cy.playerAction({ type: "tutorial", event: "skillsTourDone" })
    cy.playerAction({ type: "tutorial", event: "blacksmithTourDone" })
    cy.reload()
    cy.get('[data-testid="tab-battle"]').click()
    cy.get('[data-testid="home-root"]').should("exist")
    cy.wait(1000)
    cy.get(OVERLAY).should("not.exist")
  })

  it("skips after a confirmation", () => {
    startNewPlayer()
    cy.visit("/")
    expectLine("welcome-1")
    cy.get('[data-testid="tutorial-skip"]').click()
    cy.get('[data-testid="confirm-cancel"]').click()
    cy.get('[data-testid="confirm-accept"]').should("not.exist")
    expectLine("welcome-1")
    cy.get('[data-testid="tutorial-skip"]').click()
    cy.get('[data-testid="confirm-accept"]').click()
    cy.get(OVERLAY).should("not.exist")
    tutorialStepIs("finished")
    cy.get('[data-testid="tab-character"]').click()
    cy.get('[data-testid="home-root"]').should("not.exist")
  })

  it("replays from the account screen", () => {
    startNewPlayer()
    cy.playerAction({ type: "tutorial", event: "finish" })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.get(OVERLAY).should("not.exist")
    cy.get('[data-testid="account-button"]').click()
    cy.get('[data-testid="account-replay-tutorial"]').click()
    cy.get('[data-testid="account-view"]').should("not.exist")
    expectLine("welcome-1")
  })

  it("restarts on the welcome after a reload mid-tour", () => {
    startNewPlayer()
    cy.visit("/")
    expectLine("welcome-1")
    tapThroughLine()
    expectLine("welcome-2")
    cy.reload()
    expectLine("welcome-1")
  })

  it("opens directly on START BATTLE and keeps it over a reload", () => {
    startNewPlayer()
    cy.playerAction({ type: "tutorial", event: "tourDone" })
    cy.visit("/")
    expectLine("start-1")
    cy.reload()
    expectLine("start-1")
  })

  it("shows no tutorial without the opt-in (the support file's shield)", () => {
    cy.newGuestSession()
    cy.seedDeviceKey()
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.wait(1000)
    cy.get(OVERLAY).should("not.exist")
  })

  it("offers the resume without the guide, and the closing follows the resumed run", () => {
    startNewPlayer()
    startFirstBattle()
    cy.waitForHeartbeat()
    cy.reload()
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")
    cy.get(OVERLAY).should("not.exist")
    const awaitResumed = listenForRunStarted()
    cy.get('[data-testid="resume-run-confirm"]').click()
    awaitResumed()
    cy.get('[data-testid="game-canvas"]').should("be.visible")
    surrenderToLobby()
    expectLine("closing-1")
  })

  it("shows the closing after the resume offer is declined", () => {
    startNewPlayer()
    startFirstBattle()
    cy.waitForHeartbeat()
    cy.reload()
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")
    cy.get(OVERLAY).should("not.exist")
    cy.get('[data-testid="resume-run-surrender"]').click()
    cy.get('[data-testid="resume-run-modal"]').should("not.exist")
    cy.get('[data-testid="home-root"]').should("exist")
    expectLine("closing-1")
  })

  // ── Revision 1: the side tours (US7, US8) and the desktop placement (SC-011 to SC-014) ──

  /** Finishes the first tutorial on the server, gives the selected hero a skill point. */
  const grantSkillPoint = (): void => {
    cy.playerAction({ type: "tutorial", event: "finish" })
    cy.playerState().then((state) => {
      cy.devGrant({ heroXp: { [state.selectedHeroId]: XP_FOR_LEVEL_2 } })
      cy.playerState().then((granted) => {
        expect(
          granted.heroProgression[granted.selectedHeroId].passivePoints,
          "the selected hero's unspent points"
        ).to.be.at.least(1)
      })
    })
  }

  /** Finishes the first tutorial on the server, gives the player an upgrade scroll. */
  const grantMaterial = (): void => {
    cy.playerAction({ type: "tutorial", event: "finish" })
    cy.devGrant({ materials: { scroll_low: 1 } })
  }

  /** Asserts that only the lit tab button of a tab line reaches the lobby. */
  const expectOnlyTabWorks = (litTab: string, blockedTabs: readonly string[]): void => {
    blockedTabs.forEach((tab) => {
      centreOf(`[data-testid="${tab}"]`).then(({ x, y }) => {
        expectBlockedAt(x, y, tab)
      })
    })
    centreOf(`[data-testid="${litTab}"]`).then(({ x, y }) => {
      topElementInOverlay(x, y).then((blocked) => {
        expect(blocked, `${litTab} is reachable`).to.equal(false)
      })
    })
  }

  /** Runs a side tour from its tab line to its end, with the layout checked on every line. */
  const runSideTour = (
    phase: "skillsTour" | "blacksmithTour",
    lines: readonly TutorialLine[],
    litTab: string,
    blockedTabs: readonly string[]
  ): void => {
    cy.get(OVERLAY).should("have.attr", "data-phase", phase)
    expectLine(lines[0].id)
    expectLayoutOfLine(lines[0].id)
    expectOnlyTabWorks(litTab, blockedTabs)
    cy.get(`[data-testid="${litTab}"]`).click()
    walkLines(lines.slice(1), (line) => {
      cy.get(OVERLAY).should("have.attr", "data-target", line.target ?? "none")
    })
    cy.get(OVERLAY).should("not.exist")
  }

  it("runs the Skills tour once when the selected hero holds a point", () => {
    startNewPlayer()
    grantSkillPoint()
    cy.visit("/")
    runSideTour("skillsTour", TUTORIAL_SCRIPT.skillsTour, "tab-skills", [
      "tab-character",
      "tab-battle",
    ])
    waitForPlayerState((state) => state.tutorialToursDone.includes("skills"), "skills tour done")
    cy.playerState().then((state) => {
      expect(state.tutorialToursDone).to.not.include("blacksmith")
    })
    cy.reload()
    cy.get('[data-testid="home-root"]').should("exist")
    cy.wait(1000)
    cy.get(OVERLAY).should("not.exist")
  })

  it("runs the Blacksmith tour once when the player owns a material", () => {
    startNewPlayer()
    grantMaterial()
    cy.visit("/")
    runSideTour("blacksmithTour", TUTORIAL_SCRIPT.blacksmithTour, "tab-blacksmith", [
      "tab-character",
      "tab-battle",
      "tab-skills",
    ])
    waitForPlayerState(
      (state) => state.tutorialToursDone.includes("blacksmith"),
      "blacksmith tour done"
    )
    cy.reload()
    cy.get('[data-testid="home-root"]').should("exist")
    cy.wait(1000)
    cy.get(OVERLAY).should("not.exist")
  })

  it("plays the Skills tour first and the Blacksmith tour next visit when both are due", () => {
    startNewPlayer()
    grantSkillPoint()
    cy.devGrant({ materials: { scroll_low: 1 } })
    cy.visit("/")
    expectLine("skills-tab")
    cy.get(SKIP).click()
    cy.get('[data-testid="confirm-accept"]').click()
    cy.get(OVERLAY).should("not.exist")
    waitForPlayerState(
      (state) => state.tutorialToursDone.includes("skills"),
      "skills tour done after Skip"
    )
    cy.playerState().then((state) => {
      expect(state.tutorialToursDone).to.not.include("blacksmith")
      expect(state.tutorialStep).to.equal("finished")
    })
    cy.reload()
    cy.get(OVERLAY).should("have.attr", "data-phase", "blacksmithTour")
    expectLine("blacksmith-tab")
  })

  it("makes the side tours due again after a replay", () => {
    startNewPlayer()
    grantSkillPoint()
    cy.devGrant({ materials: { scroll_low: 1 } })
    cy.playerAction({ type: "tutorial", event: "skillsTourDone" })
    cy.playerAction({ type: "tutorial", event: "blacksmithTourDone" })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.wait(1000)
    cy.get(OVERLAY).should("not.exist")
    cy.get('[data-testid="account-button"]').click()
    cy.get('[data-testid="account-replay-tutorial"]').click()
    expectLine("welcome-1")
    cy.get(SKIP).click()
    cy.get('[data-testid="confirm-accept"]').click()
    cy.get(OVERLAY).should("not.exist")
    tutorialStepIs("finished")
    cy.reload()
    expectLine("skills-tab")
  })

  describe("on a desktop screen (1280 x 800)", () => {
    beforeEach(() => {
      cy.viewport(DESKTOP_VIEWPORT[0], DESKTOP_VIEWPORT[1])
    })

    it("keeps the welcome lines off the stage card and START BATTLE", () => {
      startNewPlayer()
      cy.visit("/")
      TUTORIAL_SCRIPT.tour.slice(0, 3).forEach((line) => {
        expectLine(line.id)
        clickAway()
        expectLineDone(line.id)
        cy.window().should((win) => {
          const guideBox = rectOf(win.document.querySelector(GUIDE) as Element)
          ;['[data-testid="lobby-stage-card"]', '[data-testid="start-battle"]'].forEach(
            (selector) => {
              const avoided = win.document.querySelector(selector)
              expect(avoided, selector).to.not.equal(null)
              expect(
                intersects(guideBox, rectOf(avoided as Element)),
                `guide on ${line.id} does not cover ${selector}`
              ).to.equal(false)
            }
          )
        })
        expectLayoutOfLine(line.id)
        clickAway()
      })
    })

    it("places every line of the Battle tab tour and keeps Skip off START BATTLE", () => {
      startNewPlayer()
      cy.visit("/")
      walkLines(TUTORIAL_SCRIPT.tour)
      expectLine("start-1")
      expectLineDone("start-1")
      expectLayoutOfLine("start-1")
      cy.window().should((win) => {
        const skipBox = rectOf(win.document.querySelector(SKIP) as Element)
        const startBox = rectOf(
          win.document.querySelector('[data-testid="start-battle"]') as Element
        )
        expect(intersects(skipBox, startBox), "Skip does not cover START BATTLE").to.equal(false)
      })
    })

    it("places every line of the Skills tour", () => {
      startNewPlayer()
      grantSkillPoint()
      cy.visit("/")
      runSideTour("skillsTour", TUTORIAL_SCRIPT.skillsTour, "tab-skills", [
        "tab-character",
        "tab-battle",
      ])
    })

    it("places every line of the Blacksmith tour", () => {
      startNewPlayer()
      grantMaterial()
      cy.visit("/")
      runSideTour("blacksmithTour", TUTORIAL_SCRIPT.blacksmithTour, "tab-blacksmith", [
        "tab-character",
        "tab-battle",
        "tab-skills",
      ])
    })
  })
})
