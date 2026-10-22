import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { authMock, resetAuthMock } from "../../helpers/authStateMock"

vi.mock("@/composables/useAuth", async () =>
  (await import("../../helpers/authStateMock")).authModuleMock()
)

import { SessionEndedScreen } from "@/components/meta/SessionEndedScreen"

// Feature 007 T045 (FR-019, research R11, contracts/client-state.md): an email session ended, so
// the player chooses between signing in again and a new guest; nothing is created automatically.

let wrapper: VueWrapper | null = null
const mountScreen = (): VueWrapper => {
  wrapper = mount(SessionEndedScreen)
  return wrapper
}

beforeEach(() => {
  resetAuthMock()
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

describe("SessionEndedScreen", () => {
  it("offers 'Sign in again' and 'Continue as a new guest'", () => {
    authMock.endedReason.value = "expired"
    const screen = mountScreen()

    expect(screen.find('[data-testid="session-ended"]').exists()).toBe(true)
    expect(screen.get('[data-testid="session-ended-signin"]').text()).toBe("Sign in again")
    expect(screen.get('[data-testid="session-ended-guest"]').text()).toBe("Continue as a new guest")
  })

  it("says the session expired when that is why it ended, and that the player was signed out otherwise", () => {
    authMock.endedReason.value = "expired"
    const expired = mountScreen()
    expect(expired.get('[data-testid="session-ended"]').text()).toContain(
      "Your session expired. Sign in again."
    )
    expired.unmount()

    authMock.endedReason.value = "invalid"
    const signedOut = mountScreen()
    expect(signedOut.get('[data-testid="session-ended"]').text()).toContain(
      "You've been signed out. Sign in again."
    )
  })

  it("'Continue as a new guest' creates a guest through continueAsGuest", async () => {
    const screen = mountScreen()

    await screen.get('[data-testid="session-ended-guest"]').trigger("click")

    expect(authMock.continueAsGuest).toHaveBeenCalledTimes(1)
  })

  it("disables 'Continue as a new guest' and says so while the guest is being created", () => {
    authMock.busy.value = "guest"
    const screen = mountScreen()

    const button = screen.get('[data-testid="session-ended-guest"]')
    expect(button.attributes("disabled")).toBeDefined()
    expect(button.text()).toContain("Creating guest")
  })

  it("'Sign in again' shows the sign-in form, which submits through signIn with the raw values", async () => {
    const screen = mountScreen()
    expect(screen.find('[data-testid="auth-email"]').exists()).toBe(false)

    await screen.get('[data-testid="session-ended-signin"]').trigger("click")
    await screen.get('[data-testid="auth-email"]').setValue("Player@Mail.com")
    await screen.get('[data-testid="auth-password"]').setValue("password1")
    await screen.get('[data-testid="auth-submit"]').trigger("click")
    await flushPromises()

    expect(authMock.signIn).toHaveBeenCalledTimes(1)
    expect(authMock.signIn).toHaveBeenCalledWith("Player@Mail.com", "password1")
  })

  it("does not show the guest warning on sign-in: there is no account to leave", async () => {
    const screen = mountScreen()
    await screen.get('[data-testid="session-ended-signin"]').trigger("click")
    await screen.get('[data-testid="auth-email"]').setValue("player@mail.com")
    await screen.get('[data-testid="auth-password"]').setValue("password1")
    await screen.get('[data-testid="auth-submit"]').trigger("click")
    await flushPromises()

    expect(screen.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
  })

  it("keeps the form open with the mapped error when the sign-in fails, and Back returns to the choice", async () => {
    authMock.signIn.mockImplementation(async () => {
      authMock.lastError.value = "INVALID_CREDENTIALS"
      return false
    })
    const screen = mountScreen()
    await screen.get('[data-testid="session-ended-signin"]').trigger("click")
    await screen.get('[data-testid="auth-email"]').setValue("player@mail.com")
    await screen.get('[data-testid="auth-password"]').setValue("password1")
    await screen.get('[data-testid="auth-submit"]').trigger("click")
    await flushPromises()

    expect(screen.find('[data-testid="auth-email"]').exists()).toBe(true)
    expect(screen.get('[data-testid="auth-error"]').text()).toBe("Email or password is incorrect.")

    await screen.get('[data-testid="auth-cancel"]').trigger("click")

    expect(screen.find('[data-testid="auth-email"]').exists()).toBe(false)
    expect(screen.find('[data-testid="session-ended-guest"]').exists()).toBe(true)
  })

  it("shows the error when creating the guest fails", () => {
    authMock.lastError.value = "unreachable"
    const screen = mountScreen()

    expect(screen.get('[data-testid="auth-error"]').text()).toBe(
      "Can't reach the server right now. Try again later."
    )
  })

  describe("guest variant (FR-021)", () => {
    it("says the guest can't be restored and offers only 'Continue as a new guest'", () => {
      authMock.endedReason.value = "guest"
      const screen = mountScreen()

      expect(screen.get('[data-testid="session-ended"]').text()).toContain(
        "This guest account can't be restored. Its progress is lost."
      )
      expect(screen.find('[data-testid="session-ended-signin"]').exists()).toBe(false)
      expect(screen.findAll("button")).toHaveLength(1)
      expect(screen.get('[data-testid="session-ended-guest"]').text()).toBe(
        "Continue as a new guest"
      )
    })

    it("'Continue as a new guest' goes through continueAsGuest", async () => {
      authMock.endedReason.value = "guest"
      const screen = mountScreen()

      await screen.get('[data-testid="session-ended-guest"]').trigger("click")

      expect(authMock.continueAsGuest).toHaveBeenCalledTimes(1)
    })
  })
})
