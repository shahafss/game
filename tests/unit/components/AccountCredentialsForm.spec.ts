import { describe, it, expect, afterEach, beforeEach, vi } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { authMock, resetAuthMock } from "../../helpers/authStateMock"

// The forgot-password sub-form reads useAuth; the credentials form itself never does.
vi.mock("@/composables/useAuth", async () =>
  (await import("../../helpers/authStateMock")).authModuleMock()
)

import { AccountCredentialsForm } from "@/components/meta/AccountCredentialsForm"
import type { AuthErrorKind } from "@/types/auth"

// Feature 035 T015: the "register" mode cases were removed: no caller after the unreachable
// register form was removed (feature 035).
type FormMode = "upgrade" | "signin"

let mountedWrapper: VueWrapper | null = null

interface MountOptions {
  mode?: FormMode
  busy?: boolean
  errorKind?: AuthErrorKind | null
  onSubmit?: (email: string, password: string) => Promise<boolean>
  onSwitchToSignIn?: () => void
}

const mountForm = (options: MountOptions = {}): VueWrapper => {
  mountedWrapper = mount(AccountCredentialsForm, {
    props: {
      mode: options.mode ?? "upgrade",
      busy: options.busy ?? false,
      errorKind: options.errorKind ?? null,
      onSubmit: options.onSubmit ?? vi.fn(async () => true),
      onSwitchToSignIn: options.onSwitchToSignIn ?? vi.fn(),
    },
  })
  return mountedWrapper
}

const fill = async (wrapper: VueWrapper, email: string, password: string): Promise<void> => {
  await wrapper.get('[data-testid="auth-email"]').setValue(email)
  await wrapper.get('[data-testid="auth-password"]').setValue(password)
}

const submit = (wrapper: VueWrapper) => wrapper.get('[data-testid="auth-submit"]').trigger("click")

const setOnline = (online: boolean) => vi.spyOn(navigator, "onLine", "get").mockReturnValue(online)

beforeEach(() => {
  resetAuthMock()
  setOnline(true)
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  vi.restoreAllMocks()
})

describe.each<FormMode>(["upgrade", "signin"])("AccountCredentialsForm in %s mode", (mode) => {
  it("shows field errors and does not call the action for invalid input (FR-013)", async () => {
    const onSubmit = vi.fn(async () => true)
    const wrapper = mountForm({ mode, onSubmit })

    await fill(wrapper, "not-an-email", "short")
    await submit(wrapper)

    expect(wrapper.find('[data-testid="auth-field-error-email"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="auth-field-error-password"]').exists()).toBe(true)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it("calls the action with the raw values for valid input", async () => {
    const onSubmit = vi.fn(async () => true)
    const wrapper = mountForm({ mode, onSubmit })

    await fill(wrapper, "New@Mail.com", "password1")
    await submit(wrapper)

    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenCalledWith("New@Mail.com", "password1")
    expect(wrapper.find('[data-testid="auth-field-error-email"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="auth-field-error-password"]').exists()).toBe(false)
  })

  it("disables auth-submit while busy", () => {
    const wrapper = mountForm({ mode, busy: true })

    expect(wrapper.get('[data-testid="auth-submit"]').attributes("disabled")).toBeDefined()
  })

  it("shows the offline text immediately when opened offline (spec US3 AS4)", () => {
    setOnline(false)
    const wrapper = mountForm({ mode })

    expect(wrapper.get('[data-testid="auth-error"]').text()).toBe(
      "You're offline. Connect to the internet and try again."
    )
  })

  it("shows no error when opened online", () => {
    const wrapper = mountForm({ mode })

    expect(wrapper.find('[data-testid="auth-error"]').exists()).toBe(false)
  })
})

describe("AccountCredentialsForm error handling", () => {
  it("shows the mapped text of the action error", () => {
    const wrapper = mountForm({ errorKind: "RATE_LIMITED" })

    expect(wrapper.get('[data-testid="auth-error"]').text()).toBe(
      "Too many attempts. Wait a few minutes and try again."
    )
  })

  it("offers 'Sign in instead' on EMAIL_TAKEN, which calls onSwitchToSignIn", async () => {
    const onSwitchToSignIn = vi.fn()
    const wrapper = mountForm({ errorKind: "EMAIL_TAKEN", onSwitchToSignIn })

    expect(wrapper.get('[data-testid="auth-error"]').text()).toBe(
      "That email already has an account."
    )
    const switchButton = wrapper.get('[data-testid="auth-switch-signin"]')
    expect(switchButton.text()).toBe("Sign in instead")
    await switchButton.trigger("click")

    expect(onSwitchToSignIn).toHaveBeenCalledTimes(1)
  })

  it("does not offer 'Sign in instead' for other errors", () => {
    const wrapper = mountForm({ errorKind: "unreachable" })

    expect(wrapper.find('[data-testid="auth-switch-signin"]').exists()).toBe(false)
  })
})

describe("AccountCredentialsForm forgot password", () => {
  it("opens the forgot-password form pre-filled with the typed email in signin mode", async () => {
    const wrapper = mountForm({ mode: "signin" })
    await wrapper.get('[data-testid="auth-email"]').setValue("player@mail.com")

    await wrapper.get('[data-testid="auth-forgot"]').trigger("click")

    expect(wrapper.find('[data-testid="forgot-form"]').exists()).toBe(true)
    expect((wrapper.get('[data-testid="auth-email"]').element as HTMLInputElement).value).toBe(
      "player@mail.com"
    )
    expect(wrapper.find('[data-testid="auth-password"]').exists()).toBe(false)
    expect(authMock.requestPasswordReset).not.toHaveBeenCalled()
  })

  it("returns to the sign-in fields when the forgot form goes back", async () => {
    const wrapper = mountForm({ mode: "signin" })
    await wrapper.get('[data-testid="auth-forgot"]').trigger("click")

    await wrapper.get('[data-testid="forgot-back"]').trigger("click")

    expect(wrapper.find('[data-testid="forgot-form"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="auth-password"]').exists()).toBe(true)
  })

  it.each<FormMode>(["upgrade"])("has no forgot link in %s mode", (mode) => {
    const wrapper = mountForm({ mode })

    expect(wrapper.find('[data-testid="auth-forgot"]').exists()).toBe(false)
  })
})
