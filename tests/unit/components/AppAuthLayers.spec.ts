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

// Feature 024 T008: the Account screen and the admin panel call the admin API.
vi.mock("@/api/admin", () => ({
  getAdminStatus: vi.fn(async () => ({ ok: true, data: { isAdmin: true } })),
  findPlayer: vi.fn(),
  getAdminHistory: vi.fn(),
}))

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

vi.mock("@/components/meta/GuestReminder", () => ({
  GuestReminder: defineComponent({
    name: "GuestReminderStub",
    setup: () => () => h("div", { "data-testid": "guest-reminder-stub" }),
  }),
}))

import App from "@/App"
import { resetAdmin, useAdmin } from "@/composables/useAdmin"
import { useRunSession } from "@/composables/useRunSession"

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  resetAuthMock()
  useRunSession().endRun()
  resetAdmin()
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
    authMock.status.value = "guest"
    authMock.ready.value = false
    mountedWrapper = mount(App)

    expect(mountedWrapper.find('[data-testid="navigation-shell"]').exists()).toBe(false)

    authMock.ready.value = true
    await flushPromises()

    expect(mountedWrapper.find('[data-testid="navigation-shell"]').exists()).toBe(true)
  })

  // Feature 007 T045 (FR-019): no welcome screen; the game creates a guest by itself.
  it("renders no welcome screen, whatever the account state", async () => {
    mountedWrapper = mount(App)
    await flushPromises()

    expect(mountedWrapper.find('[data-testid="welcome-screen"]').exists()).toBe(false)
  })

  it("keeps the connection gate (loading) up while there is no account yet, never the empty lobby", async () => {
    authMock.status.value = "none"
    mountedWrapper = mount(App)
    await flushPromises()

    expect(mountedWrapper.get('[data-testid="connection-required"]').text()).toContain("Loading")
    expect(mountedWrapper.find('[data-testid="navigation-shell"]').exists()).toBe(false)
  })

  it("shows the guest-limit gate when automatic guest creation was refused with a 429", async () => {
    authMock.status.value = "none"
    authMock.lastError.value = "RATE_LIMITED"
    mountedWrapper = mount(App)
    await flushPromises()

    expect(mountedWrapper.get('[data-testid="connection-required"]').text()).toContain(
      "Couldn't create your account right now."
    )
  })

  it("shows the session-ended screen, not a guest, when an email session expired", async () => {
    authMock.status.value = "none"
    authMock.endedReason.value = "expired"
    mountedWrapper = mount(App)
    await flushPromises()

    expect(mountedWrapper.find('[data-testid="session-ended"]').exists()).toBe(true)
  })

  it("shows the session-ended screen when an email session ended for another reason", async () => {
    authMock.status.value = "none"
    authMock.endedReason.value = "invalid"
    mountedWrapper = mount(App)
    await flushPromises()

    expect(mountedWrapper.find('[data-testid="session-ended"]').exists()).toBe(true)
  })

  it("does not show the session-ended screen for a signed-in player or a fresh device", async () => {
    authMock.status.value = "guest"
    mountedWrapper = mount(App)
    await flushPromises()
    expect(mountedWrapper.find('[data-testid="session-ended"]').exists()).toBe(false)

    authMock.status.value = "none"
    authMock.endedReason.value = null
    await nextTick()
    expect(mountedWrapper.find('[data-testid="session-ended"]').exists()).toBe(false)
  })

  it("shows the sign-in screen over the run when the session ended during it", async () => {
    authMock.status.value = "none"
    mountedWrapper = mount(App)
    useRunSession().startRun()
    await nextTick()
    expect(mountedWrapper.find('[data-testid="session-ended"]').exists()).toBe(false)

    useRunSession().setSessionEnded(true)
    await nextTick()

    expect(mountedWrapper.find('[data-testid="session-ended"]').exists()).toBe(true)
  })

  it("hides the sign-in screen again when the run resumes (signed back in)", async () => {
    authMock.status.value = "none"
    mountedWrapper = mount(App)
    useRunSession().startRun()
    useRunSession().setSessionEnded(true)
    await nextTick()
    expect(mountedWrapper.find('[data-testid="session-ended"]').exists()).toBe(true)

    authMock.status.value = "email"
    useRunSession().setSessionEnded(false)
    await nextTick()

    expect(mountedWrapper.find('[data-testid="session-ended"]').exists()).toBe(false)
  })

  it("mounts the guest reminder", async () => {
    authMock.status.value = "guest"
    mountedWrapper = mount(App)
    await flushPromises()

    expect(mountedWrapper.find('[data-testid="guest-reminder-stub"]').exists()).toBe(true)
  })

  it("renders the account view at the App level, outside the NavigationShell", async () => {
    mountedWrapper = mount(App)
    expect(mountedWrapper.find('[data-testid="account-view"]').exists()).toBe(false)

    authMock.accountViewOpen.value = true
    await nextTick()

    const accountView = mountedWrapper.get('[data-testid="account-view"]')
    expect(accountView.element.closest('[data-testid="navigation-shell"]')).toBeNull()
  })

  it("renders no account view during a run", async () => {
    authMock.accountViewOpen.value = true
    mountedWrapper = mount(App)
    expect(mountedWrapper.find('[data-testid="account-view"]').exists()).toBe(true)

    useRunSession().startRun()
    await nextTick()

    expect(mountedWrapper.find('[data-testid="account-view"]').exists()).toBe(false)
  })

  it("closes the account view when a run starts (FR-026)", async () => {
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

// Feature 024 T008 (contracts/admin-ui.md "Entry"): the admin panel is a layer of its own.
describe("App admin panel layer", () => {
  const openPanel = async (): Promise<void> => {
    await useAdmin().refreshStatus()
    useAdmin().openAdminView()
    await nextTick()
  }

  it("renders no admin panel until it is opened", async () => {
    mountedWrapper = mount(App)
    await flushPromises()

    expect(mountedWrapper.find('[data-testid="admin-view"]').exists()).toBe(false)
  })

  it("renders the admin panel at the App level, outside the NavigationShell", async () => {
    authMock.status.value = "email"
    mountedWrapper = mount(App)
    await flushPromises()

    await openPanel()

    const panel = mountedWrapper.get('[data-testid="admin-view"]')
    expect(panel.element.closest('[data-testid="navigation-shell"]')).toBeNull()
  })

  it("renders no admin panel during a run, and starting a run closes it", async () => {
    authMock.status.value = "email"
    mountedWrapper = mount(App)
    await flushPromises()
    await openPanel()
    expect(mountedWrapper.find('[data-testid="admin-view"]').exists()).toBe(true)

    useRunSession().startRun()
    await nextTick()

    expect(mountedWrapper.find('[data-testid="admin-view"]').exists()).toBe(false)
    expect(useAdmin().adminViewOpen.value).toBe(false)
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
    mountedWrapper = mount(App)
    await flushPromises()

    useConnection().reportResult({ ok: false, error: { kind: "unreachable" } })
    await nextTick()

    expect(mountedWrapper.find('[data-testid="connection-required"]').exists()).toBe(false)
    expect(mountedWrapper.find('[data-testid="navigation-shell"]').exists()).toBe(true)
  })
})
