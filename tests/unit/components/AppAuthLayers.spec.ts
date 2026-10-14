import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { defineComponent, h, nextTick } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { authMock, resetAuthMock } from "../../helpers/authStateMock"

vi.mock("@/composables/useAuth", async () =>
  (await import("../../helpers/authStateMock")).authModuleMock()
)
vi.mock("@/components/game/Battlefield", () => ({
  Battlefield: defineComponent({ name: "BattlefieldStub", setup: () => () => null }),
}))
vi.mock("@/components/meta/NavigationShell", () => ({
  NavigationShell: defineComponent({
    name: "NavigationShellStub",
    setup: () => () => h("div", { "data-testid": "navigation-shell" }),
  }),
}))

import App from "@/App"
import { useRunSession } from "@/composables/useRunSession"

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  resetAuthMock()
  useRunSession().endRun()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  useRunSession().endRun()
})

describe("App auth layers", () => {
  it("does not render the NavigationShell before auth is ready", async () => {
    authMock.ready.value = false
    mountedWrapper = mount(App)

    expect(mountedWrapper.find('[data-testid="navigation-shell"]').exists()).toBe(false)

    authMock.ready.value = true
    await nextTick()

    expect(mountedWrapper.find('[data-testid="navigation-shell"]').exists()).toBe(true)
  })

  it("renders the welcome screen once ready and not yet seen, and removes it after dismissal", async () => {
    mountedWrapper = mount(App)
    expect(mountedWrapper.find('[data-testid="welcome-screen"]').exists()).toBe(true)

    authMock.welcomeSeen.value = true
    await nextTick()

    expect(mountedWrapper.find('[data-testid="welcome-screen"]').exists()).toBe(false)
  })

  it("does not render the welcome screen before auth is ready", () => {
    authMock.ready.value = false
    mountedWrapper = mount(App)

    expect(mountedWrapper.find('[data-testid="welcome-screen"]').exists()).toBe(false)
  })

  it("renders the account view at the App level, outside the NavigationShell", async () => {
    authMock.welcomeSeen.value = true
    mountedWrapper = mount(App)
    expect(mountedWrapper.find('[data-testid="account-view"]').exists()).toBe(false)

    authMock.accountViewOpen.value = true
    await nextTick()

    const accountView = mountedWrapper.get('[data-testid="account-view"]')
    expect(accountView.element.closest('[data-testid="navigation-shell"]')).toBeNull()
  })

  it("renders neither the welcome screen nor the account view during a run", async () => {
    authMock.accountViewOpen.value = true
    mountedWrapper = mount(App)
    expect(mountedWrapper.find('[data-testid="welcome-screen"]').exists()).toBe(true)

    useRunSession().startRun()
    await nextTick()

    expect(mountedWrapper.find('[data-testid="welcome-screen"]').exists()).toBe(false)
    expect(mountedWrapper.find('[data-testid="account-view"]').exists()).toBe(false)
  })

  it("closes the account view when a run starts (FR-026)", async () => {
    authMock.welcomeSeen.value = true
    authMock.accountViewOpen.value = true
    mountedWrapper = mount(App)
    expect(mountedWrapper.find('[data-testid="account-view"]').exists()).toBe(true)

    useRunSession().startRun()
    await nextTick()

    expect(authMock.closeAccountView).toHaveBeenCalledTimes(1)
    expect(authMock.accountViewOpen.value).toBe(false)
    expect(mountedWrapper.find('[data-testid="account-view"]').exists()).toBe(false)
  })
})
