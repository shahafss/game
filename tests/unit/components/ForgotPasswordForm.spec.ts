import { describe, it, expect, afterEach, beforeEach, vi } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { authMock, resetAuthMock } from "../../helpers/authStateMock"

vi.mock("@/composables/useAuth", async () =>
  (await import("../../helpers/authStateMock")).authModuleMock()
)

import { ForgotPasswordForm } from "@/components/meta/ForgotPasswordForm"

const SENT_TEXT = "If an account exists for that email, we've sent a reset link."

let mountedWrapper: VueWrapper | null = null

const mountForm = (initialEmail = "", onBack: () => void = vi.fn()): VueWrapper => {
  mountedWrapper = mount(ForgotPasswordForm, { props: { initialEmail, onBack } })
  return mountedWrapper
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

describe("ForgotPasswordForm", () => {
  it("pre-fills the email field", () => {
    const wrapper = mountForm("player@mail.com")

    expect((wrapper.get('[data-testid="auth-email"]').element as HTMLInputElement).value).toBe(
      "player@mail.com"
    )
  })

  it("shows a field error and sends nothing for an invalid email", async () => {
    const wrapper = mountForm()
    await wrapper.get('[data-testid="auth-email"]').setValue("not-an-email")

    await submit(wrapper)

    expect(wrapper.get('[data-testid="auth-field-error-email"]').text()).toBe(
      "Enter a valid email address."
    )
    expect(authMock.requestPasswordReset).not.toHaveBeenCalled()
  })

  it("sends the typed email and then shows exactly the neutral text", async () => {
    const wrapper = mountForm()
    await wrapper.get('[data-testid="auth-email"]').setValue("Player@Mail.com")

    await submit(wrapper)
    await vi.waitFor(() => expect(wrapper.find('[data-testid="forgot-sent"]').exists()).toBe(true))

    expect(authMock.requestPasswordReset).toHaveBeenCalledWith("Player@Mail.com")
    expect(wrapper.get('[data-testid="forgot-sent"]').text()).toBe(SENT_TEXT)
    expect(wrapper.find('[data-testid="auth-email"]').exists()).toBe(false)
  })

  it("shows the offline text instead of the neutral text when the request fails offline", async () => {
    authMock.requestPasswordReset.mockImplementation(async () => {
      authMock.lastError.value = "offline"
      return false
    })
    const wrapper = mountForm("player@mail.com")

    await submit(wrapper)
    await vi.waitFor(() => expect(wrapper.find('[data-testid="auth-error"]').exists()).toBe(true))

    expect(wrapper.get('[data-testid="auth-error"]').text()).toBe(
      "You're offline. Connect to the internet and try again."
    )
    expect(wrapper.find('[data-testid="forgot-sent"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain(SENT_TEXT)
  })

  it("shows the offline text right away when opened offline", () => {
    setOnline(false)

    const wrapper = mountForm()

    expect(wrapper.get('[data-testid="auth-error"]').text()).toBe(
      "You're offline. Connect to the internet and try again."
    )
  })

  it("disables the submit button while the request is in flight", () => {
    authMock.busy.value = "reset"

    const wrapper = mountForm("player@mail.com")

    expect(wrapper.get('[data-testid="auth-submit"]').attributes("disabled")).toBeDefined()
  })

  it("clears the previous error when it opens and calls onBack from the back button", async () => {
    authMock.lastError.value = "INVALID_CREDENTIALS"
    const onBack = vi.fn()

    const wrapper = mountForm("", onBack)
    await wrapper.get('[data-testid="forgot-back"]').trigger("click")

    expect(authMock.clearError).toHaveBeenCalled()
    expect(onBack).toHaveBeenCalledTimes(1)
  })
})
