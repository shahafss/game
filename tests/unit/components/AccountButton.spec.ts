import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { authMock, resetAuthMock } from "../../helpers/authStateMock"
import type { AccountDto } from "@/types/api"

vi.mock("@/composables/useAuth", async () =>
  (await import("../../helpers/authStateMock")).authModuleMock()
)

import { AccountButton } from "@/components/meta/AccountButton"

const emailAccount: AccountDto = {
  id: "account-1",
  kind: "email",
  email: "player@mail.com",
  emailVerified: false,
  createdAt: "2026-10-13T10:00:00.000Z",
  hasProgress: false,
}

let mountedWrapper: VueWrapper | null = null

const mountButton = (): VueWrapper => {
  mountedWrapper = mount(AccountButton)
  return mountedWrapper
}

beforeEach(() => {
  resetAuthMock()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

describe("AccountButton", () => {
  it("shows the email initial with the unverified dot for an unverified email account", () => {
    authMock.status.value = "email"
    authMock.account.value = emailAccount
    const wrapper = mountButton()

    expect(wrapper.get('[data-testid="account-button"]').text()).toBe("P")
    expect(wrapper.find('[data-testid="account-unverified-dot"]').exists()).toBe(true)
  })

  it("shows no dot for a verified email account", () => {
    authMock.status.value = "email"
    authMock.account.value = { ...emailAccount, emailVerified: true }
    const wrapper = mountButton()

    expect(wrapper.get('[data-testid="account-button"]').text()).toBe("P")
    expect(wrapper.find('[data-testid="account-unverified-dot"]').exists()).toBe(false)
  })

  it("shows 'Guest' for a guest, without a dot", () => {
    authMock.status.value = "guest"
    authMock.account.value = { ...emailAccount, kind: "guest", email: null }
    const wrapper = mountButton()

    expect(wrapper.get('[data-testid="account-button"]').text()).toBe("Guest")
    expect(wrapper.find('[data-testid="account-unverified-dot"]').exists()).toBe(false)
  })

  it("shows the cloud-off icon with no account", () => {
    const wrapper = mountButton()

    expect(wrapper.get('[data-testid="account-button"]').text()).toBe("")
    expect(wrapper.find("svg").exists()).toBe(true)
    expect(wrapper.find('[data-testid="account-unverified-dot"]').exists()).toBe(false)
  })

  it("opens the account view when tapped", async () => {
    const wrapper = mountButton()

    await wrapper.get('[data-testid="account-button"]').trigger("click")

    expect(authMock.openAccountView).toHaveBeenCalledTimes(1)
  })
})
