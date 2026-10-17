import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { defineComponent, h, nextTick } from "vue"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { authMock, resetAuthMock } from "../../helpers/authStateMock"
import { clearState, useGameState } from "@/composables/useGameState"
import { useConnection } from "@/composables/useConnection"
import { buildPlayerStateDto } from "../../helpers/playerStateFixture"

const getPlayerStateMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ getPlayerState: getPlayerStateMock, sendAction: vi.fn() }))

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
  useConnection().reportResult({ ok: true, data: {} })
  getPlayerStateMock.mockReset()
  getPlayerStateMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto({ gold: 12 }) })
  clearState()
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

// Feature 007 T027: after auth is ready, a signed-in launch fetches the player's state once.
describe("App initial player state", () => {
  it("fetches the state once auth is ready and a session exists", async () => {
    authMock.status.value = "guest"
    authMock.ready.value = false
    mountedWrapper = mount(App)
    expect(getPlayerStateMock).not.toHaveBeenCalled()

    authMock.ready.value = true
    await nextTick()
    await nextTick()

    expect(getPlayerStateMock).toHaveBeenCalledTimes(1)
    expect(useGameState().state.gold).toBe(12)
    expect(useGameState().isReady.value).toBe(true)
  })

  it("fetches the state at mount when auth is ready already", async () => {
    authMock.status.value = "email"
    mountedWrapper = mount(App)
    await nextTick()

    expect(getPlayerStateMock).toHaveBeenCalledTimes(1)
  })

  it("fetches nothing without a session", async () => {
    authMock.status.value = "none"
    mountedWrapper = mount(App)
    await nextTick()

    expect(getPlayerStateMock).not.toHaveBeenCalled()
  })
})

// Feature 007 T041: the connection gate stands in for the lobby until auth is ready and the
// player's state has loaded.
describe("App connection gate", () => {
  it("shows the gate until auth is ready and the state has loaded, then the lobby", async () => {
    authMock.status.value = "guest"
    authMock.welcomeSeen.value = true
    authMock.ready.value = false
    mountedWrapper = mount(App)
    expect(mountedWrapper.find('[data-testid="connection-required"]').exists()).toBe(true)
    expect(mountedWrapper.find('[data-testid="navigation-shell"]').exists()).toBe(false)

    authMock.ready.value = true
    await flushPromises()

    expect(useGameState().isReady.value).toBe(true)
    expect(mountedWrapper.find('[data-testid="connection-required"]').exists()).toBe(false)
    expect(mountedWrapper.find('[data-testid="navigation-shell"]').exists()).toBe(true)
  })

  it("keeps the gate, worded for an unreachable server, when the state cannot be fetched", async () => {
    authMock.status.value = "guest"
    authMock.welcomeSeen.value = true
    getPlayerStateMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })
    mountedWrapper = mount(App)
    await flushPromises()

    expect(mountedWrapper.get('[data-testid="connection-required"]').text()).toContain(
      "Can't reach the game server"
    )
    expect(mountedWrapper.find('[data-testid="navigation-shell"]').exists()).toBe(false)
  })

  it("does not gate the lobby when the connection drops after the state has loaded", async () => {
    authMock.status.value = "guest"
    authMock.welcomeSeen.value = true
    mountedWrapper = mount(App)
    await flushPromises()

    useConnection().reportResult({ ok: false, error: { kind: "unreachable" } })
    await nextTick()

    expect(mountedWrapper.find('[data-testid="connection-required"]').exists()).toBe(false)
    expect(mountedWrapper.find('[data-testid="navigation-shell"]').exists()).toBe(true)
  })
})
