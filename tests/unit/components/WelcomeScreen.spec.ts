import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { defineComponent, h, nextTick } from "vue"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { authMock, resetAuthMock } from "../../helpers/authStateMock"

vi.mock("@/composables/useAuth", async () =>
  (await import("../../helpers/authStateMock")).authModuleMock()
)

import { WelcomeScreen } from "@/components/meta/WelcomeScreen"

const CLOUD_CLAIM_PATTERN = /backed up|saved to the cloud|synced/i

// App renders the screen only while the welcome has not been seen; the host mirrors that.
const Host = defineComponent({
  name: "WelcomeHost",
  setup: () => () => (!authMock.welcomeSeen.value ? h(WelcomeScreen) : null),
})

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  resetAuthMock()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

describe("WelcomeScreen", () => {
  it("renders the title, the body text and the skip button", () => {
    mountedWrapper = mount(Host)

    expect(mountedWrapper.find('[data-testid="welcome-screen"]').exists()).toBe(true)
    expect(mountedWrapper.text()).toContain("Welcome to Gem Survivor")
    expect(mountedWrapper.text()).toContain(
      "Play right away, or use an account. Without an account, your progress stays only on this device."
    )
    expect(mountedWrapper.get('[data-testid="welcome-skip"]').text()).toBe("Play without account")
  })

  it("dismisses the welcome screen when 'Play without account' is clicked", async () => {
    mountedWrapper = mount(Host)

    await mountedWrapper.get('[data-testid="welcome-skip"]').trigger("click")
    await nextTick()

    expect(authMock.dismissWelcome).toHaveBeenCalledTimes(1)
    expect(mountedWrapper.find('[data-testid="welcome-screen"]').exists()).toBe(false)
  })

  it("never claims the progress is backed up, saved to the cloud or synced (FR-024)", () => {
    mountedWrapper = mount(Host)

    expect(mountedWrapper.text()).not.toMatch(CLOUD_CLAIM_PATTERN)
  })
})

describe("WelcomeScreen continue as guest", () => {
  it("calls continueAsGuest from welcome-guest", async () => {
    mountedWrapper = mount(Host)

    await mountedWrapper.get('[data-testid="welcome-guest"]').trigger("click")

    expect(authMock.continueAsGuest).toHaveBeenCalledTimes(1)
  })

  it("disables welcome-guest and shows progress while busy, but keeps welcome-skip enabled", async () => {
    authMock.busy.value = "guest"
    mountedWrapper = mount(Host)

    const guestButton = mountedWrapper.get('[data-testid="welcome-guest"]')
    expect(guestButton.attributes("disabled")).toBeDefined()
    expect(guestButton.text()).not.toBe("Continue as guest")
    expect(
      mountedWrapper.get('[data-testid="welcome-skip"]').attributes("disabled")
    ).toBeUndefined()
  })

  it("shows the mapped error and keeps the screen open when the guest cannot be created", async () => {
    authMock.continueAsGuest.mockImplementation(async () => {
      authMock.lastError.value = "offline"
      return false
    })
    mountedWrapper = mount(Host)

    await mountedWrapper.get('[data-testid="welcome-guest"]').trigger("click")
    await nextTick()

    expect(mountedWrapper.get('[data-testid="auth-error"]').text()).toBe(
      "You're offline. Connect to the internet and try again."
    )
    expect(mountedWrapper.find('[data-testid="welcome-screen"]').exists()).toBe(true)
  })

  it("shows no error element without an error", () => {
    mountedWrapper = mount(Host)

    expect(mountedWrapper.find('[data-testid="auth-error"]').exists()).toBe(false)
  })

  it("without a server, shows the unavailable text without calling continueAsGuest, and skip works", async () => {
    authMock.available.value = false
    mountedWrapper = mount(Host)

    expect(mountedWrapper.find('[data-testid="welcome-screen"]').exists()).toBe(true)
    await mountedWrapper.get('[data-testid="welcome-guest"]').trigger("click")
    await nextTick()

    expect(authMock.continueAsGuest).not.toHaveBeenCalled()
    expect(mountedWrapper.get('[data-testid="auth-error"]').text()).toBe(
      "Accounts aren't available in this version."
    )
    await mountedWrapper.get('[data-testid="welcome-skip"]').trigger("click")
    await nextTick()
    expect(authMock.dismissWelcome).toHaveBeenCalledTimes(1)
    expect(mountedWrapper.find('[data-testid="welcome-screen"]').exists()).toBe(false)
  })
})

describe("WelcomeScreen sign in", () => {
  const openSignIn = async () => {
    mountedWrapper = mount(Host)
    await mountedWrapper.get('[data-testid="welcome-signin"]').trigger("click")
    return mountedWrapper
  }

  it("shows the sign-in form inside the welcome screen", async () => {
    const wrapper = await openSignIn()

    const screen = wrapper.get('[data-testid="welcome-screen"]')
    expect(screen.find('[data-testid="auth-email"]').exists()).toBe(true)
    expect(screen.get('[data-testid="auth-submit"]').text()).toBe("Sign in")
    expect(wrapper.find('[data-testid="account-view"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
  })

  it("returns to the choices from the back control", async () => {
    const wrapper = await openSignIn()

    await wrapper.get('[data-testid="auth-cancel"]').trigger("click")

    expect(wrapper.find('[data-testid="auth-email"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="welcome-guest"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="welcome-signin"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="welcome-skip"]').exists()).toBe(true)
  })

  it("clears the sign-in error when going back", async () => {
    authMock.signIn.mockImplementation(async () => {
      authMock.lastError.value = "INVALID_CREDENTIALS"
      return false
    })
    const wrapper = await openSignIn()
    await wrapper.get('[data-testid="auth-email"]').setValue("player@mail.com")
    await wrapper.get('[data-testid="auth-password"]').setValue("password1")
    await wrapper.get('[data-testid="auth-submit"]').trigger("click")
    await flushPromises()

    await wrapper.get('[data-testid="auth-cancel"]').trigger("click")

    expect(authMock.clearError).toHaveBeenCalled()
    expect(wrapper.find('[data-testid="auth-error"]').exists()).toBe(false)
  })

  it("signs in and closes the welcome screen on success", async () => {
    authMock.signIn.mockImplementation(async () => {
      authMock.welcomeSeen.value = true
      return true
    })
    const wrapper = await openSignIn()

    await wrapper.get('[data-testid="auth-email"]').setValue("Player@Mail.com")
    await wrapper.get('[data-testid="auth-password"]').setValue("password1")
    await wrapper.get('[data-testid="auth-submit"]').trigger("click")
    await flushPromises()

    expect(authMock.signIn).toHaveBeenCalledWith("Player@Mail.com", "password1")
    expect(wrapper.find('[data-testid="welcome-screen"]').exists()).toBe(false)
  })

  it("keeps the form and shows the error when the sign-in fails", async () => {
    authMock.signIn.mockImplementation(async () => {
      authMock.lastError.value = "INVALID_CREDENTIALS"
      return false
    })
    const wrapper = await openSignIn()

    await wrapper.get('[data-testid="auth-email"]').setValue("player@mail.com")
    await wrapper.get('[data-testid="auth-password"]').setValue("password1")
    await wrapper.get('[data-testid="auth-submit"]').trigger("click")
    await flushPromises()

    expect(wrapper.findAll('[data-testid="auth-error"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="auth-error"]').text()).toBe("Email or password is incorrect.")
    expect(wrapper.find('[data-testid="welcome-screen"]').exists()).toBe(true)
  })

  it("without a server, shows the unavailable text and opens no form", async () => {
    authMock.available.value = false
    mountedWrapper = mount(Host)

    await mountedWrapper.get('[data-testid="welcome-signin"]').trigger("click")
    await nextTick()

    expect(mountedWrapper.find('[data-testid="auth-email"]').exists()).toBe(false)
    expect(authMock.signIn).not.toHaveBeenCalled()
    expect(mountedWrapper.get('[data-testid="auth-error"]').text()).toBe(
      "Accounts aren't available in this version."
    )
  })
})

describe("WelcomeScreen create account", () => {
  const openRegister = async () => {
    mountedWrapper = mount(Host)
    await mountedWrapper.get('[data-testid="welcome-register"]').trigger("click")
    return mountedWrapper
  }
  const fillAndSubmit = async (wrapper: VueWrapper) => {
    await wrapper.get('[data-testid="auth-email"]').setValue("Player@Mail.com")
    await wrapper.get('[data-testid="auth-password"]').setValue("password1")
    await wrapper.get('[data-testid="auth-submit"]').trigger("click")
    await flushPromises()
  }

  it("shows the register form inside the welcome screen", async () => {
    const wrapper = await openRegister()

    const screen = wrapper.get('[data-testid="welcome-screen"]')
    expect(screen.get('[data-testid="auth-submit"]').text()).toBe("Create account")
    expect(wrapper.find('[data-testid="account-view"]').exists()).toBe(false)
  })

  it("returns to the choices from the back control and clears the error", async () => {
    authMock.register.mockImplementation(async () => {
      authMock.lastError.value = "EMAIL_TAKEN"
      return false
    })
    const wrapper = await openRegister()
    await fillAndSubmit(wrapper)

    await wrapper.get('[data-testid="auth-cancel"]').trigger("click")

    expect(authMock.clearError).toHaveBeenCalled()
    expect(wrapper.find('[data-testid="auth-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="welcome-register"]').exists()).toBe(true)
  })

  it("registers and closes the welcome screen on success", async () => {
    authMock.register.mockImplementation(async () => {
      authMock.welcomeSeen.value = true
      return true
    })
    const wrapper = await openRegister()

    await fillAndSubmit(wrapper)

    expect(authMock.register).toHaveBeenCalledWith("Player@Mail.com", "password1")
    expect(wrapper.find('[data-testid="welcome-screen"]').exists()).toBe(false)
  })

  it("keeps the form and shows the taken text, and 'Sign in instead' opens the sign-in form", async () => {
    authMock.register.mockImplementation(async () => {
      authMock.lastError.value = "EMAIL_TAKEN"
      return false
    })
    const wrapper = await openRegister()

    await fillAndSubmit(wrapper)

    expect(wrapper.get('[data-testid="auth-error"]').text()).toBe(
      "That email already has an account."
    )

    await wrapper.get('[data-testid="auth-switch-signin"]').trigger("click")

    expect(wrapper.get('[data-testid="auth-submit"]').text()).toBe("Sign in")
    expect(wrapper.find('[data-testid="welcome-screen"]').exists()).toBe(true)
  })

  it("without a server, shows the unavailable text and opens no form", async () => {
    authMock.available.value = false
    mountedWrapper = mount(Host)

    await mountedWrapper.get('[data-testid="welcome-register"]').trigger("click")
    await nextTick()

    expect(mountedWrapper.find('[data-testid="auth-email"]').exists()).toBe(false)
    expect(authMock.register).not.toHaveBeenCalled()
    expect(mountedWrapper.get('[data-testid="auth-error"]').text()).toBe(
      "Accounts aren't available in this version."
    )
  })
})
