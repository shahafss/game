/**
 * Connection loss (feature 007, FR-016, Story 3).
 * The server is "stopped" by an intercept that destroys the matching requests, so the app sees
 * network errors while the real server keeps running. Turning the switch off brings it back.
 */

import type { RunClaim, RunClaimResponse } from "../../src/types/api"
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

  it("pauses the run when a claim cannot be sent and grants the queued claim once after recovery", () => {
    const down = { value: false }
    const claimResponses: Array<{ request: RunClaim; response: RunClaimResponse }> = []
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
      down.value = true
      // A chest at the hero is opened at once; its claim hits the dead connection.
      bridge.emit("cmd:debug-spawn-loot", { kind: "chest", dx: 0, dy: 0 })
    })

    cy.get('[data-testid="reconnecting-overlay"]', { timeout: CLAIM_WAIT_MS }).should("be.visible")
    cy.then(() => {
      expect(bridgeEvents.lost, "cmd:connection-lost events").to.equal(1)
      expect(claimResponses, "claims answered while the connection was down").to.have.length(0)
    })

    cy.then(() => {
      down.value = false
    })
    cy.get('[data-testid="reconnecting-overlay"]', { timeout: RECOVERY_TIMEOUT_MS }).should(
      "not.exist"
    )
    cy.then(() => {
      expect(bridgeEvents.restored, "cmd:connection-restored events").to.equal(1)
      const chestClaims = claimResponses.filter((claim) => claim.request.kind === "chest")
      expect(chestClaims, "answered chest claims").to.have.length(1)
      expect(chestClaims[0].response.repeat, "first answer to the claim").to.equal(false)
      const grantedGold = chestClaims[0].response.gold
      expect(grantedGold, "gold the chest granted").to.be.greaterThan(0)
      waitForPlayerState(
        (state) => state.gold === baseline.gold + grantedGold,
        "the chest's gold granted exactly once"
      )
    })
  })
})
