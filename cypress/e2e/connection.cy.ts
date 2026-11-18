/**
 * Connection loss (feature 007, FR-016, Story 3).
 * The server is "stopped" by an intercept that destroys the matching requests, so the app sees
 * network errors while the real server keeps running. Turning the switch off brings it back.
 */

import type { RunClaim, RunClaimResponse } from "../../src/types/api"
import type { BridgeEventMap } from "../../src/types/events"
import { getBridge } from "../support/bridge"
import { API_BASE_URL, waitForPlayerState } from "../support/server"

const RECOVERY_TIMEOUT_MS = 30000
const CLAIM_WAIT_MS = 15000

/** While `down.value` is true, every request matching `pattern` fails with a network error. */
const stopServerWhile = (down: { value: boolean }, pattern: string): void => {
  cy.intercept(`${API_BASE_URL}${pattern}`, (request) => {
    if (down.value) {
      request.destroy()
      return
    }
    request.continue()
  })
}

describe("Connection — required to play", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("shows the connection-required screen while the server cannot be reached, then the lobby", () => {
    const down = { value: true }
    stopServerWhile(down, "/**")
    cy.visit("/")

    cy.get('[data-testid="connection-required"]').should("be.visible")
    cy.get('[data-testid="connection-required"]').should(
      "contain.text",
      "Can't reach the game server"
    )
    cy.get('[data-testid="home-root"]').should("not.exist")
    cy.get('[data-testid="start-battle"]').should("not.exist")

    // The server is back: the lobby loads on Retry (or by itself, from the background probe).
    cy.then(() => {
      down.value = false
    })
    cy.get('[data-testid="connection-retry"]').click()
    cy.get('[data-testid="home-root"]', { timeout: RECOVERY_TIMEOUT_MS }).should("be.visible")
    cy.get('[data-testid="connection-required"]').should("not.exist")
  })
})

describe("Connection — lost during a run", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  // Feature 037 (FR-001, FR-003; reason: chest loot is owned on pickup): opening a chest sends no
  // claim; each piece the hero pulls in after its 1 s rest sends one claim with its piece. Before,
  // the opening sent one claim for the whole chest.
  it("pauses the run when a chest piece claim cannot be sent and grants each picked piece once after recovery", () => {
    const down = { value: false }
    const claimResponses: Array<{ request: RunClaim; response: RunClaimResponse }> = []
    const lootEvents: Array<BridgeEventMap["run:loot-collected"]> = []
    const bridgeEvents = { lost: 0, restored: 0 }
    stopServerWhile(down, "/health")
    cy.intercept("POST", `${API_BASE_URL}/runs/*/claims`, (request) => {
      if (down.value) {
        request.destroy()
        return
      }
      const claim = request.body as RunClaim
      request.continue((response) => {
        const body = response.body as Partial<RunClaimResponse> | undefined
        if (body !== undefined && Array.isArray(body.items)) {
          claimResponses.push({ request: claim, response: body as RunClaimResponse })
        }
      })
    })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun()

    const baseline = { gold: 0 }
    cy.playerState().then((state) => {
      baseline.gold = state.gold
    })

    cy.window().then((win) => {
      const bridge = getBridge(win)
      bridge.on("cmd:connection-lost", () => {
        bridgeEvents.lost += 1
      })
      bridge.on("cmd:connection-restored", () => {
        bridgeEvents.restored += 1
      })
      bridge.on("run:loot-collected", (payload) => lootEvents.push(payload))
      down.value = true
      // A chest at the hero opens at once and grants nothing; after the rest the hero pulls its
      // pieces in, and the first piece's claim hits the dead connection.
      bridge.emit("cmd:debug-spawn-loot", { kind: "chest", dx: 0, dy: 0 })
    })

    const chestPieceClaims = (): RunClaim[] =>
      lootEvents.flatMap((event) => event.claims).filter((claim) => claim.kind === "chest")
    const pieceKey = (claim: RunClaim): string => `${claim.index}:${claim.piece}`
    const answeredChestClaims = () =>
      claimResponses.filter((claim) => claim.request.kind === "chest")

    cy.get('[data-testid="reconnecting-overlay"]', { timeout: CLAIM_WAIT_MS }).should("be.visible")
    cy.then(() => {
      expect(bridgeEvents.lost, "cmd:connection-lost events").to.equal(1)
      expect(claimResponses, "claims answered while the connection was down").to.have.length(0)
      // Only picked pieces were reported, one claim each, every one naming its piece.
      expect(chestPieceClaims().length, "chest pieces picked up").to.be.at.least(1)
      lootEvents
        .filter((event) => event.claims.some((claim) => claim.kind === "chest"))
        .forEach((event) => {
          expect(event.claims, "claims of one piece report").to.have.length(1)
        })
      chestPieceClaims().forEach((claim) => {
        expect(Number.isInteger(claim.piece), `piece of ${JSON.stringify(claim)}`).to.equal(true)
      })
    })

    cy.then(() => {
      down.value = false
    })
    cy.get('[data-testid="reconnecting-overlay"]', { timeout: RECOVERY_TIMEOUT_MS }).should(
      "not.exist"
    )
    cy.then(() => {
      expect(bridgeEvents.restored, "cmd:connection-restored events").to.equal(1)
    })
    // Every picked piece is answered exactly once, as a first grant.
    cy.wrap(claimResponses, { timeout: CLAIM_WAIT_MS }).should(() => {
      expect(
        answeredChestClaims()
          .map((claim) => pieceKey(claim.request))
          .sort()
      ).to.deep.equal(chestPieceClaims().map(pieceKey).sort())
    })
    cy.then(() => {
      answeredChestClaims().forEach((claim) => {
        expect(claim.response.repeat, `first answer to piece ${pieceKey(claim.request)}`).to.equal(
          false
        )
      })
    })
    waitForPlayerState(
      (state) =>
        state.gold ===
        baseline.gold + answeredChestClaims().reduce((sum, claim) => sum + claim.response.gold, 0),
      "the picked pieces' gold granted exactly once"
    )
  })
})
