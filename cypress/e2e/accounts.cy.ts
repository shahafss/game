/**
 * Accounts (features 006 and 007).
 * The client talks to the real local server (DEV_TOOLS=1, RATE_LIMIT_PROFILE=test). Only the two
 * paths that send an email (resend verification, password reset) are stubbed with `cy.intercept`,
 * so no real email goes out. Every account is created by the spec itself.
 */

import { AUTH_STORAGE_KEY, TOKENS_STORAGE_KEY } from "../support/storage"
import type { AuthRecordV1, TokenSetV1 } from "../../src/types/auth"

const API_BASE_URL = String(Cypress.env("apiBaseUrl") ?? "http://localhost:3000")
const GUEST_NOTICE =
  "Your progress is saved to your account. Until you add an email, it can only be used on this device."
const PASSWORD = "e2e-password-1234"
const WRONG_PASSWORD = "not-the-password-99"
const HANGING_REPLY_DELAY_MS = 60_000
const EXPIRED_ACCESS_TOKEN_AT = "2020-01-01T00:00:00.000Z"
const GRANTED_GOLD = 500

const newEmail = (): string => `e2e-${crypto.randomUUID()}@example.com`

const readTokens = (win: Window): TokenSetV1 | null => {
  const stored = win.localStorage.getItem(TOKENS_STORAGE_KEY)
  return stored === null ? null : (JSON.parse(stored) as TokenSetV1)
}

const readAuthRecord = (win: Window): AuthRecordV1 | null => {
  const stored = win.localStorage.getItem(AUTH_STORAGE_KEY)
  return stored === null ? null : (JSON.parse(stored) as AuthRecordV1)
}

const openAccountView = (): void => {
  cy.get('[data-testid="home-root"]').should("be.visible")
  cy.get('[data-testid="account-button"]').click()
  cy.get('[data-testid="account-view"]').should("be.visible")
}

const fillCredentials = (email: string, password: string): void => {
  cy.get('[data-testid="auth-email"]').type(email)
  cy.get('[data-testid="auth-email"]').should("have.value", email)
  cy.get('[data-testid="auth-password"]').type(password)
  cy.get('[data-testid="auth-password"]').should("have.value", password)
}

describe("Accounts — first launch (US1, FR-019)", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("creates one guest by itself on first launch and reuses it after a reload", () => {
    cy.intercept("POST", `${API_BASE_URL}/auth/guest`).as("guest")
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.get('[data-testid="welcome-screen"]').should("not.exist")
    cy.get("@guest.all").should("have.length", 1)

    let firstAccountId = ""
    cy.window().then((win) => {
      const tokens = readTokens(win)
      expect(tokens, "stored tokens").to.not.equal(null)
      firstAccountId = (tokens as TokenSetV1).accountId ?? ""
    })

    cy.reload()
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.window().then((win) => {
      expect((readTokens(win) as TokenSetV1).accountId, "same account after reload").to.equal(
        firstAccountId
      )
    })
    cy.get("@guest.all").should("have.length", 1)
  })

  it("opens a full-screen account view for the guest and closes it", () => {
    cy.visit("/")
    openAccountView()
    cy.get('[data-testid="account-view"]').then(($view) => {
      const box = $view[0].getBoundingClientRect()
      expect(box.left).to.equal(0)
      expect(box.top).to.equal(0)
      expect(box.width).to.equal(Cypress.config("viewportWidth"))
      expect(box.height).to.equal(Cypress.config("viewportHeight"))
    })
    cy.get('[data-testid="account-status"]').should("have.text", "Guest")
    cy.get('[data-testid="account-notice"]').should("have.text", GUEST_NOTICE)
    cy.get('[data-testid="account-signout"]').should("not.exist")

    cy.get('[data-testid="account-close"]').click()
    cy.get('[data-testid="account-view"]').should("not.exist")
    cy.get('[data-testid="home-root"]').should("be.visible")
  })

  it("starts a run while the account request hangs (FR-027)", () => {
    cy.newGuestSession().then((guest) => {
      cy.intercept("GET", `${API_BASE_URL}/auth/me`, (request) => {
        request.reply({
          delay: HANGING_REPLY_DELAY_MS,
          statusCode: 200,
          body: { account: guest.account },
        })
      }).as("me")
    })
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    // The request is sent but its reply is still delayed: the app must not wait for it.
    cy.get("@me.all").should("have.length", 1)

    // startRun waits for run:started, so the run began while the reply is still delayed.
    cy.startRun()
  })
})

describe("Accounts — session (US2)", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("refreshes an expired access token before loading the account", () => {
    const callOrder: string[] = []
    cy.registerEmailAccount().then((account) => {
      cy.useSession({
        ...account,
        tokens: { ...account.tokens, accessTokenExpiresAt: EXPIRED_ACCESS_TOKEN_AT },
      })
    })
    cy.intercept("POST", `${API_BASE_URL}/auth/refresh`, (request) => {
      callOrder.push("refresh")
      request.continue()
    }).as("refresh")
    cy.intercept("GET", `${API_BASE_URL}/auth/me`, (request) => {
      callOrder.push("me")
      request.continue()
    }).as("me")
    cy.visit("/")

    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.get("@refresh.all").should("have.length", 1)
    cy.get("@me.all")
      .should("have.length", 1)
      .then(() => {
        expect(callOrder).to.deep.equal(["refresh", "me"])
      })
    cy.get("@refresh").its("response.statusCode").should("equal", 200)
  })

  it("shows the session-ended choice when the refresh is rejected", () => {
    cy.registerEmailAccount().then((account) => {
      cy.useSession({
        ...account,
        tokens: { ...account.tokens, accessTokenExpiresAt: EXPIRED_ACCESS_TOKEN_AT },
      })
    })
    // The email path of a rejected session is a stub: the real server would accept the token.
    cy.intercept("POST", `${API_BASE_URL}/auth/refresh`, {
      statusCode: 401,
      body: { code: "SESSION_EXPIRED", message: "The session has expired." },
    }).as("refresh")
    cy.visit("/")

    cy.get("@refresh.all").should("have.length", 1)
    cy.get('[data-testid="session-ended"]').should("be.visible")
    cy.get('[data-testid="session-ended-signin"]').should("be.visible")
    cy.window().then((win) => {
      expect(win.localStorage.getItem(TOKENS_STORAGE_KEY)).to.equal(null)
      expect((readAuthRecord(win) as AuthRecordV1).account).to.equal(null)
    })
  })
})

describe("Accounts — sign in (US4)", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("shows a generic error for wrong credentials, then signs in", () => {
    cy.registerEmailAccount().then((account) => {
      cy.visit("/")
      openAccountView()
      cy.get('[data-testid="account-signin"]').click()

      fillCredentials(account.email, WRONG_PASSWORD)
      cy.get('[data-testid="auth-submit"]').click()
      cy.get('[data-testid="auth-error"]').should("have.text", "Email or password is incorrect.")

      cy.get('[data-testid="auth-password"]').clear()
      cy.get('[data-testid="auth-password"]').type(account.password)
      cy.get('[data-testid="auth-submit"]').click()
      cy.get('[data-testid="account-status"]').should("have.text", account.email)
      cy.window().then((win) => {
        expect((readTokens(win) as TokenSetV1).accountId).to.equal(account.accountId)
      })
    })
  })

  it("lets the password field keep spaces, arrow-key edits and every letter after a run ended (T068)", () => {
    cy.newGuestSession()
    cy.visit("/")
    // A run captures the arrow keys and space; ending it must release them.
    cy.startRun()
    cy.get('[data-testid="hud-pause"]').click()
    cy.get('[data-testid="pause-surrender"]').click()
    cy.get('[data-testid="run-result-return"]', { timeout: 15_000 }).click()
    cy.get('[data-testid="home-root"]').should("be.visible")

    cy.get('[data-testid="account-button"]').click()
    cy.get('[data-testid="account-signin"]').click()
    // This guest has played a run, so a progress warning may come first.
    cy.get("body").then(($body) => {
      if ($body.find('[data-testid="confirm-accept"]').length > 0) {
        cy.get('[data-testid="confirm-accept"]').click()
      }
    })
    cy.get('[data-testid="auth-password"]').type("a b{leftarrow}{leftarrow}X{rightarrow}wasd")
    cy.get('[data-testid="auth-password"]').should("have.value", "aX wasdb")
  })

  it("skips the guest warning when the guest has no progress (FR-019a)", () => {
    cy.newGuestSession()
    cy.playerState().then((state) => {
      expect(state.hasProgress, "fresh guest has no progress").to.equal(false)
    })
    cy.visit("/")
    openAccountView()

    cy.get('[data-testid="account-signin"]').click()
    cy.get('[data-testid="confirm-dialog"]').should("not.exist")
    cy.get('[data-testid="auth-email"]').should("be.visible")
  })

  it("warns a guest with progress before the sign-in form opens (FR-019a)", () => {
    cy.newGuestSession()
    cy.devGrant({ gold: GRANTED_GOLD })
    cy.playerState().then((state) => {
      expect(state.hasProgress, "granted guest has progress").to.equal(true)
    })
    cy.visit("/")
    openAccountView()

    cy.get('[data-testid="account-signin"]').click()
    cy.get('[data-testid="confirm-dialog"]').should("be.visible")
    cy.get('[data-testid="auth-email"]').should("not.exist")
    cy.get('[data-testid="confirm-accept"]').click()
    cy.get('[data-testid="auth-email"]').should("be.visible")
  })
})

describe("Accounts — upgrade, sign out, delete (US3/US8/US9)", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("upgrades a guest to an email account that is not verified yet (US3)", () => {
    const email = newEmail()
    cy.newGuestSession().then((guest) => {
      cy.visit("/")
      openAccountView()

      cy.get('[data-testid="account-upgrade"]').click()
      fillCredentials(email, PASSWORD)
      cy.get('[data-testid="auth-submit"]').click()

      cy.get('[data-testid="account-status"]').should("have.text", email)
      cy.get('[data-testid="account-notice"]').should("have.text", "Not verified")
      // An upgrade keeps the account and its progress.
      cy.window().then((win) => {
        expect((readTokens(win) as TokenSetV1).accountId).to.equal(guest.accountId)
        expect((readAuthRecord(win) as AuthRecordV1).account?.kind).to.equal("email")
      })
    })
  })

  it("sends the verification email and the password reset only through stubs", () => {
    cy.intercept("POST", `${API_BASE_URL}/auth/verification/resend`, { statusCode: 204 }).as(
      "resend"
    )
    cy.intercept("POST", `${API_BASE_URL}/auth/password-reset/request`, { statusCode: 204 }).as(
      "reset"
    )
    cy.registerEmailAccount().then((account) => {
      cy.useSession(account)
      cy.visit("/")
      openAccountView()

      cy.get('[data-testid="account-resend"]').click()
      cy.get("@resend.all").should("have.length", 1)
      cy.get('[data-testid="account-signout"]').click()

      cy.get('[data-testid="account-signin"]').click()
      cy.get('[data-testid="auth-forgot"]').click()
      cy.get('[data-testid="forgot-form"]').should("be.visible")
      cy.get('[data-testid="auth-email"]').type(account.email)
      cy.get('[data-testid="auth-submit"]').click()
      cy.get("@reset.all").should("have.length", 1)
      cy.get('[data-testid="forgot-sent"]').should("be.visible")
    })
  })

  it("signs an email account out and gives the device a new guest (US8)", () => {
    cy.intercept("POST", `${API_BASE_URL}/auth/guest`).as("guest")
    cy.intercept("POST", `${API_BASE_URL}/auth/logout`).as("logout")
    cy.registerEmailAccount().then((account) => {
      cy.useSession(account)
      cy.visit("/")
      openAccountView()

      cy.get('[data-testid="account-signout"]').click()

      cy.get('[data-testid="account-status"]').should("have.text", "Guest")
      cy.get("@logout.all").should("have.length", 1)
      cy.get("@guest.all").should("have.length", 1)
      cy.window().then((win) => {
        expect((readTokens(win) as TokenSetV1).accountId, "a different account").to.not.equal(
          account.accountId
        )
      })
    })
  })

  it("deletes an email account after the password is entered (US9)", () => {
    cy.intercept("POST", `${API_BASE_URL}/auth/account/delete`).as("delete")
    cy.registerEmailAccount().then((account) => {
      cy.useSession(account)
      cy.visit("/")
      openAccountView()

      cy.get('[data-testid="account-delete"]').click()
      cy.get('[data-testid="delete-password"]').type(account.password)
      cy.get('[data-testid="confirm-accept"]').click()

      cy.get("@delete.all").should("have.length", 1)
      cy.get("@delete").its("response.statusCode").should("equal", 204)
      // The device gets a new guest.
      cy.get('[data-testid="account-status"]').should("have.text", "Guest")
      // The account is gone: its credentials are refused now.
      cy.request({
        method: "POST",
        url: `${API_BASE_URL}/auth/login`,
        body: { email: account.email, password: account.password },
        failOnStatusCode: false,
      })
        .its("status")
        .should("equal", 401)
    })
  })

  it("offers a guest no sign-out button (FR-020)", () => {
    cy.newGuestSession()
    cy.visit("/")
    openAccountView()

    cy.get('[data-testid="account-status"]').should("have.text", "Guest")
    cy.get('[data-testid="account-signout"]').should("not.exist")
  })
})
