/**
 * Accounts — no account (US1, feature 006).
 * The client never needs a running server: every request to the API base URL is stubbed.
 */

import {
  AUTH_STORAGE_KEY,
  TOKENS_STORAGE_KEY,
  buildSeedAuthRecord,
  buildSeedRunSnapshot,
  buildSeedSave,
  buildSeedTokenSet,
  seedAuth,
  seedSave,
} from "../support/storage"
import type { AuthRecordV1, TokenSetV1 } from "../../src/types/auth"
import type { AccountDto, TokenPairResponse } from "../../src/types/api"

const API_BASE_URL = "http://localhost:3000"
const NO_ACCOUNT_NOTICE =
  "Your progress is stored only on this device and is not saved to the cloud."
const HANGING_REPLY_DELAY_MS = 60_000

const failOnUnexpectedApiCall = (): void => {
  cy.intercept({ url: `${API_BASE_URL}/**` }, () => {
    throw new Error("unexpected API call")
  })
}

describe("Accounts — no account (US1)", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("shows the welcome screen once and remembers that it was dismissed", () => {
    failOnUnexpectedApiCall()
    cy.visit("/", {
      onBeforeLoad: seedAuth({ record: buildSeedAuthRecord({ welcomeSeen: false }) }),
    })
    cy.get('[data-testid="welcome-screen"]').should("be.visible")

    cy.get('[data-testid="welcome-skip"]').click()
    cy.get('[data-testid="welcome-screen"]').should("not.exist")
    cy.get('[data-testid="home-root"]').should("be.visible")

    cy.reload()
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.get('[data-testid="welcome-screen"]').should("not.exist")
    cy.window().then((win) => {
      const stored = win.localStorage.getItem(AUTH_STORAGE_KEY)
      expect(stored).to.not.equal(null)
      expect((JSON.parse(stored as string) as AuthRecordV1).welcomeSeen).to.equal(true)
    })
  })

  it("opens a full-screen account view with the no-account notice and closes it", () => {
    failOnUnexpectedApiCall()
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")

    cy.get('[data-testid="account-button"]').click()
    cy.get('[data-testid="account-view"]')
      .should("be.visible")
      .then(($view) => {
        const box = $view[0].getBoundingClientRect()
        expect(box.left).to.equal(0)
        expect(box.top).to.equal(0)
        expect(box.width).to.equal(Cypress.config("viewportWidth"))
        expect(box.height).to.equal(Cypress.config("viewportHeight"))
      })
    cy.get('[data-testid="account-notice"]').should("have.text", NO_ACCOUNT_NOTICE)

    cy.get('[data-testid="account-close"]').click()
    cy.get('[data-testid="account-view"]').should("not.exist")
    cy.get('[data-testid="home-root"]').should("be.visible")
  })

  it("offers the saved run only after the welcome screen is dismissed", () => {
    failOnUnexpectedApiCall()
    cy.visit("/", {
      onBeforeLoad: (win) => {
        seedAuth({ record: buildSeedAuthRecord({ welcomeSeen: false }) })(win)
        seedSave(buildSeedSave({ activeRun: buildSeedRunSnapshot() }))(win)
      },
    })
    cy.get('[data-testid="welcome-screen"]').should("be.visible")
    cy.get('[data-testid="resume-run-modal"]').should("not.exist")

    cy.get('[data-testid="welcome-skip"]').click()
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")
  })

  it("starts a run while the account request hangs (FR-027)", () => {
    // Registered first: the /auth/me intercept below is the later one and wins for that route.
    failOnUnexpectedApiCall()
    cy.intercept("GET", `${API_BASE_URL}/auth/me`, (request) => {
      request.reply({
        delay: HANGING_REPLY_DELAY_MS,
        statusCode: 200,
        body: {
          account: {
            id: "account-1",
            kind: "guest",
            email: null,
            emailVerified: false,
            createdAt: "2026-10-13T10:00:00.000Z",
            hasProgress: false,
          },
        },
      })
    }).as("me")
    cy.visit("/", {
      onBeforeLoad: seedAuth({
        record: buildSeedAuthRecord({
          account: {
            id: "account-1",
            kind: "guest",
            email: null,
            emailVerified: false,
            createdAt: "2026-10-13T10:00:00.000Z",
            hasProgress: false,
          },
        }),
        tokens: buildSeedTokenSet(),
      }),
    })
    cy.get('[data-testid="home-root"]').should("be.visible")
    // The request is sent but its reply is still delayed: the app must not wait for it.
    cy.get("@me.all").should("have.length", 1)

    // startRun waits for run:started, so the run began while the reply is still delayed.
    cy.startRun()
  })
})

const GUEST_ACCOUNT: AccountDto = {
  id: "account-guest-1",
  kind: "guest",
  email: null,
  emailVerified: false,
  createdAt: "2026-10-13T10:00:00.000Z",
  hasProgress: false,
}

const GUEST_PAIR: TokenPairResponse = {
  accessToken: "fixture-guest-access",
  accessTokenExpiresIn: 600,
  refreshToken: "fixture-guest-refresh",
  account: GUEST_ACCOUNT,
}

const EXPIRED_ACCESS_TOKEN_AT = "2020-01-01T00:00:00.000Z"

describe("Accounts — guest (US2)", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("creates one remembered guest and reuses it after a reload", () => {
    cy.intercept("POST", `${API_BASE_URL}/auth/guest`, { statusCode: 201, body: GUEST_PAIR }).as(
      "guest"
    )
    cy.intercept("GET", `${API_BASE_URL}/auth/me`, {
      statusCode: 200,
      body: { account: GUEST_ACCOUNT },
    }).as("me")
    cy.visit("/", {
      onBeforeLoad: seedAuth({ record: buildSeedAuthRecord({ welcomeSeen: false }) }),
    })

    cy.get('[data-testid="welcome-guest"]').click()
    cy.get('[data-testid="welcome-screen"]').should("not.exist")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.window().then((win) => {
      const record = JSON.parse(
        win.localStorage.getItem(AUTH_STORAGE_KEY) as string
      ) as AuthRecordV1
      expect(record.account).to.deep.equal(GUEST_ACCOUNT)
      expect(record.welcomeSeen).to.equal(true)
      const tokens = JSON.parse(
        win.localStorage.getItem(TOKENS_STORAGE_KEY) as string
      ) as TokenSetV1
      expect(tokens.refreshToken).to.equal(GUEST_PAIR.refreshToken)
    })

    cy.reload()
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.get('[data-testid="welcome-screen"]').should("not.exist")
    cy.get("@me.all").should("have.length", 1)
    cy.get("@me")
      .its("request.headers.authorization")
      .should("equal", `Bearer ${GUEST_PAIR.accessToken}`)
    cy.get("@guest.all").should("have.length", 1)
  })

  it("refreshes an expired access token before loading the account", () => {
    const refreshedPair: TokenPairResponse = {
      ...GUEST_PAIR,
      accessToken: "fixture-refreshed-access",
      refreshToken: "fixture-refreshed-refresh",
    }
    const callOrder: string[] = []
    cy.intercept("POST", `${API_BASE_URL}/auth/refresh`, (request) => {
      callOrder.push("refresh")
      request.reply({ statusCode: 200, body: refreshedPair })
    }).as("refresh")
    cy.intercept("GET", `${API_BASE_URL}/auth/me`, (request) => {
      callOrder.push("me")
      request.reply({ statusCode: 200, body: { account: GUEST_ACCOUNT } })
    }).as("me")
    cy.visit("/", {
      onBeforeLoad: seedAuth({
        record: buildSeedAuthRecord({ account: GUEST_ACCOUNT }),
        tokens: buildSeedTokenSet({ accessTokenExpiresAt: EXPIRED_ACCESS_TOKEN_AT }),
      }),
    })

    cy.get("@me.all").should("have.length", 1)
    cy.get("@refresh.all")
      .should("have.length", 1)
      .then(() => {
        expect(callOrder).to.deep.equal(["refresh", "me"])
      })
    cy.window().then((win) => {
      const tokens = JSON.parse(
        win.localStorage.getItem(TOKENS_STORAGE_KEY) as string
      ) as TokenSetV1
      expect(tokens.refreshToken).to.equal(refreshedPair.refreshToken)
    })
  })

  it("shows the expired-session notice when the refresh is rejected", () => {
    const emailAccount: AccountDto = {
      ...GUEST_ACCOUNT,
      kind: "email",
      email: "player@mail.com",
    }
    cy.intercept("POST", `${API_BASE_URL}/auth/refresh`, {
      statusCode: 401,
      body: { code: "SESSION_EXPIRED", message: "The session has expired." },
    }).as("refresh")
    cy.visit("/", {
      onBeforeLoad: seedAuth({
        record: buildSeedAuthRecord({ account: emailAccount }),
        tokens: buildSeedTokenSet({ accessTokenExpiresAt: EXPIRED_ACCESS_TOKEN_AT }),
      }),
    })
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.get("@refresh.all").should("have.length", 1)

    cy.get('[data-testid="account-button"]').click()
    cy.get('[data-testid="account-ended-notice"]').should(
      "have.text",
      "Your session expired. Sign in again."
    )
    cy.get('[data-testid="account-guest"]').should("be.visible")
    cy.window().then((win) => {
      expect(win.localStorage.getItem(TOKENS_STORAGE_KEY)).to.equal(null)
      const record = JSON.parse(
        win.localStorage.getItem(AUTH_STORAGE_KEY) as string
      ) as AuthRecordV1
      expect(record.account).to.equal(null)
    })
  })

  it("keeps the welcome screen and offers play without account when the server is unreachable", () => {
    cy.intercept("POST", `${API_BASE_URL}/auth/guest`, { forceNetworkError: true }).as("guest")
    cy.visit("/", {
      onBeforeLoad: seedAuth({ record: buildSeedAuthRecord({ welcomeSeen: false }) }),
    })

    cy.get('[data-testid="welcome-guest"]').click()
    cy.get('[data-testid="auth-error"]')
      .should("be.visible")
      .invoke("text")
      .should("match", /offline|Can't reach the server/i)
    cy.get('[data-testid="welcome-screen"]').should("be.visible")

    cy.get('[data-testid="welcome-skip"]').click()
    cy.get('[data-testid="welcome-screen"]').should("not.exist")
    cy.get('[data-testid="home-root"]').should("be.visible")
  })
})

describe("Accounts — sign in (US4)", () => {
  const SIGNED_IN_ACCOUNT: AccountDto = {
    id: "account-email-1",
    kind: "email",
    email: "player@mail.com",
    emailVerified: false,
    createdAt: "2026-10-13T10:00:00.000Z",
    hasProgress: false,
  }
  const SIGNED_IN_PAIR: TokenPairResponse = {
    accessToken: "fixture-signin-access",
    accessTokenExpiresIn: 600,
    refreshToken: "fixture-signin-refresh",
    account: SIGNED_IN_ACCOUNT,
  }

  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("shows a generic error for wrong credentials, then signs in", () => {
    cy.intercept("POST", `${API_BASE_URL}/auth/login`, {
      statusCode: 401,
      body: { code: "INVALID_CREDENTIALS", message: "Invalid credentials." },
    }).as("loginFailed")
    cy.visit("/", {
      onBeforeLoad: seedAuth({ record: buildSeedAuthRecord({ welcomeSeen: true }) }),
    })
    cy.get('[data-testid="account-button"]').click()
    cy.get('[data-testid="account-signin"]').click()

    cy.get('[data-testid="auth-email"]').type("player@mail.com")
    cy.get('[data-testid="auth-email"]').should("have.value", "player@mail.com")
    cy.get('[data-testid="auth-password"]').type("password1")
    cy.get('[data-testid="auth-password"]').should("have.value", "password1")
    cy.get('[data-testid="auth-submit"]').click()
    cy.get('[data-testid="auth-error"]').should("have.text", "Email or password is incorrect.")

    cy.intercept("POST", `${API_BASE_URL}/auth/login`, {
      statusCode: 200,
      body: SIGNED_IN_PAIR,
    }).as("loginOk")
    cy.get('[data-testid="auth-submit"]').click()
    cy.get("@loginOk.all").should("have.length", 1)
    cy.get('[data-testid="account-status"]').should("have.text", "player@mail.com")
    cy.window().then((win) => {
      const tokens = JSON.parse(
        win.localStorage.getItem(TOKENS_STORAGE_KEY) as string
      ) as TokenSetV1
      expect(tokens.refreshToken).to.equal(SIGNED_IN_PAIR.refreshToken)
    })
  })

  it("lets the password field keep spaces, arrow-key edits and every letter after a run ended (T068)", () => {
    cy.visit("/", {
      onBeforeLoad: seedAuth({ record: buildSeedAuthRecord({ welcomeSeen: true }) }),
    })
    // A run captures the arrow keys and space; ending it must release them.
    cy.startRun()
    cy.get('[data-testid="hud-pause"]').click()
    cy.get('[data-testid="pause-surrender"]').click()
    cy.get('[data-testid="run-result-return"]', { timeout: 15_000 }).click()
    cy.get('[data-testid="home-root"]').should("be.visible")

    cy.get('[data-testid="account-button"]').click()
    cy.get('[data-testid="account-signin"]').click()
    cy.get('[data-testid="auth-password"]').type("a b{leftarrow}{leftarrow}X{rightarrow}wasd")
    cy.get('[data-testid="auth-password"]').should("have.value", "aX wasdb")
  })
})

describe("Accounts — upgrade, register, sign out, delete (US3/US5/US8/US9)", () => {
  const EMAIL_ADDRESS = "player@mail.com"
  const PASSWORD = "password1"
  const EMAIL_ACCOUNT: AccountDto = {
    id: "account-email-2",
    kind: "email",
    email: EMAIL_ADDRESS,
    emailVerified: false,
    createdAt: "2026-10-13T10:00:00.000Z",
    hasProgress: false,
  }

  const stubMe = (account: AccountDto): void => {
    cy.intercept("GET", `${API_BASE_URL}/auth/me`, {
      statusCode: 200,
      body: { account },
    }).as("me")
  }

  const visitWithAccount = (account: AccountDto): void => {
    stubMe(account)
    cy.visit("/", {
      onBeforeLoad: seedAuth({
        record: buildSeedAuthRecord({ account, welcomeSeen: true }),
        tokens: buildSeedTokenSet(),
      }),
    })
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.get('[data-testid="account-button"]').click()
  }

  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("upgrades a guest to an email account that is not verified yet (US3)", () => {
    failOnUnexpectedApiCall()
    cy.intercept("POST", `${API_BASE_URL}/auth/upgrade`, {
      statusCode: 200,
      body: {
        accessToken: "fixture-upgraded-access",
        accessTokenExpiresIn: 600,
        account: { ...GUEST_ACCOUNT, kind: "email", email: EMAIL_ADDRESS },
      },
    }).as("upgrade")
    visitWithAccount(GUEST_ACCOUNT)

    cy.get('[data-testid="account-upgrade"]').click()
    cy.get('[data-testid="auth-email"]').type(EMAIL_ADDRESS)
    cy.get('[data-testid="auth-password"]').type(PASSWORD)
    cy.get('[data-testid="auth-submit"]').click()

    cy.get("@upgrade.all").should("have.length", 1)
    cy.get('[data-testid="account-status"]').should("have.text", EMAIL_ADDRESS)
    cy.get('[data-testid="account-notice"]').should("have.text", "Not verified")
  })

  it("registers an email account from the no-account state (US5)", () => {
    failOnUnexpectedApiCall()
    cy.intercept("POST", `${API_BASE_URL}/auth/register`, {
      statusCode: 201,
      body: {
        accessToken: "fixture-registered-access",
        accessTokenExpiresIn: 600,
        refreshToken: "fixture-registered-refresh",
        account: EMAIL_ACCOUNT,
      } satisfies TokenPairResponse,
    }).as("register")
    cy.visit("/", {
      onBeforeLoad: seedAuth({ record: buildSeedAuthRecord({ welcomeSeen: true }) }),
    })
    cy.get('[data-testid="account-button"]').click()

    cy.get('[data-testid="account-register"]').click()
    cy.get('[data-testid="auth-email"]').type(EMAIL_ADDRESS)
    cy.get('[data-testid="auth-password"]').type(PASSWORD)
    cy.get('[data-testid="auth-submit"]').click()

    cy.get("@register.all").should("have.length", 1)
    cy.get('[data-testid="account-status"]').should("have.text", EMAIL_ADDRESS)
  })

  it("signs an email account out without creating a guest (US8)", () => {
    failOnUnexpectedApiCall()
    cy.intercept("POST", `${API_BASE_URL}/auth/guest`, { statusCode: 201, body: GUEST_PAIR }).as(
      "guest"
    )
    cy.intercept("POST", `${API_BASE_URL}/auth/logout`, { statusCode: 204 }).as("logout")
    visitWithAccount(EMAIL_ACCOUNT)

    cy.get('[data-testid="account-signout"]').click()

    cy.get('[data-testid="account-notice"]').should("have.text", NO_ACCOUNT_NOTICE)
    cy.get("@logout.all").should("have.length", 1)
    cy.get("@guest.all").should("have.length", 0)
  })

  it("deletes an email account after the password is entered (US9)", () => {
    failOnUnexpectedApiCall()
    cy.intercept("POST", `${API_BASE_URL}/auth/account/delete`, { statusCode: 204 }).as("delete")
    visitWithAccount(EMAIL_ACCOUNT)

    cy.get('[data-testid="account-delete"]').click()
    cy.get('[data-testid="delete-password"]').type(PASSWORD)
    cy.get('[data-testid="confirm-accept"]').click()

    cy.get("@delete.all").should("have.length", 1)
    cy.get("@delete").its("request.body").should("deep.equal", { password: PASSWORD })
    cy.get('[data-testid="account-notice"]').should("have.text", NO_ACCOUNT_NOTICE)
  })

  it("offers a guest no sign-out button (FR-020)", () => {
    failOnUnexpectedApiCall()
    visitWithAccount(GUEST_ACCOUNT)

    cy.get('[data-testid="account-status"]').should("have.text", "Guest")
    cy.get('[data-testid="account-signout"]').should("not.exist")
  })
})
