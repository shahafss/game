/**
 * Admin panel (feature 024, research R13).
 * Test 1 talks to the real local server, which has no admins configured. Tests 2 and 3 stub the
 * admin routes with `cy.intercept`: the server's admin list is read at startup, so the spec cannot
 * make its own account an admin. The account (a fresh guest) and its sign-in are real.
 */

import type {
  AdminChangeDto,
  AdminChangeRequest,
  AdminHistoryResponse,
  AdminPlayerView,
} from "../../src/types/admin"
import type { ApiErrorBody } from "../../src/types/api"

const API_BASE_URL = String(Cypress.env("apiBaseUrl") ?? "http://localhost:3000")
const GRANTED_GOLD = 500
const STARTING_GOLD = 120
const REASON = "Compensation for the lost run"
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const openAccountView = (): void => {
  cy.get('[data-testid="home-root"]').should("be.visible")
  cy.get('[data-testid="account-button"]').click()
  cy.get('[data-testid="account-view"]').should("be.visible")
}

const buildPlayerView = (accountId: string, gold: number): AdminPlayerView => ({
  account: { id: accountId, kind: "email", email: "target-player@example.com" },
  gold,
  diamonds: 7,
  materials: {
    scroll_low: 0,
    scroll_medium: 0,
    scroll_high: 0,
    scroll_highest: 0,
    enhancement_stone: 3,
    purity_stone: 0,
  },
  items: [],
  version: 1,
})

const stubStatus = (isAdmin: boolean): void => {
  cy.intercept("GET", `${API_BASE_URL}/admin/status`, { statusCode: 200, body: { isAdmin } }).as(
    "adminStatus"
  )
}

const stubFind = (player: AdminPlayerView): void => {
  cy.intercept("POST", `${API_BASE_URL}/admin/players/find`, {
    statusCode: 200,
    body: player,
  }).as("adminFind")
}

/** Opens the panel as the stubbed admin and finds the stubbed target. */
const openPanelAndFind = (targetAccountId: string): void => {
  cy.visit("/")
  openAccountView()
  cy.wait("@adminStatus")
  cy.get('[data-testid="admin-entry"]').should("be.visible").click()
  cy.get('[data-testid="admin-view"]').should("be.visible")
  cy.get('[data-testid="account-view"]').should("not.exist")
  cy.get('[data-testid="admin-query"]').type(targetAccountId)
  cy.get('[data-testid="admin-find"]').click()
  cy.wait("@adminFind")
  cy.get('[data-testid="admin-player"]').should("be.visible")
}

const draftGoldChange = (expectedPart: string): void => {
  cy.get('[data-testid="admin-currency-gold-amount"]').type(String(GRANTED_GOLD))
  cy.get('[data-testid="admin-note"]').type(REASON)
  cy.get('[data-testid="admin-review"]').should("not.be.disabled").click()
  cy.get('[data-testid="admin-confirm"]').should("be.visible")
  cy.get('[data-testid="admin-confirm"]').should("contain.text", expectedPart)
  cy.get('[data-testid="admin-confirm-note"]').should("have.text", REASON)
}

describe("Admin panel (feature 024)", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("shows no admin entry on the Account screen for an account that is not an admin", () => {
    cy.intercept("GET", `${API_BASE_URL}/admin/status`).as("adminStatus")
    cy.newGuestSession()
    cy.visit("/")
    openAccountView()

    cy.wait("@adminStatus").its("response.body").should("deep.equal", { isAdmin: false })
    cy.get('[data-testid="account-status"]').should("be.visible")
    cy.get('[data-testid="admin-entry"]').should("not.exist")
  })

  it("finds a player, applies a gold grant and shows the new balance and the history entry", () => {
    const targetAccountId = crypto.randomUUID()
    const history: AdminHistoryResponse = { changes: [], nextBefore: null }

    cy.newGuestSession().then((session) => {
      stubStatus(true)
      stubFind(buildPlayerView(targetAccountId, STARTING_GOLD))
      cy.intercept("GET", `${API_BASE_URL}/admin/players/*/history*`, (request) => {
        request.reply({ statusCode: 200, body: history })
      }).as("adminHistory")
      cy.intercept("POST", `${API_BASE_URL}/admin/players/*/changes`, (request) => {
        const sent = request.body as AdminChangeRequest
        const recorded: AdminChangeDto = {
          requestId: sent.requestId,
          at: new Date().toISOString(),
          adminAccountId: session.accountId,
          note: sent.note,
          currencies: { gold: GRANTED_GOLD },
          itemsGranted: [],
          itemsRemoved: [],
        }
        history.changes = [recorded]
        request.reply({
          statusCode: 200,
          body: buildPlayerView(targetAccountId, STARTING_GOLD + GRANTED_GOLD),
        })
      }).as("adminChange")
    })

    openPanelAndFind(targetAccountId)
    cy.get('[data-testid="admin-player-gold"]').should("have.text", `Gold: ${STARTING_GOLD}`)
    cy.get('[data-testid="admin-history-entry"]').should("not.exist")

    draftGoldChange(`+${GRANTED_GOLD} Gold`)
    cy.get('[data-testid="admin-apply"]').click()

    cy.wait("@adminChange").then(({ request }) => {
      const body = request.body as AdminChangeRequest
      expect(request.url).to.contain(`/admin/players/${targetAccountId}/changes`)
      expect(body.currencies).to.deep.equal([
        { currency: "gold", direction: "grant", amount: GRANTED_GOLD },
      ])
      expect(body.note).to.equal(REASON)
      expect(body.requestId).to.match(UUID_PATTERN)
      expect(body.grantItems).to.equal(undefined)
      expect(body.removeItemIds).to.equal(undefined)
    })

    cy.get('[data-testid="admin-notice"]').should("have.text", "Change applied.")
    cy.get('[data-testid="admin-player-gold"]').should(
      "have.text",
      `Gold: ${STARTING_GOLD + GRANTED_GOLD}`
    )
    cy.get('[data-testid="admin-confirm"]').should("not.exist")
    cy.get('[data-testid="admin-history-entry"]').should("have.length", 1)
    cy.get('[data-testid="admin-history-admin"]').should("have.text", "You")
    cy.get('[data-testid="admin-history-part"]').should("have.text", `+${GRANTED_GOLD} Gold`)
    cy.get('[data-testid="admin-history-note"]').should("have.text", REASON)
  })

  it("shows the refusal text with the owned amount when the server answers BALANCE_TOO_LOW", () => {
    const targetAccountId = crypto.randomUUID()
    const refusal: ApiErrorBody = {
      code: "BALANCE_TOO_LOW",
      message: "The balance is too low.",
      details: { currency: "gold", owned: STARTING_GOLD, requested: GRANTED_GOLD },
    }

    stubStatus(true)
    stubFind(buildPlayerView(targetAccountId, STARTING_GOLD))
    cy.intercept("GET", `${API_BASE_URL}/admin/players/*/history*`, {
      statusCode: 200,
      body: { changes: [], nextBefore: null } satisfies AdminHistoryResponse,
    }).as("adminHistory")
    cy.intercept("POST", `${API_BASE_URL}/admin/players/*/changes`, {
      statusCode: 409,
      body: refusal,
    }).as("adminChange")
    cy.newGuestSession()

    openPanelAndFind(targetAccountId)
    cy.get('[data-testid="admin-currency-gold-direction"]').click()
    cy.get('[data-testid="admin-currency-gold-direction"]').should("have.text", "Remove")
    draftGoldChange(`\u2212${GRANTED_GOLD} Gold`)
    cy.get('[data-testid="admin-apply"]').click()

    cy.wait("@adminChange")
    cy.get('[data-testid="admin-error"]').should(
      "have.text",
      `Can't remove ${GRANTED_GOLD} Gold: the player has ${STARTING_GOLD}. Nothing was changed.`
    )
    cy.get('[data-testid="admin-notice"]').should("not.exist")
    cy.get('[data-testid="admin-player-gold"]').should("have.text", `Gold: ${STARTING_GOLD}`)
  })
})
