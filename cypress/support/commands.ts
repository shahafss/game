/// <reference types="cypress" />
import type { BridgeEventKey, BridgeEventMap } from "../../src/types/events"
import type { MidRunSnapshot } from "../../src/types/save"
import type { Item } from "../../src/types/item"
import { getBridge } from "./bridge"

// Rules for every helper below (research R7):
//  - No `cy.*` command runs inside a Promise executor or a bridge callback.
//  - Register the bridge listener BEFORE the action that triggers the event, keep the
//    resulting Promise in a local variable, issue the cy action, then `cy.wrap(promise)`.
//  - Bridge emits are synchronous, so a listener registered earlier always sees the event.

const RUN_START_TIMEOUT_MS = 15000
const HEARTBEAT_TIMEOUT_MS = 10000
const LEVEL_UP_TIMEOUT_MS = 8000
const COOLDOWN_TIMEOUT_MS = 5000

const LEVEL_UP_MODAL_SELECTOR = '[data-testid="levelup-modal"]'
const LEVEL_UP_CARD_PREFIX = "levelup-card-"
// Feature 030: the card row has the id `levelup-card-row`, which the prefix also matches; the
// helpers want the cards only.
const LEVEL_UP_CARD_SELECTOR = `[data-testid^="${LEVEL_UP_CARD_PREFIX}"]:not([data-testid="levelup-card-row"])`

/** Allowed distance between a spawned chest and the position it was asked for. */
const CHEST_POSITION_TOLERANCE_PX = 1
/** The hero's base pickup radius: a chest spawned closer than this opens at once. */
const CHEST_OPEN_RADIUS_PX = 80
/** Heartbeats (one every 3 s) `spawnLoot("chest")` waits for a chest at the hero to be opened. */
const CHEST_OPEN_HEARTBEATS = 3

/** Resolves with the payload of the next `event`. Registers the listener immediately. */
const nextBridgeEvent = <K extends BridgeEventKey>(
  win: Window,
  event: K
): Promise<BridgeEventMap[K]> =>
  new Promise<BridgeEventMap[K]>((resolve) => {
    getBridge(win).once(event, resolve)
  })

/**
 * Captures the first `run:heartbeat` snapshot synchronously into `holder.snapshot`.
 * `beginRun()` saves its first heartbeat before it emits `run:started`, so by the time
 * `run:started` resolves the holder is already filled.
 */
interface SnapshotHolder {
  snapshot: MidRunSnapshot | null
  stop: () => void
}

const captureFirstHeartbeat = (win: Window): SnapshotHolder => {
  const holder: SnapshotHolder = { snapshot: null, stop: () => undefined }
  holder.stop = getBridge(win).on("run:heartbeat", ({ snapshot }) => {
    if (holder.snapshot === null) holder.snapshot = snapshot
  })
  return holder
}

/**
 * If a level-up offer is open, clicks its first card and resolves once the pick is applied
 * (the scene resumes in the same synchronous step as `run:levelup-applied`); otherwise resolves
 * at once. The listener is registered before the click. Runs inside one `cy.window().then`
 * callback together with the caller's emit, so no game frame can open a new offer in between.
 */
const answerOpenOffer = (win: Window): Promise<unknown> => {
  const firstCard = win.document.querySelector<HTMLElement>(LEVEL_UP_CARD_SELECTOR)
  if (win.document.querySelector(LEVEL_UP_MODAL_SELECTOR) === null || firstCard === null) {
    return Promise.resolve()
  }
  const applied = nextBridgeEvent(win, "run:levelup-applied")
  firstCard.click()
  return applied
}

// ─── Bridge helpers (window.__bridge__ is exposed by PhaserBridge in dev/test) ──

/**
 * Register a one-shot listener on the bridge and yield the payload of the next event.
 * Use: cy.bridgeOn("run:started").then((payload) => ...)
 */
Cypress.Commands.add("bridgeOn", <K extends BridgeEventKey>(event: K) => {
  return cy.window().then((win) => nextBridgeEvent(win, event))
})

/** Emit a bridge event from the test. */
Cypress.Commands.add(
  "bridgeEmit",
  <K extends BridgeEventKey>(event: K, payload: BridgeEventMap[K]) => {
    cy.window().then((win) => {
      getBridge(win).emit(event, payload)
    })
  }
)

/**
 * Select a hero in the lobby carousel. The carousel renders every hero three times (loop
 * illusion), so `hero-card-<id>` matches 3 buttons; take the copy that overlaps the carousel the most and wait until
 * the copy at the centre reports aria-pressed="true". Side cards are half hidden (feature 042),
 * so the middle of a side card sits on the carousel's clipping edge: click the middle of the part
 * of the card that is inside the carousel instead. The centre card needs no click.
 */
Cypress.Commands.add("selectHero", (heroId: string) => {
  const cardSelector = `[data-testid="hero-card-${heroId}"]`
  // Cypress's :visible rejects a card clipped by the overflow-hidden carousel viewport, so the copy
  // is chosen by geometry: the one whose box overlaps the carousel the most.
  // A tap while the strip is still sliding (e.g. right after another selectHero) is ignored by the
  // carousel, so first wait until the strip has stopped moving for several frames.
  cy.get('[data-component="carousel-strip"]').then(($strip) => {
    const strip = $strip[0]
    const appWindow = strip.ownerDocument.defaultView
    if (!appWindow) throw new Error("carousel strip has no window")
    return new Cypress.Promise<void>((resolve, reject) => {
      const startedAt = appWindow.performance.now()
      let lastLeft = Number.NaN
      let stillFrames = 0
      const onFrame = () => {
        const left = strip.getBoundingClientRect().left
        stillFrames = left === lastLeft ? stillFrames + 1 : 0
        lastLeft = left
        if (stillFrames >= 3) {
          resolve()
        } else if (appWindow.performance.now() - startedAt > 2000) {
          reject(new Error("selectHero: the hero carousel strip kept moving for 2 s"))
        } else {
          appWindow.requestAnimationFrame(onFrame)
        }
      }
      appWindow.requestAnimationFrame(onFrame)
    })
  })
  cy.get(cardSelector).then(($cards) => {
    const carousel = $cards[0].closest('[data-component="hero-select-carousel"]')
    if (!carousel) throw new Error("hero card is outside the hero carousel")
    const carouselBox = carousel.getBoundingClientRect()
    const overlapOf = (box: DOMRect) => {
      const left = Math.max(box.left, carouselBox.left)
      const right = Math.min(box.right, carouselBox.right)
      const top = Math.max(box.top, carouselBox.top)
      const bottom = Math.min(box.bottom, carouselBox.bottom)
      return {
        left,
        right,
        top,
        bottom,
        area: Math.max(0, right - left) * Math.max(0, bottom - top),
      }
    }
    let bestCard: HTMLElement | null = null
    let bestOverlap = { left: 0, right: 0, top: 0, bottom: 0, area: 0 }
    $cards.each((_index, card) => {
      const overlap = overlapOf(card.getBoundingClientRect())
      if (overlap.area > bestOverlap.area) {
        bestCard = card
        bestOverlap = overlap
      }
    })
    if (bestCard === null) throw new Error(`no ${heroId} hero card overlaps the carousel`)
    const card: HTMLElement = bestCard
    if (card.getAttribute("aria-pressed") === "true") return
    const cardBox = card.getBoundingClientRect()
    // scrollBehavior false: Cypress must not scroll the half-hidden card into view, which would
    // leave the overflow-hidden carousel viewport scrolled sideways. force true: the actionability
    // check treats the clipped card as hidden; the coordinates are inside its visible part.
    const clickX = (bestOverlap.left + bestOverlap.right) / 2
    const clickY = (bestOverlap.top + bestOverlap.bottom) / 2
    // force skips Cypress's cover check, so check it here: the point must hit the card itself.
    const hit = card.ownerDocument.elementFromPoint(clickX, clickY)
    if (!hit || !card.contains(hit)) {
      throw new Error(
        `selectHero: the click point of hero card ${heroId} is covered by another element`
      )
    }
    cy.wrap(card).click(clickX - cardBox.left, clickY - cardBox.top, {
      scrollBehavior: false,
      force: true,
    })
  })
  cy.get(`${cardSelector}[aria-pressed="true"]`).should("have.length", 1)
})

/**
 * Click START BATTLE for the given heroId (defaults to warrior) and wait for run:started.
 * Also aliases the first heartbeat snapshot of the run as `@startSnapshot`. Fails when the
 * game emitted no `run:heartbeat` before `run:started`.
 */
Cypress.Commands.add("startRun", ({ heroId = "warrior" } = {}) => {
  cy.selectHero(heroId)

  let started: Promise<BridgeEventMap["run:started"]>
  let firstSnapshot: SnapshotHolder
  cy.window().then((win) => {
    started = nextBridgeEvent(win, "run:started")
    firstSnapshot = captureFirstHeartbeat(win)
  })
  cy.get('[data-testid="start-battle"]').click()
  cy.then(() => cy.wrap(started, { timeout: RUN_START_TIMEOUT_MS }))

  cy.then(() => {
    firstSnapshot.stop()
    // beginRun() must save and emit a heartbeat before run:started (FR-005).
    expect(firstSnapshot.snapshot, "run:heartbeat emitted before run:started").to.not.equal(null)
    return cy.wrap(firstSnapshot.snapshot)
  }).as("startSnapshot")
  cy.get('[data-testid="game-canvas"]').should("be.visible")
})

/**
 * Open the pause menu via the bridge, click Restart and wait for the restarted run.
 * Yields the restarted run's first heartbeat snapshot (saved by beginRun before run:started)
 * and asserts it belongs to a fresh run. The stage time alone cannot tell a stale heartbeat of
 * the old run from a fresh one, because it can still be low in the old run. `beginRun()` resets
 * `runElapsedMs` to 0 and saves before any `update()`, so it is the only save with
 * `elapsedTime === 0`. Any heartbeat saved after the first frame, timer or level-up has
 * `elapsedTime > 0` (for example a timer heartbeat of the old run at about 3000 ms), so
 * `elapsedTime === 0` proves the snapshot is the restarted run's own. Needs the `pause-restart`
 * test id on the PauseOverlay Restart button.
 */
Cypress.Commands.add("restartRun", () => {
  let started: Promise<BridgeEventMap["run:started"]>
  let firstSnapshot: SnapshotHolder
  // A level-up offer (or a lost connection) makes the scene ignore `cmd:pause`, so an open offer is
  // answered first, in the same callback as the emit. `pauseFired` tells a failed wait for the
  // Restart button apart: the scene never paused, or it paused and the overlay did not show.
  const pause = { fired: false }
  cy.window().then({ timeout: LEVEL_UP_TIMEOUT_MS }, (win) =>
    answerOpenOffer(win).then(() => {
      getBridge(win).once("run:paused", () => {
        pause.fired = true
      })
      getBridge(win).emit("cmd:pause", {})
    })
  )
  cy.get('[data-testid="pause-restart"]').should(($button) => {
    expect(
      $button.length,
      `pause-restart shown (run:paused ${pause.fired ? "fired" : "did NOT fire"})`
    ).to.be.greaterThan(0)
  })
  cy.get('[data-testid="pause-restart"]').should("be.visible")
  // Register just before the restart click so only the restarted run's heartbeat is captured.
  cy.window().then((win) => {
    started = nextBridgeEvent(win, "run:started")
    firstSnapshot = captureFirstHeartbeat(win)
  })
  cy.get('[data-testid="pause-restart"]').click()
  cy.then(() => cy.wrap(started, { timeout: RUN_START_TIMEOUT_MS }))
  cy.then(() => {
    firstSnapshot.stop()
    // beginRun() must save and emit a heartbeat before run:started (FR-005).
    expect(firstSnapshot.snapshot, "run:heartbeat emitted before run:started").to.not.equal(null)
    const restartedSnapshot = firstSnapshot.snapshot as MidRunSnapshot
    expect(restartedSnapshot.stageTimeMs, "restarted run starts near stage time 0").to.be.lessThan(
      10_000
    )
    expect(restartedSnapshot.elapsedTime, "restarted run starts at elapsed time 0").to.equal(0)
    return cy.wrap(restartedSnapshot)
  })
})

/**
 * Yield the card keys of the open level-up offer.
 * If the modal is already open (a natural level-up from a real kill), read the keys from the
 * rendered cards and emit nothing: the paused scene would ignore the debug command.
 * Otherwise emit the dev-only `cmd:debug-grant-xp` and yield the keys of the real offer.
 */
Cypress.Commands.add("forceLevelUp", () => {
  // Check, listener registration and emit happen in one callback, so no game frame can run
  // between the modal check and the debug command.
  return cy.window().then({ timeout: LEVEL_UP_TIMEOUT_MS }, (win) => {
    const openCards = win.document.querySelectorAll(LEVEL_UP_CARD_SELECTOR)
    if (win.document.querySelector(LEVEL_UP_MODAL_SELECTOR) !== null) {
      return Promise.resolve(
        Array.from(openCards).map((element) =>
          (element.getAttribute("data-testid") ?? "").slice(LEVEL_UP_CARD_PREFIX.length)
        )
      )
    }
    const offer = nextBridgeEvent(win, "run:levelup-offer").then(({ cards }) =>
      cards.map((card) => card.cardKey)
    )
    getBridge(win).emit("cmd:debug-grant-xp", {})
    return offer
  })
})

/**
 * Wait for the next run:heartbeat event (fires after every save, every 3 s).
 * Yields the snapshot and exposes it as the alias "@heartbeat".
 */
Cypress.Commands.add("waitForHeartbeat", () => {
  let heartbeat: Promise<MidRunSnapshot>
  cy.window().then((win) => {
    heartbeat = nextBridgeEvent(win, "run:heartbeat").then(({ snapshot }) => snapshot)
  })
  cy.then(() => cy.wrap(heartbeat, { timeout: HEARTBEAT_TIMEOUT_MS })).as("heartbeat")
})

/**
 * Reload the page, assert the ResumeRunModal appears, then click confirm.
 * Waits for run:started and aliases the resumed run's first heartbeat snapshot as
 * `@startSnapshot`. Fails when no heartbeat was emitted before run:started.
 */
Cypress.Commands.add("reloadAndResume", () => {
  cy.reload()
  cy.get('[data-testid="resume-run-modal"]').should("be.visible")

  let started: Promise<BridgeEventMap["run:started"]>
  let firstSnapshot: SnapshotHolder
  cy.window().then((win) => {
    started = nextBridgeEvent(win, "run:started")
    firstSnapshot = captureFirstHeartbeat(win)
  })
  cy.get('[data-testid="resume-run-confirm"]').click()
  cy.then(() => cy.wrap(started, { timeout: RUN_START_TIMEOUT_MS }))

  cy.then(() => {
    firstSnapshot.stop()
    // beginRun() must save and emit a heartbeat before run:started (FR-005).
    expect(firstSnapshot.snapshot, "run:heartbeat emitted before run:started").to.not.equal(null)
    return cy.wrap(firstSnapshot.snapshot)
  }).as("startSnapshot")
})

/**
 * Emit the dev-only `cmd:debug-emit-cooldown` and yield the resulting
 * `run:special-cooldown` payload (works while paused).
 */
Cypress.Commands.add("requestCooldown", () => {
  return cy.window().then((win) => {
    const cooldown = nextBridgeEvent(win, "run:special-cooldown")
    getBridge(win).emit("cmd:debug-emit-cooldown", {})
    return cy.wrap(cooldown, { timeout: COOLDOWN_TIMEOUT_MS })
  })
})

/** Yield the payload of the first real `run:enemy-killed` emitted by the game. */
Cypress.Commands.add("waitForEnemyKill", ({ timeout }: { timeout: number }) => {
  let kill: Promise<BridgeEventMap["run:enemy-killed"]>
  cy.window().then((win) => {
    kill = nextBridgeEvent(win, "run:enemy-killed")
  })
  return cy.then(() => cy.wrap(kill, { timeout }))
})

/**
 * Answer an open level-up offer (first card) and wait until the modal is gone; do nothing when
 * no offer is open. Picking a card emits `run:levelup-applied`, never `run:resumed`.
 */
Cypress.Commands.add("answerLevelUpIfOpen", () => {
  const pending: { applied: Promise<unknown> | null } = { applied: null }
  cy.window().then((win) => {
    if (win.document.querySelector(LEVEL_UP_MODAL_SELECTOR) === null) return
    // Registered before the click below.
    pending.applied = nextBridgeEvent(win, "run:levelup-applied")
  })
  cy.then(() => {
    if (pending.applied === null) return
    cy.get(LEVEL_UP_CARD_SELECTOR).first().click()
    cy.then(() => cy.wrap(pending.applied, { timeout: LEVEL_UP_TIMEOUT_MS }))
    cy.get(LEVEL_UP_MODAL_SELECTOR).should("not.exist")
  })
})

/** The kinds `spawnLoot` can drop (the dev hook's kinds; feature 011 adds the stones, 012 the scroll). */
type SpawnLootKind = "gear" | "chest" | "stone" | "purity" | "scroll"

/** True when a collection event holds a scroll of any rank (feature 012). */
const holdsScroll = (materials: Partial<Record<string, number>> | undefined): boolean =>
  Object.entries(materials ?? {}).some(
    ([material, count]) => material.startsWith("scroll_") && (count ?? 0) > 0
  )

/** The material a `stone` or `purity` drop holds, as saved in the snapshot. */
const STONE_MATERIALS = { stone: "enhancementStone", purity: "purityStone" } as const

/** True when a snapshot holds a chest within the position tolerance of (x, y). */
const holdsChestAt = (snapshot: MidRunSnapshot, x: number, y: number): boolean =>
  snapshot.loot.some(
    (entry) =>
      entry.type === "chest" &&
      Math.abs(entry.x - x) <= CHEST_POSITION_TOLERANCE_PX &&
      Math.abs(entry.y - y) <= CHEST_POSITION_TOLERANCE_PX
  )

/**
 * Resolves with the first of the next `heartbeatsLeft` heartbeats whose loot no longer holds a
 * chest at (x, y), or with the last one. Listeners are registered one at a time, before each wait.
 */
const heartbeatWithoutChestAt = (
  win: Window,
  x: number,
  y: number,
  heartbeatsLeft: number
): Promise<MidRunSnapshot> =>
  nextBridgeEvent(win, "run:heartbeat").then(({ snapshot }) =>
    !holdsChestAt(snapshot, x, y) || heartbeatsLeft <= 1
      ? snapshot
      : heartbeatWithoutChestAt(win, x, y, heartbeatsLeft - 1)
  )

/**
 * Emit the dev-only `cmd:debug-spawn-loot` (offset from the hero), then wait for the next
 * `run:heartbeat` and assert the spawned entry is in it: gear by `item.id`, a chest, a stone or a
 * Purity Stone by position (+-1 px of the hero position plus the offset; a stone also by its
 * material). Skipped when a `run:loot-collected` took it first (gear: the given item; stone and
 * purity: a stone of that kind). A chest inside the pickup radius opens at once and, since
 * feature 037 (FR-001), its opening reports nothing (each piece is claimed when it is picked up):
 * instead of a gold > 0 event, the command waits for a heartbeat whose loot no longer holds the
 * chest, and checks that the chest did open (its pieces are on the ground or a chest piece was
 * already collected). An open level-up offer is answered first, and the check and the emit run in
 * one callback.
 */
Cypress.Commands.add("spawnLoot", (kind: SpawnLootKind, dx: number, dy: number, item?: Item) => {
  const timeout =
    kind === "chest"
      ? HEARTBEAT_TIMEOUT_MS * CHEST_OPEN_HEARTBEATS + LEVEL_UP_TIMEOUT_MS
      : HEARTBEAT_TIMEOUT_MS + LEVEL_UP_TIMEOUT_MS
  return cy.window().then({ timeout }, (win) =>
    answerOpenOffer(win).then(() => {
      const bridge = getBridge(win)
      let collected = false
      const stopCollected = bridge.on("run:loot-collected", (event) => {
        if (kind === "gear") {
          if (
            item !== undefined &&
            event.items.some((collectedItem) => collectedItem.id === item.id)
          ) {
            collected = true
          }
        } else if (kind === "stone") {
          if ((event.materials?.enhancement_stone ?? 0) > 0) collected = true
        } else if (kind === "purity") {
          if ((event.materials?.purity_stone ?? 0) > 0) collected = true
        } else if (kind === "scroll") {
          if (holdsScroll(event.materials)) collected = true
        } else if (event.claims.some((claim) => claim.kind === "chest")) {
          // Feature 037: a piece of an opened chest was picked up.
          collected = true
        }
      })
      const opensAtOnce = kind === "chest" && Math.hypot(dx, dy) < CHEST_OPEN_RADIUS_PX
      const nextHeartbeat = nextBridgeEvent(win, "run:heartbeat")
      bridge.emit(
        "cmd:debug-spawn-loot",
        item === undefined ? { kind, dx, dy } : { kind, dx, dy, item }
      )
      if (opensAtOnce) {
        return nextHeartbeat.then(({ snapshot: first }) => {
          const expectedX = first.heroPosition.x + dx
          const expectedY = first.heroPosition.y + dy
          const settled = holdsChestAt(first, expectedX, expectedY)
            ? heartbeatWithoutChestAt(win, expectedX, expectedY, CHEST_OPEN_HEARTBEATS - 1)
            : Promise.resolve(first)
          return settled.then((snapshot) => {
            stopCollected()
            expect(
              holdsChestAt(snapshot, expectedX, expectedY),
              "the chest at the hero is still closed after its heartbeats"
            ).to.equal(false)
            const piecesOnGround = snapshot.loot.some((entry) => entry.type === "chestPiece")
            expect(
              collected || piecesOnGround,
              "the chest opened: its pieces lie on the ground or one was collected"
            ).to.equal(true)
          })
        })
      }
      return nextHeartbeat.then(({ snapshot }) => {
        stopCollected()
        if (collected) return
        if (kind === "gear") {
          if (item === undefined) return
          const found = snapshot.loot.some(
            (entry) => entry.type === "gear" && entry.item.id === item.id
          )
          expect(found, `spawned gear ${item.id} in the next heartbeat`).to.equal(true)
          return
        }
        const expectedX = snapshot.heroPosition.x + dx
        const expectedY = snapshot.heroPosition.y + dy
        if (kind === "scroll") {
          const foundScroll = snapshot.loot.some(
            (entry) =>
              entry.type === "scroll" &&
              Math.abs(entry.x - expectedX) <= CHEST_POSITION_TOLERANCE_PX &&
              Math.abs(entry.y - expectedY) <= CHEST_POSITION_TOLERANCE_PX
          )
          expect(foundScroll, "spawned scroll in the next heartbeat").to.equal(true)
          return
        }
        if (kind === "stone" || kind === "purity") {
          const foundStone = snapshot.loot.some(
            (entry) =>
              entry.type === "stone" &&
              entry.material === STONE_MATERIALS[kind] &&
              Math.abs(entry.x - expectedX) <= CHEST_POSITION_TOLERANCE_PX &&
              Math.abs(entry.y - expectedY) <= CHEST_POSITION_TOLERANCE_PX
          )
          expect(foundStone, `spawned ${kind} in the next heartbeat`).to.equal(true)
          return
        }
        expect(
          holdsChestAt(snapshot, expectedX, expectedY),
          "spawned chest in the next heartbeat"
        ).to.equal(true)
      })
    })
  )
})

// Surrender from the pause menu asks once (feature 032): click it, then accept the confirmation.
Cypress.Commands.add("surrenderFromPause", () => {
  cy.get('[data-testid="pause-surrender"]').click()
  cy.get('[data-testid="pause-surrender-confirm"] [data-testid="confirm-accept"]').click()
})

/**
 * Emit the dev-only `cmd:debug-trigger-victory`: every enemy and boss is released, then the
 * victory path runs. An open level-up offer is answered first; the check and the emit run in
 * one callback.
 */
Cypress.Commands.add("triggerVictory", () => {
  return cy.window().then({ timeout: LEVEL_UP_TIMEOUT_MS }, (win) =>
    answerOpenOffer(win).then(() => {
      getBridge(win).emit("cmd:debug-trigger-victory", {})
    })
  )
})

// ─── TypeScript declarations ──────────────────────────────────────────────────
declare global {
  namespace Cypress {
    interface Chainable {
      bridgeOn<K extends BridgeEventKey>(event: K): Chainable<BridgeEventMap[K]>
      bridgeEmit<K extends BridgeEventKey>(event: K, payload: BridgeEventMap[K]): void
      selectHero(heroId: string): void
      startRun(opts?: { heroId?: string }): void
      restartRun(): Chainable<MidRunSnapshot>
      forceLevelUp(): Chainable<string[]>
      waitForHeartbeat(): Chainable<MidRunSnapshot>
      reloadAndResume(): void
      answerLevelUpIfOpen(): void
      spawnLoot(kind: SpawnLootKind, dx: number, dy: number, item?: Item): void
      triggerVictory(): void
      surrenderFromPause(): void
      requestCooldown(): Chainable<BridgeEventMap["run:special-cooldown"]>
      waitForEnemyKill(opts: { timeout: number }): Chainable<BridgeEventMap["run:enemy-killed"]>
    }
  }
}

export {}
