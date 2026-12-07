import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { authMock, resetAuthMock } from "../../helpers/authStateMock"
import type { AccountDto } from "@/types/api"

vi.mock("@/composables/useAuth", async () =>
  (await import("../../helpers/authStateMock")).authModuleMock()
)

// Feature 024 T008: the Account screen asks the server whether the account is an admin.
vi.mock("@/api/admin", () => ({
  getAdminStatus: vi.fn(),
  findPlayer: vi.fn(),
  getAdminHistory: vi.fn(),
}))

// Feature 044 T014: "Replay tutorial" sends a tutorial action.
const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: vi.fn() }))
vi.mock("@/api/client", () => ({
  apiRequest: vi.fn(async () => ({ ok: false, error: { kind: "unreachable" } })),
}))

import * as adminApi from "@/api/admin"
import { AccountView } from "@/components/meta/AccountView"
import { resetAdmin, useAdmin } from "@/composables/useAdmin"
import { applyServerState, clearState } from "@/composables/useGameState"
import { useRunSession } from "@/composables/useRunSession"
import { beginLobbyVisit, endLobbyVisit, useTutorial } from "@/composables/useTutorial"
import { buildPlayerStateDto } from "../../helpers/playerStateFixture"
import type { PlayerStateOverrides } from "../../helpers/playerStateFixture"
import type { TutorialStep } from "@/types/tutorial"

const GUEST_NOTICE =
  "Your progress is saved to your account. Until you add an email, it can only be used on this device."
const CLOUD_CLAIM_PATTERN = /backed up|saved to the cloud|synced/i

const guestAccount: AccountDto = {
  id: "account-1",
  kind: "guest",
  email: null,
  emailVerified: false,
  createdAt: "2026-10-13T10:00:00.000Z",
  hasProgress: false,
}
const emailAccount: AccountDto = {
  ...guestAccount,
  kind: "email",
  email: "player@mail.com",
  emailVerified: true,
}

let mountedWrapper: VueWrapper | null = null

const mountView = (): VueWrapper => {
  mountedWrapper = mount(AccountView)
  return mountedWrapper
}

beforeEach(() => {
  resetAuthMock()
  vi.mocked(adminApi.getAdminStatus).mockReset()
  vi.mocked(adminApi.getAdminStatus).mockResolvedValue({ ok: true, data: { isAdmin: false } })
  resetAdmin()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

// Feature 035 T013: the tests of the no-account "Accounts aren't available" and session-expired
// notices, "Continue as guest" and the "Create account" form were removed: unreachable no-account
// screen (feature 035, architecture 6.4).
describe("AccountView without an account", () => {
  // Feature 007 T045 (contracts/client-state.md): there is always an account, so the old
  // "progress is stored only on this device" notice is gone.
  it("shows no notice about progress stored only on this device, and nothing about the cloud", () => {
    const wrapper = mountView()

    expect(wrapper.find('[data-testid="account-view"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="account-notice"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain("stored only on this device")
    expect(wrapper.text()).not.toMatch(CLOUD_CLAIM_PATTERN)
  })

  it("closes through account-close", async () => {
    const wrapper = mountView()

    await wrapper.get('[data-testid="account-close"]').trigger("click")

    expect(authMock.closeAccountView).toHaveBeenCalledTimes(1)
  })

  // Feature 035 T013 (contract C7): the connection screen always covers this screen while the
  // device has no account, so the no-account parts are gone in every no-account state.
  it.each([
    [true, null],
    [true, "expired"],
    [false, null],
    [false, "expired"],
  ] as const)(
    "renders no guest, register, expired or unavailable part (available %s, ended reason %s)",
    (available, endedReason) => {
      authMock.status.value = "none"
      authMock.available.value = available
      authMock.endedReason.value = endedReason
      const wrapper = mountView()

      expect(wrapper.find('[data-testid="account-guest"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="account-register"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="auth-submit"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="account-ended-notice"]').exists()).toBe(false)
      expect(wrapper.text()).not.toContain("Continue as guest")
      expect(wrapper.text()).not.toContain("Create account")
      expect(wrapper.text()).not.toContain("Your session expired. Sign in again.")
      expect(wrapper.text()).not.toContain("Accounts aren't available in this version.")
      expect(wrapper.get('[data-testid="account-status"]').text()).toBe("")
    }
  )
})

describe("AccountView with an unknown account", () => {
  it("shows that details load when online and no expiry notice", () => {
    authMock.status.value = "unknown"
    authMock.endedReason.value = "expired"
    const wrapper = mountView()

    expect(wrapper.text()).toContain("Signed in (account details load when you're online)")
    expect(wrapper.find('[data-testid="account-ended-notice"]').exists()).toBe(false)
    expect(wrapper.text()).not.toMatch(CLOUD_CLAIM_PATTERN)
  })
})

describe("AccountView with a known account", () => {
  it("describes a guest without any cloud claim", () => {
    authMock.status.value = "guest"
    authMock.account.value = guestAccount
    const wrapper = mountView()

    expect(wrapper.text()).toContain("Until you add an email, it can only be used on this device.")
    expect(wrapper.text()).not.toMatch(CLOUD_CLAIM_PATTERN)
  })

  it("shows the email and its verification state without any cloud claim", () => {
    authMock.status.value = "email"
    authMock.account.value = emailAccount
    const wrapper = mountView()

    expect(wrapper.text()).toContain("player@mail.com")
    expect(wrapper.text()).toContain("Verified")
    expect(wrapper.text()).not.toMatch(CLOUD_CLAIM_PATTERN)
  })

  it("shows 'Not verified' for an unverified email without any cloud claim", () => {
    authMock.status.value = "email"
    authMock.account.value = { ...emailAccount, emailVerified: false }
    const wrapper = mountView()

    expect(wrapper.text()).toContain("Not verified")
    expect(wrapper.text()).not.toMatch(CLOUD_CLAIM_PATTERN)
  })
})

describe("AccountView guest actions", () => {
  // Feature 035 T013: the account-guest click, busy and no-server tests were removed: unreachable
  // no-account screen (feature 035, architecture 6.4).
  it("shows the mapped error text", () => {
    authMock.lastError.value = "unreachable"
    const wrapper = mountView()

    expect(wrapper.get('[data-testid="auth-error"]').text()).toBe(
      "Can't reach the server right now. Try again later."
    )
  })

  it("shows the guest notice verbatim and hides account-guest in the guest state (FR-006)", () => {
    authMock.status.value = "guest"
    authMock.account.value = guestAccount
    const wrapper = mountView()

    expect(wrapper.get('[data-testid="account-notice"]').text()).toBe(GUEST_NOTICE)
    expect(wrapper.find('[data-testid="account-guest"]').exists()).toBe(false)
  })

  it("hides account-guest in the unknown and email states", () => {
    authMock.status.value = "unknown"
    const unknown = mountView()
    expect(unknown.find('[data-testid="account-guest"]').exists()).toBe(false)
    unknown.unmount()

    authMock.status.value = "email"
    authMock.account.value = emailAccount
    const email = mountView()
    expect(email.find('[data-testid="account-guest"]').exists()).toBe(false)
  })
})

describe("AccountView upgrade entry", () => {
  const guestSetup = () => {
    authMock.status.value = "guest"
    authMock.account.value = guestAccount
  }

  it("opens the form in upgrade mode from account-upgrade in the guest state", async () => {
    guestSetup()
    const wrapper = mountView()
    expect(wrapper.find('[data-testid="auth-email"]').exists()).toBe(false)

    await wrapper.get('[data-testid="account-upgrade"]').trigger("click")

    expect(wrapper.find('[data-testid="auth-email"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="auth-submit"]').text()).toBe("Add email")
    expect(wrapper.find('[data-testid="account-upgrade"]').exists()).toBe(false)
  })

  it("opens with the add-email form already open when the reminder asked for it (FR-019b)", () => {
    guestSetup()
    authMock.openAccountView({ upgrade: true })
    const wrapper = mountView()

    expect(wrapper.find('[data-testid="auth-email"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="auth-submit"]').text()).toBe("Add email")
  })

  it("opens plain, with the form closed, when the account button opened it", () => {
    guestSetup()
    authMock.openAccountView()
    const wrapper = mountView()

    expect(wrapper.find('[data-testid="auth-email"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="account-upgrade"]').exists()).toBe(true)
  })

  it("does not offer account-upgrade without a guest account", () => {
    const none = mountView()
    expect(none.find('[data-testid="account-upgrade"]').exists()).toBe(false)
    none.unmount()

    authMock.status.value = "email"
    authMock.account.value = emailAccount
    const email = mountView()
    expect(email.find('[data-testid="account-upgrade"]').exists()).toBe(false)
  })

  it("submits through upgrade with the raw values and closes the form on success", async () => {
    guestSetup()
    const wrapper = mountView()
    await wrapper.get('[data-testid="account-upgrade"]').trigger("click")

    await wrapper.get('[data-testid="auth-email"]').setValue("New@Mail.com")
    await wrapper.get('[data-testid="auth-password"]').setValue("password1")
    await wrapper.get('[data-testid="auth-submit"]').trigger("click")
    await flushPromises()

    expect(authMock.upgrade).toHaveBeenCalledWith("New@Mail.com", "password1")
    expect(wrapper.find('[data-testid="auth-email"]').exists()).toBe(false)
  })

  it("keeps the form open and shows the error when the upgrade fails", async () => {
    guestSetup()
    authMock.upgrade.mockImplementation(async () => {
      authMock.lastError.value = "EMAIL_TAKEN"
      return false
    })
    const wrapper = mountView()
    await wrapper.get('[data-testid="account-upgrade"]').trigger("click")

    await wrapper.get('[data-testid="auth-email"]').setValue("new@mail.com")
    await wrapper.get('[data-testid="auth-password"]').setValue("password1")
    await wrapper.get('[data-testid="auth-submit"]').trigger("click")
    await flushPromises()

    expect(wrapper.find('[data-testid="auth-email"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-testid="auth-error"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="auth-error"]').text()).toBe(
      "That email already has an account."
    )
  })

  it("goes back to the account screen from the form's cancel control", async () => {
    guestSetup()
    const wrapper = mountView()
    await wrapper.get('[data-testid="account-upgrade"]').trigger("click")

    await wrapper.get('[data-testid="auth-cancel"]').trigger("click")

    expect(wrapper.find('[data-testid="auth-email"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="account-upgrade"]').exists()).toBe(true)
  })

  it("keeps the cloud-claim guard on the guest screen with the form open", async () => {
    guestSetup()
    const wrapper = mountView()
    await wrapper.get('[data-testid="account-upgrade"]').trigger("click")

    expect(wrapper.text()).not.toMatch(CLOUD_CLAIM_PATTERN)
  })

  it("does not leak a failed upgrade's error to the account screen or a reopened form", async () => {
    guestSetup()
    authMock.upgrade.mockImplementation(async () => {
      authMock.lastError.value = "EMAIL_TAKEN"
      return false
    })
    const wrapper = mountView()
    await wrapper.get('[data-testid="account-upgrade"]').trigger("click")
    await wrapper.get('[data-testid="auth-email"]').setValue("new@mail.com")
    await wrapper.get('[data-testid="auth-password"]').setValue("password1")
    await wrapper.get('[data-testid="auth-submit"]').trigger("click")
    await flushPromises()
    expect(wrapper.find('[data-testid="auth-switch-signin"]').exists()).toBe(true)

    await wrapper.get('[data-testid="auth-cancel"]').trigger("click")
    expect(wrapper.find('[data-testid="auth-error"]').exists()).toBe(false)

    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    await wrapper.get('[data-testid="account-upgrade"]').trigger("click")

    expect(wrapper.find('[data-testid="auth-switch-signin"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="auth-error"]').text()).toBe(
      "You're offline. Connect to the internet and try again."
    )
    vi.restoreAllMocks()
  })
})

describe("AccountView sign-in entry", () => {
  const GUEST_WARNING = "This guest account's progress will be lost once you leave it. Continue?"
  const guestSetup = () => {
    authMock.status.value = "guest"
    authMock.account.value = guestAccount
  }
  const fillAndSubmit = async (wrapper: VueWrapper) => {
    await wrapper.get('[data-testid="auth-email"]').setValue("Player@Mail.com")
    await wrapper.get('[data-testid="auth-password"]').setValue("password1")
    await wrapper.get('[data-testid="auth-submit"]').trigger("click")
    await flushPromises()
  }

  it("opens the form in signin mode from account-signin in the no-account state", async () => {
    const wrapper = mountView()

    await wrapper.get('[data-testid="account-signin"]').trigger("click")

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="auth-submit"]').text()).toBe("Sign in")
  })

  it("submits through signIn with the raw values and closes the form on success", async () => {
    const wrapper = mountView()
    await wrapper.get('[data-testid="account-signin"]').trigger("click")

    await fillAndSubmit(wrapper)

    expect(authMock.signIn).toHaveBeenCalledWith("Player@Mail.com", "password1")
    expect(wrapper.find('[data-testid="auth-email"]').exists()).toBe(false)
  })

  it("keeps the form open and shows the error when the sign-in fails", async () => {
    authMock.signIn.mockImplementation(async () => {
      authMock.lastError.value = "INVALID_CREDENTIALS"
      return false
    })
    const wrapper = mountView()
    await wrapper.get('[data-testid="account-signin"]').trigger("click")

    await fillAndSubmit(wrapper)

    expect(wrapper.find('[data-testid="auth-email"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-testid="auth-error"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="auth-error"]').text()).toBe("Email or password is incorrect.")
  })

  it("does not leak a failed sign-in's error to the account screen after cancel", async () => {
    authMock.signIn.mockImplementation(async () => {
      authMock.lastError.value = "INVALID_CREDENTIALS"
      return false
    })
    const wrapper = mountView()
    await wrapper.get('[data-testid="account-signin"]').trigger("click")
    await fillAndSubmit(wrapper)

    await wrapper.get('[data-testid="auth-cancel"]').trigger("click")

    expect(wrapper.find('[data-testid="auth-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="account-signin"]').exists()).toBe(true)
  })

  it("hides account-signin when no server is configured", () => {
    authMock.available.value = false
    const wrapper = mountView()

    expect(wrapper.find('[data-testid="account-signin"]').exists()).toBe(false)
  })

  it("shows the guest warning first in the guest state, with three actions (FR-022)", async () => {
    guestSetup()
    const wrapper = mountView()

    await wrapper.get('[data-testid="account-signin"]').trigger("click")

    expect(wrapper.get('[data-testid="confirm-dialog"]').text()).toContain(GUEST_WARNING)
    expect(wrapper.find('[data-testid="confirm-cancel"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="confirm-upgrade-first"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="confirm-accept"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="auth-email"]').exists()).toBe(false)
  })

  // Feature 007 T045 (FR-019a): the warning is skipped only for a guest that is known to be unused.
  it("skips the guest warning for a guest known to have no progress, and opens the sign-in form", async () => {
    guestSetup()
    authMock.hasProgress.value = false
    const wrapper = mountView()

    await wrapper.get('[data-testid="account-signin"]').trigger("click")

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="auth-submit"]').text()).toBe("Sign in")
  })

  it("signs in without any warning from an unused guest", async () => {
    guestSetup()
    authMock.hasProgress.value = false
    const wrapper = mountView()
    await wrapper.get('[data-testid="account-signin"]').trigger("click")

    await fillAndSubmit(wrapper)

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    expect(authMock.signIn).toHaveBeenCalledWith("Player@Mail.com", "password1")
  })

  it("skips the warning on submit as well, when the sign-in form was reached through 'Sign in instead'", async () => {
    guestSetup()
    authMock.hasProgress.value = false
    authMock.upgrade.mockImplementation(async () => {
      authMock.lastError.value = "EMAIL_TAKEN"
      return false
    })
    const wrapper = mountView()
    await wrapper.get('[data-testid="account-upgrade"]').trigger("click")
    await fillAndSubmit(wrapper)
    await wrapper.get('[data-testid="auth-switch-signin"]').trigger("click")

    await fillAndSubmit(wrapper)

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    expect(authMock.signIn).toHaveBeenCalledTimes(1)
  })

  it("shows the warning, with the progress text, for a guest with progress", async () => {
    guestSetup()
    authMock.hasProgress.value = true
    const wrapper = mountView()

    await wrapper.get('[data-testid="account-signin"]').trigger("click")

    expect(wrapper.get('[data-testid="confirm-dialog"]').text()).toContain("progress will be lost")
  })

  it("shows the warning for a guest that just finished a run (the state says true, the account says false)", async () => {
    // The account cached on the device still says false; useAuth's hasProgress follows the state.
    guestSetup()
    authMock.account.value = { ...guestAccount, hasProgress: false }
    authMock.hasProgress.value = true
    const wrapper = mountView()

    await wrapper.get('[data-testid="account-signin"]').trigger("click")

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(true)
  })

  it("shows the warning for a session of unknown kind, whose progress is unknown", async () => {
    authMock.status.value = "unknown"
    authMock.hasProgress.value = true
    const wrapper = mountView()

    await wrapper.get('[data-testid="account-signin"]').trigger("click")

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(true)
  })

  it("Cancel keeps the guest and opens nothing", async () => {
    guestSetup()
    const wrapper = mountView()
    await wrapper.get('[data-testid="account-signin"]').trigger("click")

    await wrapper.get('[data-testid="confirm-cancel"]').trigger("click")

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="auth-email"]').exists()).toBe(false)
    expect(authMock.signIn).not.toHaveBeenCalled()
  })

  it("'upgrade first' opens the upgrade form", async () => {
    guestSetup()
    const wrapper = mountView()
    await wrapper.get('[data-testid="account-signin"]').trigger("click")

    await wrapper.get('[data-testid="confirm-upgrade-first"]').trigger("click")

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="auth-submit"]').text()).toBe("Add email")
  })

  it("Continue opens the sign-in form, which then submits without a second warning", async () => {
    guestSetup()
    const wrapper = mountView()
    await wrapper.get('[data-testid="account-signin"]').trigger("click")

    await wrapper.get('[data-testid="confirm-accept"]').trigger("click")
    expect(wrapper.get('[data-testid="auth-submit"]').text()).toBe("Sign in")
    await fillAndSubmit(wrapper)

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    expect(authMock.signIn).toHaveBeenCalledWith("Player@Mail.com", "password1")
  })

  it("does not offer sign-in for an email account (sign out first)", () => {
    authMock.status.value = "email"
    authMock.account.value = emailAccount
    const wrapper = mountView()

    expect(wrapper.find('[data-testid="account-signin"]').exists()).toBe(false)
  })

  it("labels the button 'Sign in' without an account and 'Sign in to another account' for a guest or unknown session", () => {
    const none = mountView()
    expect(none.get('[data-testid="account-signin"]').text()).toBe("Sign in")
    none.unmount()

    authMock.status.value = "guest"
    authMock.account.value = guestAccount
    const guest = mountView()
    expect(guest.get('[data-testid="account-signin"]').text()).toBe("Sign in to another account")
    guest.unmount()

    authMock.status.value = "unknown"
    authMock.account.value = null
    const unknown = mountView()
    expect(unknown.get('[data-testid="account-signin"]').text()).toBe("Sign in to another account")
  })

  it("shows the same warning in the unknown state", async () => {
    authMock.status.value = "unknown"
    const wrapper = mountView()

    await wrapper.get('[data-testid="account-signin"]').trigger("click")

    expect(wrapper.get('[data-testid="confirm-dialog"]').text()).toContain(GUEST_WARNING)
    expect(wrapper.find('[data-testid="confirm-cancel"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="confirm-accept"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="confirm-upgrade-first"]').exists()).toBe(false)
  })

  describe("from the upgrade form's 'Sign in instead' (EMAIL_TAKEN)", () => {
    const reachSignInForm = async (wrapper: VueWrapper) => {
      authMock.upgrade.mockImplementation(async () => {
        authMock.lastError.value = "EMAIL_TAKEN"
        return false
      })
      await wrapper.get('[data-testid="account-upgrade"]').trigger("click")
      await fillAndSubmit(wrapper)
      await wrapper.get('[data-testid="auth-switch-signin"]').trigger("click")
      expect(wrapper.get('[data-testid="auth-submit"]').text()).toBe("Sign in")
    }

    it("shows the guest warning on submit, and Cancel keeps the guest", async () => {
      guestSetup()
      const wrapper = mountView()
      await reachSignInForm(wrapper)
      expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)

      await fillAndSubmit(wrapper)
      expect(wrapper.get('[data-testid="confirm-dialog"]').text()).toContain(GUEST_WARNING)
      expect(authMock.signIn).not.toHaveBeenCalled()

      await wrapper.get('[data-testid="confirm-cancel"]').trigger("click")

      expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
      expect(authMock.signIn).not.toHaveBeenCalled()
    })

    it("signs in with the submitted values once the warning is accepted", async () => {
      guestSetup()
      const wrapper = mountView()
      await reachSignInForm(wrapper)
      await fillAndSubmit(wrapper)

      await wrapper.get('[data-testid="confirm-accept"]').trigger("click")
      await flushPromises()

      expect(authMock.signIn).toHaveBeenCalledWith("Player@Mail.com", "password1")
      expect(wrapper.find('[data-testid="auth-email"]').exists()).toBe(false)
    })
  })
})

describe("AccountView register entry", () => {
  // Feature 035 T013: the register form's open, submit, taken, error-leak and no-server tests were
  // removed: unreachable no-account screen (feature 035, architecture 6.4).
  it.each([
    ["guest", guestAccount],
    ["email", emailAccount],
  ] as const)("does not offer account-register for a %s account", (kind, account) => {
    authMock.status.value = kind
    authMock.account.value = account

    expect(mountView().find('[data-testid="account-register"]').exists()).toBe(false)
  })
})

describe("AccountView email verification", () => {
  const unverified: AccountDto = { ...emailAccount, emailVerified: false }

  it("shows the email, 'Not verified' and a resend button when unverified", () => {
    authMock.status.value = "email"
    authMock.account.value = unverified
    const wrapper = mountView()

    expect(wrapper.get('[data-testid="account-status"]').text()).toBe("player@mail.com")
    expect(wrapper.get('[data-testid="account-notice"]').text()).toBe("Not verified")
    expect(wrapper.find('[data-testid="account-resend"]').exists()).toBe(true)
  })

  it("shows 'Verified' and no resend button when verified", () => {
    authMock.status.value = "email"
    authMock.account.value = emailAccount
    const wrapper = mountView()

    expect(wrapper.get('[data-testid="account-notice"]').text()).toBe("Verified")
    expect(wrapper.find('[data-testid="account-resend"]').exists()).toBe(false)
  })

  it("offers no resend to a guest or without an account", () => {
    authMock.status.value = "guest"
    authMock.account.value = guestAccount
    const wrapper = mountView()

    expect(wrapper.find('[data-testid="account-resend"]').exists()).toBe(false)
  })

  it("calls refreshAccount once when the view opens", () => {
    authMock.status.value = "email"
    authMock.account.value = unverified
    mountView()

    expect(authMock.refreshAccount).toHaveBeenCalledTimes(1)
  })

  it("does not refresh when there is no session", () => {
    mountView()

    expect(authMock.refreshAccount).not.toHaveBeenCalled()
  })

  it("shows 'Verification email sent.' after a successful resend", async () => {
    authMock.status.value = "email"
    authMock.account.value = unverified
    const wrapper = mountView()

    await wrapper.get('[data-testid="account-resend"]').trigger("click")
    await flushPromises()

    expect(authMock.resendVerification).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain("Verification email sent.")
  })

  it("shows the too-many-attempts text instead when the resend is rate limited", async () => {
    authMock.status.value = "email"
    authMock.account.value = unverified
    authMock.resendVerification.mockImplementation(async () => {
      authMock.lastError.value = "RATE_LIMITED"
      return false
    })
    const wrapper = mountView()

    await wrapper.get('[data-testid="account-resend"]').trigger("click")
    await flushPromises()

    expect(wrapper.text()).toContain("Too many attempts. Wait a few minutes and try again.")
    expect(wrapper.text()).not.toContain("Verification email sent.")
  })

  // Feature 035 T013: reached through "Add email" now; the register form it used was removed.
  it("shows a rate-limited resend error after adding an email in the same view", async () => {
    authMock.status.value = "guest"
    authMock.account.value = guestAccount
    const wrapper = mountView()
    await wrapper.get('[data-testid="account-upgrade"]').trigger("click")
    await wrapper.get('[data-testid="auth-email"]').setValue("Player@Mail.com")
    await wrapper.get('[data-testid="auth-password"]').setValue("password1")
    await wrapper.get('[data-testid="auth-submit"]').trigger("click")
    await flushPromises()
    authMock.status.value = "email"
    authMock.account.value = unverified
    authMock.resendVerification.mockImplementation(async () => {
      authMock.lastError.value = "RATE_LIMITED"
      return false
    })
    await flushPromises()

    await wrapper.get('[data-testid="account-resend"]').trigger("click")
    await flushPromises()

    expect(wrapper.get('[data-testid="auth-error"]').text()).toBe(
      "Too many attempts. Wait a few minutes and try again."
    )
  })

  it("disables the resend button while it runs", () => {
    authMock.status.value = "email"
    authMock.account.value = unverified
    authMock.busy.value = "resend"
    const wrapper = mountView()

    expect(wrapper.get('[data-testid="account-resend"]').attributes("disabled")).toBeDefined()
  })
})

describe("AccountView verification polling (FR-015a)", () => {
  const unverified: AccountDto = { ...emailAccount, emailVerified: false }
  const POLL_MS = 3000
  const WINDOW_MS = 10 * 60 * 1000

  const setVisibility = (state: "visible" | "hidden") => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: state })
    document.dispatchEvent(new Event("visibilitychange"))
  }

  beforeEach(() => {
    vi.useFakeTimers()
    // resetAuthMock only clears the calls, so an implementation set by an earlier test must go.
    authMock.refreshAccount.mockReset()
    authMock.refreshAccount.mockResolvedValue(true)
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" })
    authMock.status.value = "email"
    authMock.account.value = unverified
  })

  afterEach(() => {
    mountedWrapper?.unmount()
    mountedWrapper = null
    vi.useRealTimers()
    authMock.refreshAccount.mockReset()
    authMock.refreshAccount.mockResolvedValue(true)
    Reflect.deleteProperty(document, "visibilityState")
  })

  it("calls refreshAccount every 3 seconds after the mount call and shows the waiting text", async () => {
    const wrapper = mountView()
    expect(authMock.refreshAccount).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-testid="account-notice"]').text()).toBe("Not verified")
    expect(wrapper.get('[data-testid="account-waiting"]').text()).toBe("Waiting for verification…")

    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(authMock.refreshAccount).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(authMock.refreshAccount).toHaveBeenCalledTimes(3)
  })

  it("stops polling and shows 'Verified' once the account becomes verified", async () => {
    const wrapper = mountView()
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(authMock.refreshAccount).toHaveBeenCalledTimes(2)

    authMock.account.value = emailAccount
    await flushPromises()
    await vi.advanceTimersByTimeAsync(POLL_MS * 3)

    expect(authMock.refreshAccount).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-testid="account-waiting"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="account-notice"]').text()).toBe("Verified")
  })

  it("starts no call while the previous one is pending", async () => {
    let resolveRefresh: (value: boolean) => void = () => {}
    authMock.refreshAccount.mockImplementation(
      () =>
        new Promise<boolean>((resolver) => {
          resolveRefresh = resolver
        })
    )
    mountView()
    expect(authMock.refreshAccount).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(POLL_MS * 3)
    expect(authMock.refreshAccount).toHaveBeenCalledTimes(1)

    resolveRefresh(true)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(authMock.refreshAccount).toHaveBeenCalledTimes(2)
  })

  it("makes no calls while hidden and resumes when visible again", async () => {
    const wrapper = mountView()
    setVisibility("hidden")
    await flushPromises()
    authMock.refreshAccount.mockClear()

    await vi.advanceTimersByTimeAsync(POLL_MS * 3)
    expect(authMock.refreshAccount).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="account-waiting"]').exists()).toBe(false)

    setVisibility("visible")
    await flushPromises()
    expect(wrapper.find('[data-testid="account-waiting"]').exists()).toBe(true)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(authMock.refreshAccount).toHaveBeenCalledTimes(1)
  })

  it("stops 10 minutes after mount and removes the waiting text", async () => {
    const wrapper = mountView()

    await vi.advanceTimersByTimeAsync(WINDOW_MS + POLL_MS)
    const callsAtEnd = authMock.refreshAccount.mock.calls.length
    expect(wrapper.find('[data-testid="account-waiting"]').exists()).toBe(false)

    await vi.advanceTimersByTimeAsync(POLL_MS * 5)
    expect(authMock.refreshAccount).toHaveBeenCalledTimes(callsAtEnd)
    expect(callsAtEnd).toBeLessThanOrEqual(1 + WINDOW_MS / POLL_MS)
  })

  it("does not resume on visible after the 10 minutes are over", async () => {
    mountView()
    await vi.advanceTimersByTimeAsync(WINDOW_MS + POLL_MS)
    const callsAtEnd = authMock.refreshAccount.mock.calls.length

    setVisibility("hidden")
    setVisibility("visible")
    await vi.advanceTimersByTimeAsync(POLL_MS * 3)

    expect(authMock.refreshAccount).toHaveBeenCalledTimes(callsAtEnd)
  })

  it("makes no more calls after unmount", async () => {
    const wrapper = mountView()
    await vi.advanceTimersByTimeAsync(POLL_MS)
    wrapper.unmount()
    mountedWrapper = null
    authMock.refreshAccount.mockClear()

    setVisibility("hidden")
    setVisibility("visible")
    await vi.advanceTimersByTimeAsync(WINDOW_MS)

    expect(authMock.refreshAccount).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it("does not poll for a verified account", async () => {
    authMock.account.value = emailAccount
    const wrapper = mountView()

    await vi.advanceTimersByTimeAsync(POLL_MS * 3)

    expect(authMock.refreshAccount).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="account-waiting"]').exists()).toBe(false)
  })

  it("does not poll for a guest", async () => {
    authMock.status.value = "guest"
    authMock.account.value = guestAccount
    const wrapper = mountView()

    await vi.advanceTimersByTimeAsync(POLL_MS * 3)

    expect(authMock.refreshAccount).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="account-waiting"]').exists()).toBe(false)
  })

  it("does not poll without an account", async () => {
    authMock.status.value = "none"
    authMock.account.value = null
    const wrapper = mountView()

    await vi.advanceTimersByTimeAsync(POLL_MS * 3)

    expect(authMock.refreshAccount).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="account-waiting"]').exists()).toBe(false)
  })

  it("shows no error and keeps polling after a failed refresh", async () => {
    authMock.refreshAccount.mockResolvedValue(false)
    const wrapper = mountView()

    await vi.advanceTimersByTimeAsync(POLL_MS * 2)

    expect(authMock.refreshAccount).toHaveBeenCalledTimes(3)
    expect(wrapper.find('[data-testid="auth-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="account-waiting"]').exists()).toBe(true)
  })

  describe("online state and server", () => {
    const setNavigatorOnline = (online: boolean) => {
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online })
      window.dispatchEvent(new Event(online ? "online" : "offline"))
    }

    afterEach(() => {
      Reflect.deleteProperty(navigator, "onLine")
    })

    it("does not poll or show the waiting text when offline at mount", async () => {
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false })
      const wrapper = mountView()
      authMock.refreshAccount.mockClear()

      await vi.advanceTimersByTimeAsync(POLL_MS * 3)

      expect(authMock.refreshAccount).not.toHaveBeenCalled()
      expect(wrapper.find('[data-testid="account-waiting"]').exists()).toBe(false)
    })

    it("stops polling and the waiting text when the device goes offline", async () => {
      const wrapper = mountView()
      await vi.advanceTimersByTimeAsync(POLL_MS)
      expect(authMock.refreshAccount).toHaveBeenCalledTimes(2)

      setNavigatorOnline(false)
      await flushPromises()
      authMock.refreshAccount.mockClear()
      await vi.advanceTimersByTimeAsync(POLL_MS * 3)

      expect(authMock.refreshAccount).not.toHaveBeenCalled()
      expect(wrapper.find('[data-testid="account-waiting"]').exists()).toBe(false)
    })

    it("resumes when the device is online again within the 10 minutes", async () => {
      const wrapper = mountView()
      setNavigatorOnline(false)
      await flushPromises()
      await vi.advanceTimersByTimeAsync(POLL_MS * 3)
      authMock.refreshAccount.mockClear()

      setNavigatorOnline(true)
      await flushPromises()
      expect(wrapper.find('[data-testid="account-waiting"]').exists()).toBe(true)
      await vi.advanceTimersByTimeAsync(POLL_MS)

      expect(authMock.refreshAccount).toHaveBeenCalledTimes(1)
    })

    it("does not resume when the device is online again after the 10 minutes", async () => {
      const wrapper = mountView()
      setNavigatorOnline(false)
      await flushPromises()
      await vi.advanceTimersByTimeAsync(WINDOW_MS + POLL_MS)
      authMock.refreshAccount.mockClear()

      setNavigatorOnline(true)
      await flushPromises()
      await vi.advanceTimersByTimeAsync(POLL_MS * 3)

      expect(authMock.refreshAccount).not.toHaveBeenCalled()
      expect(wrapper.find('[data-testid="account-waiting"]').exists()).toBe(false)
    })

    it("does not poll or show the waiting text when no server is configured", async () => {
      authMock.available.value = false
      const wrapper = mountView()
      authMock.refreshAccount.mockClear()

      await vi.advanceTimersByTimeAsync(POLL_MS * 3)

      expect(authMock.refreshAccount).not.toHaveBeenCalled()
      expect(wrapper.find('[data-testid="account-waiting"]').exists()).toBe(false)
    })

    it("removes the same online and offline listeners it added on unmount", async () => {
      const addSpy = vi.spyOn(window, "addEventListener")
      const removeSpy = vi.spyOn(window, "removeEventListener")
      const wrapper = mountView()

      wrapper.unmount()
      mountedWrapper = null

      for (const eventName of ["online", "offline"]) {
        const added = addSpy.mock.calls.filter(([name]) => name === eventName).map(([, fn]) => fn)
        const removed = removeSpy.mock.calls
          .filter(([name]) => name === eventName)
          .map(([, fn]) => fn)
        expect(added.length).toBeGreaterThan(0)
        for (const listener of added) expect(removed).toContain(listener)
      }
      addSpy.mockRestore()
      removeSpy.mockRestore()
    })
  })

  it("keeps polling when refreshAccount rejects", async () => {
    authMock.refreshAccount.mockRejectedValue(new Error("boom"))
    mountView()

    await vi.advanceTimersByTimeAsync(POLL_MS * 2)

    expect(authMock.refreshAccount).toHaveBeenCalledTimes(3)
  })
})

describe("AccountView sign-out (US8)", () => {
  it("signs out directly from account-signout in the email state", async () => {
    authMock.status.value = "email"
    authMock.account.value = emailAccount
    const wrapper = mountView()

    await wrapper.get('[data-testid="account-signout"]').trigger("click")
    await flushPromises()

    expect(authMock.signOut).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
  })

  it("renders no account-signout for a guest, whose actions are upgrade, sign in and delete", () => {
    authMock.status.value = "guest"
    authMock.account.value = guestAccount
    const wrapper = mountView()

    expect(wrapper.find('[data-testid="account-signout"]').exists()).toBe(false)
    const actionIds = wrapper
      .findAll("button")
      .map((button) => button.attributes("data-testid") ?? "")
      // The replay button (feature 044) shows in a DEV build at every step and is not a sign-in action.
      .filter(
        (id) =>
          id.startsWith("account-") && id !== "account-close" && id !== "account-replay-tutorial"
      )
    expect([...actionIds].sort()).toEqual(["account-delete", "account-signin", "account-upgrade"])
  })

  it("renders no account-signout in the unknown state", () => {
    authMock.status.value = "unknown"
    const wrapper = mountView()

    expect(wrapper.find('[data-testid="account-signout"]').exists()).toBe(false)
  })

  it("renders no account-signout without an account", () => {
    const wrapper = mountView()

    expect(wrapper.find('[data-testid="account-signout"]').exists()).toBe(false)
  })

  it("disables account-signout while it runs", () => {
    authMock.status.value = "email"
    authMock.account.value = emailAccount
    authMock.busy.value = "signOut"
    const wrapper = mountView()

    expect(wrapper.get('[data-testid="account-signout"]').attributes("disabled")).toBeDefined()
  })
})

const DELETE_MESSAGE =
  "Permanently delete your account? All your progress is deleted and you start again as a new guest."

describe("AccountView delete account (US9)", () => {
  const openDialog = async (wrapper: VueWrapper) => {
    await wrapper.get('[data-testid="account-delete"]').trigger("click")
    await flushPromises()
  }

  it("opens the confirm dialog with the delete message", async () => {
    authMock.status.value = "guest"
    authMock.account.value = guestAccount
    const wrapper = mountView()

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    await openDialog(wrapper)

    expect(wrapper.get('[data-testid="confirm-dialog"]').text()).toContain(DELETE_MESSAGE)
    expect(wrapper.get('[data-testid="confirm-accept"]').text()).toBe("Delete")
    expect(authMock.deleteAccount).not.toHaveBeenCalled()
  })

  it("shows no password field for a guest and deletes without one", async () => {
    authMock.status.value = "guest"
    authMock.account.value = guestAccount
    const wrapper = mountView()
    await openDialog(wrapper)

    expect(wrapper.find('[data-testid="delete-password"]').exists()).toBe(false)
    await wrapper.get('[data-testid="confirm-accept"]').trigger("click")
    await flushPromises()

    expect(authMock.deleteAccount).toHaveBeenCalledTimes(1)
    expect(authMock.deleteAccount).toHaveBeenCalledWith(undefined)
  })

  it("shows a required password field for an email account", async () => {
    authMock.status.value = "email"
    authMock.account.value = emailAccount
    const wrapper = mountView()
    await openDialog(wrapper)

    const field = wrapper.get('[data-testid="delete-password"]')
    expect(field.attributes("type")).toBe("password")
    expect(wrapper.get('[data-testid="confirm-accept"]').attributes("disabled")).toBeDefined()
    await wrapper.get('[data-testid="confirm-accept"]').trigger("click")
    expect(authMock.deleteAccount).not.toHaveBeenCalled()

    await field.setValue("password1")
    expect(wrapper.get('[data-testid="confirm-accept"]').attributes("disabled")).toBeUndefined()
    await wrapper.get('[data-testid="confirm-accept"]').trigger("click")
    await flushPromises()

    expect(authMock.deleteAccount).toHaveBeenCalledWith("password1")
  })

  it("renders account-delete disabled in the unknown state and enables it once the account loads", async () => {
    authMock.status.value = "unknown"
    const wrapper = mountView()

    const button = wrapper.get('[data-testid="account-delete"]')
    expect(button.attributes("disabled")).toBeDefined()
    await button.trigger("click")
    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)

    authMock.account.value = emailAccount
    authMock.status.value = "email"
    await flushPromises()

    expect(wrapper.get('[data-testid="account-delete"]').attributes("disabled")).toBeUndefined()
  })

  it("renders account-delete for an email account and not without an account", () => {
    authMock.status.value = "email"
    authMock.account.value = emailAccount
    expect(mountView().find('[data-testid="account-delete"]').exists()).toBe(true)
    mountedWrapper?.unmount()

    resetAuthMock()
    expect(mountView().find('[data-testid="account-delete"]').exists()).toBe(false)
  })

  it("Cancel closes the dialog and changes nothing", async () => {
    authMock.status.value = "email"
    authMock.account.value = emailAccount
    const wrapper = mountView()
    await openDialog(wrapper)
    await wrapper.get('[data-testid="delete-password"]').setValue("password1")

    await wrapper.get('[data-testid="confirm-cancel"]').trigger("click")

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    expect(authMock.deleteAccount).not.toHaveBeenCalled()
    expect(authMock.status.value).toBe("email")
    // Reopening starts with an empty password.
    await openDialog(wrapper)
    expect((wrapper.get('[data-testid="delete-password"]').element as HTMLInputElement).value).toBe(
      ""
    )
  })

  it("shows the no-account state after a successful delete", async () => {
    authMock.status.value = "email"
    authMock.account.value = emailAccount
    authMock.deleteAccount.mockImplementation(async () => {
      authMock.status.value = "none"
      authMock.account.value = null
      return true
    })
    const wrapper = mountView()
    await openDialog(wrapper)
    await wrapper.get('[data-testid="delete-password"]').setValue("password1")
    await wrapper.get('[data-testid="confirm-accept"]').trigger("click")
    await flushPromises()

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="account-notice"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="account-delete"]').exists()).toBe(false)
  })

  it("keeps the dialog open and shows the error once when the password is wrong", async () => {
    authMock.status.value = "email"
    authMock.account.value = emailAccount
    authMock.deleteAccount.mockImplementation(async () => {
      authMock.lastError.value = "INVALID_CREDENTIALS"
      return false
    })
    const wrapper = mountView()
    await openDialog(wrapper)
    await wrapper.get('[data-testid="delete-password"]').setValue("wrong-password")
    await wrapper.get('[data-testid="confirm-accept"]').trigger("click")
    await flushPromises()

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-testid="auth-error"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="auth-error"]').text()).toBe("The password is incorrect.")
  })

  it("closes the dialog when the session ends while it is open", async () => {
    authMock.status.value = "email"
    authMock.account.value = emailAccount
    const wrapper = mountView()
    await openDialog(wrapper)

    authMock.status.value = "none"
    authMock.account.value = null
    await flushPromises()

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
  })

  it("disables the Delete button while the delete runs", async () => {
    authMock.status.value = "guest"
    authMock.account.value = guestAccount
    const wrapper = mountView()
    await openDialog(wrapper)
    authMock.busy.value = "delete"
    await flushPromises()

    expect(wrapper.get('[data-testid="confirm-accept"]').attributes("disabled")).toBeDefined()
    expect(wrapper.get('[data-testid="confirm-cancel"]').attributes("disabled")).toBeDefined()
  })

  it("limits the password field to the maximum password length", async () => {
    authMock.status.value = "email"
    authMock.account.value = emailAccount
    const wrapper = mountView()
    await openDialog(wrapper)

    expect(wrapper.get('[data-testid="delete-password"]').attributes("maxlength")).toBe("128")
  })
})

// Feature 024 T008 (contracts/admin-ui.md "Entry"): the "Admin panel" button.
describe("AccountView admin entry", () => {
  const signInAs = (account: AccountDto): void => {
    authMock.status.value = account.kind
    authMock.account.value = account
  }

  it("asks the server for the admin status on mount when a session exists", async () => {
    signInAs(emailAccount)
    mountView()
    await flushPromises()

    expect(adminApi.getAdminStatus).toHaveBeenCalledTimes(1)
  })

  it("asks nothing without a session", async () => {
    authMock.status.value = "none"
    mountView()
    await flushPromises()

    expect(adminApi.getAdminStatus).not.toHaveBeenCalled()
  })

  it("asks nothing while the device is offline", async () => {
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    try {
      signInAs(emailAccount)
      mountView()
      await flushPromises()

      expect(adminApi.getAdminStatus).not.toHaveBeenCalled()
    } finally {
      onLine.mockRestore()
    }
  })

  it("shows no admin entry for a normal account", async () => {
    signInAs(emailAccount)
    const wrapper = mountView()
    await flushPromises()

    expect(wrapper.find('[data-testid="admin-entry"]').exists()).toBe(false)
  })

  it("shows no admin entry when the status call fails", async () => {
    vi.mocked(adminApi.getAdminStatus).mockResolvedValue({
      ok: false,
      error: { kind: "unreachable" },
    })
    signInAs(emailAccount)
    const wrapper = mountView()
    await flushPromises()

    expect(wrapper.find('[data-testid="admin-entry"]').exists()).toBe(false)
  })

  it("shows the 'Admin panel' button to an admin", async () => {
    vi.mocked(adminApi.getAdminStatus).mockResolvedValue({ ok: true, data: { isAdmin: true } })
    signInAs(emailAccount)
    const wrapper = mountView()
    await flushPromises()

    expect(wrapper.get('[data-testid="admin-entry"]').text()).toBe("Admin panel")
  })

  it("closes the Account screen and opens the panel when the button is tapped", async () => {
    vi.mocked(adminApi.getAdminStatus).mockResolvedValue({ ok: true, data: { isAdmin: true } })
    signInAs(emailAccount)
    authMock.accountViewOpen.value = true
    const wrapper = mountView()
    await flushPromises()

    await wrapper.get('[data-testid="admin-entry"]').trigger("click")

    expect(authMock.closeAccountView).toHaveBeenCalledTimes(1)
    expect(authMock.accountViewOpen.value).toBe(false)
    expect(useAdmin().adminViewOpen.value).toBe(true)
  })
})

// Feature 044 T014 (research R13; contracts/tutorial-ui.md U7; FR-032, FR-033, FR-044)
describe("AccountView replay tutorial", () => {
  const REPLAY = '[data-testid="account-replay-tutorial"]'

  const applyStep = (step: TutorialStep, overrides: PlayerStateOverrides = {}): void => {
    applyServerState(buildPlayerStateDto({ tutorialStep: step, ...overrides }))
  }

  beforeEach(() => {
    sendActionMock.mockReset()
    authMock.status.value = "guest"
    authMock.account.value = guestAccount
  })

  afterEach(async () => {
    clearState()
    vi.unstubAllEnvs()
    await flushPromises()
  })

  it("shows the button at finished", () => {
    vi.stubEnv("DEV", false)
    applyStep("finished")
    expect(mountView().find(REPLAY).exists()).toBe(true)
    expect(mountedWrapper?.get(REPLAY).text()).toBe("Replay tutorial")
  })

  it.each(["notStarted", "tourDone", "battleStarted"] as const)(
    "hides the button at %s when not a DEV build",
    (step) => {
      vi.stubEnv("DEV", false)
      applyStep(step)
      expect(mountView().find(REPLAY).exists()).toBe(false)
    }
  )

  it.each(["notStarted", "tourDone", "battleStarted", "finished"] as const)(
    "shows the button at %s in a DEV build",
    (step) => {
      vi.stubEnv("DEV", true)
      applyStep(step)
      expect(mountView().find(REPLAY).exists()).toBe(true)
    }
  )

  it("sends one restart; on success the account view closes, Battle shows and the tour starts", async () => {
    vi.stubEnv("DEV", false)
    applyStep("finished")
    useRunSession().setActiveTab("character")
    authMock.accountViewOpen.value = true
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({ tutorialStep: "notStarted" }),
        result: { kind: "ok" },
      },
    })
    const wrapper = mountView()

    await wrapper.get(REPLAY).trigger("click")
    await flushPromises()

    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(sendActionMock.mock.calls[0][1]).toEqual({ type: "tutorial", event: "restart" })
    expect(authMock.closeAccountView).toHaveBeenCalled()
    expect(useRunSession().activeTab.value).toBe("battle")
    expect(useTutorial().shown.value).toBe(true)
    expect(useTutorial().line.value?.id).toBe("welcome-1")
  })

  it("keeps the screen open, shows the message and starts nothing when the request fails", async () => {
    vi.stubEnv("DEV", false)
    applyStep("finished")
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 500, body: { code: "INTERNAL", message: "raw" } },
    })
    const wrapper = mountView()

    await wrapper.get(REPLAY).trigger("click")
    await flushPromises()

    expect(authMock.closeAccountView).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="account-view"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="account-replay-notice"]').attributes("role")).toBe("alert")
    expect(wrapper.get('[data-testid="account-replay-notice"]').text().length).toBeGreaterThan(0)
    expect(useTutorial().phase.value).toBe("none")
  })

  it("is disabled while the request is on its way", async () => {
    vi.stubEnv("DEV", false)
    applyStep("finished")
    let answer: (value: unknown) => void = () => undefined
    sendActionMock.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve
      })
    )
    const wrapper = mountView()

    await wrapper.get(REPLAY).trigger("click")
    await flushPromises()
    expect(wrapper.get(REPLAY).attributes("disabled")).toBeDefined()

    // Let the request end, so the shared flag is clear for the next test.
    answer({
      ok: false,
      error: { kind: "api", status: 500, body: { code: "INTERNAL", message: "raw" } },
    })
    await flushPromises()
    expect(useTutorial().replaying.value).toBe(false)
  })

  // Revision 1, T028 (contracts/tutorial-ui.md U7a, FR-065): Replay makes the side tours due again.
  it("clears the local tour state on success, so a tour finished on this device is due again", async () => {
    vi.stubEnv("DEV", false)
    const point = {
      heroProgression: { warrior: { xp: 0, level: 2, passivePoints: 1, highestClearedStage: 0 } },
      selectedHeroId: "warrior",
    }
    const refusal = {
      ok: false,
      error: { kind: "api", status: 500, body: { code: "INTERNAL", message: "raw" } },
    }
    sendActionMock.mockImplementation(async (_requestId: string, action: { event?: string }) =>
      action.event === "restart"
        ? {
            ok: true,
            data: {
              state: buildPlayerStateDto({
                ...point,
                tutorialStep: "notStarted",
                tutorialToursDone: [],
              }),
              result: { kind: "ok" },
            },
          }
        : refusal
    )
    applyStep("finished", { ...point, tutorialToursDone: [] })
    // A lobby visit opens the Skills tour; it is skipped and its save is refused: done locally only.
    beginLobbyVisit()
    await flushPromises()
    expect(useTutorial().phase.value).toBe("skillsTour")
    useTutorial().confirmSkip()
    await flushPromises()
    expect(useTutorial().pendingTourSaves.value).toEqual(["skills"])
    endLobbyVisit()
    beginLobbyVisit()
    await flushPromises()
    expect(useTutorial().phase.value).toBe("none")
    endLobbyVisit()

    const wrapper = mountView()
    await wrapper.get(REPLAY).trigger("click")
    await flushPromises()
    expect(useTutorial().pendingTourSaves.value).toEqual([])
    // The replayed first tutorial is skipped; at the next visit the Skills tour is due again.
    useTutorial().confirmSkip()
    await flushPromises()
    beginLobbyVisit()
    await flushPromises()

    expect(useTutorial().phase.value).toBe("skillsTour")
    endLobbyVisit()
  })

  it("is disabled while the lobby is view-only", () => {
    expect(useTutorial().replaying.value).toBe(false)
    vi.stubEnv("DEV", false)
    applyStep("finished", {
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
    expect(mountView().get(REPLAY).attributes("disabled")).toBeDefined()
  })
})
