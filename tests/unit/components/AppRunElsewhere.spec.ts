import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { defineComponent, h } from "vue"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { authMock, resetAuthMock } from "../../helpers/authStateMock"
import { clearState } from "@/composables/useGameState"
import { useConnection } from "@/composables/useConnection"
import { buildPlayerStateDto } from "../../helpers/playerStateFixture"
import { RUN_ELSEWHERE_OFFSET_VARIABLE, RUN_ELSEWHERE_TOP_INSET_VARIABLE, zIndex } from "@/styles/tokens"

const getPlayerStateMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ getPlayerState: getPlayerStateMock, sendAction: vi.fn() }))

vi.mock("@/composables/useAuth", async () =>
  (await import("../../helpers/authStateMock")).authModuleMock()
)
vi.mock("@/composables/useLobbyRefresh", () => ({
  refreshLobby: vi.fn(),
  installLobbyRefresh: () => () => undefined,
}))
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
  GuestReminder: defineComponent({ name: "GuestReminderStub", setup: () => () => null }),
}))

import App from "@/App"
import { useRunSession } from "@/composables/useRunSession"

// Feature 007 T083 run (b) (FR-014b, R17): the view-only banner is mounted once in App, above
// every lobby view, never during a run or over the connection gate.

const OFFSET_VARIABLE = RUN_ELSEWHERE_OFFSET_VARIABLE
const NOTICE = '[data-testid="run-elsewhere-notice"]'

let mountedWrapper: VueWrapper | null = null

const runElsewhereState = () =>
  buildPlayerStateDto({
    activeRunRef: { runId: "other-run", sameDevice: false, lockedItemIds: [] },
  })

const mountApp = async (stateDto = runElsewhereState()) => {
  getPlayerStateMock.mockResolvedValue({ ok: true, data: stateDto })
  authMock.status.value = "guest"
  mountedWrapper = mount(App, { attachTo: document.body })
  await flushPromises()
  return mountedWrapper
}

beforeEach(() => {
  resetAuthMock()
  useRunSession().endRun()
  useConnection().reportResult({ ok: true, data: {} })
  getPlayerStateMock.mockReset()
  clearState()
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(72)
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  useRunSession().endRun()
  vi.restoreAllMocks()
  document.documentElement.style.removeProperty(OFFSET_VARIABLE)
  document.documentElement.style.removeProperty(RUN_ELSEWHERE_TOP_INSET_VARIABLE)
})

describe("App run-elsewhere notice", () => {
  it("mounts exactly one notice, outside the navigation shell, while the run is on another device", async () => {
    const wrapper = await mountApp()

    expect(wrapper.findAll(NOTICE)).toHaveLength(1)
    const shell = wrapper.get('[data-testid="navigation-shell"]').element
    expect(shell.contains(wrapper.get(NOTICE).element)).toBe(false)
  })

  it("shows no notice without a run or for a run on this device", async () => {
    const wrapper = await mountApp(buildPlayerStateDto())
    expect(wrapper.find(NOTICE).exists()).toBe(false)
    wrapper.unmount()
    mountedWrapper = null
    clearState()

    const sameDevice = await mountApp(
      buildPlayerStateDto({
        activeRunRef: { runId: "mine", sameDevice: true, lockedItemIds: [] },
      })
    )
    expect(sameDevice.find(NOTICE).exists()).toBe(false)
  })

  it("sits above the lobby and the account screen in the layer order, below the session-ended screen", async () => {
    authMock.accountViewOpen.value = true
    const wrapper = await mountApp()

    const notice = wrapper.get(NOTICE).element
    const shell = wrapper.get('[data-testid="navigation-shell"]').element
    const account = wrapper.get('[data-testid="account-view"]').element
    expect(shell.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(account.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(zIndex.runElsewhere).toBe(43)
    expect(zIndex.runElsewhereConfirm).toBe(44)
    expect(zIndex.runElsewhere).toBeGreaterThan(zIndex.account)
    expect(zIndex.runElsewhereConfirm).toBeLessThan(zIndex.sessionEnded)
  })

  // User decision 2026-10-18 (spec.md Clarifications): on a view-only device the one-time notices
  // sit above the banner and its confirmation, so they block it while open.
  it("keeps the one-time notices above the banner and its confirmation, below the connection gate", () => {
    expect(zIndex.startNotice).toBeGreaterThan(zIndex.runElsewhereConfirm)
    expect(zIndex.startNotice).toBeLessThan(zIndex.gate)
    expect(zIndex.gate).toBeLessThan(zIndex.sessionEnded)
    expect(zIndex.sessionEnded).toBeLessThan(zIndex.toast)
  })

  it("shows no notice over the connection gate", async () => {
    getPlayerStateMock.mockResolvedValue({ ok: true, data: runElsewhereState() })
    authMock.status.value = "none"
    mountedWrapper = mount(App, { attachTo: document.body })
    await flushPromises()

    expect(mountedWrapper.find('[data-testid="connection-required"]').exists()).toBe(true)
    expect(mountedWrapper.find(NOTICE).exists()).toBe(false)
    expect(document.documentElement.style.getPropertyValue(OFFSET_VARIABLE)).toBe("")
  })

  it("is not mounted during a run", async () => {
    const wrapper = await mountApp()
    expect(wrapper.find(NOTICE).exists()).toBe(true)

    useRunSession().startRun()
    await flushPromises()

    expect(wrapper.find(NOTICE).exists()).toBe(false)
    expect(document.documentElement.style.getPropertyValue(OFFSET_VARIABLE)).toBe("")
  })

  it("keeps the account screen and its sign-out usable under the notice", async () => {
    authMock.account.value = { id: "a", email: "p@example.com", emailVerified: true } as never
    authMock.accountViewOpen.value = true
    const wrapper = await mountApp()
    authMock.status.value = "email"
    await flushPromises()

    expect(wrapper.find(NOTICE).exists()).toBe(true)
    await wrapper.get('[data-testid="account-signout"]').trigger("click")
    expect(authMock.signOut).toHaveBeenCalledTimes(1)
    await wrapper.get('[data-testid="account-close"]').trigger("click")
    expect(authMock.accountViewOpen.value).toBe(false)
  })

  it("sets the shared top offset only while the notice shows", async () => {
    getPlayerStateMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto() })
    const wrapper = await mountApp(buildPlayerStateDto())
    expect(document.documentElement.style.getPropertyValue(OFFSET_VARIABLE)).toBe("")
    wrapper.unmount()
    mountedWrapper = null
    clearState()

    const withNotice = await mountApp()
    expect(withNotice.find(NOTICE).exists()).toBe(true)
    expect(document.documentElement.style.getPropertyValue(OFFSET_VARIABLE)).toBe("72px")

    withNotice.unmount()
    mountedWrapper = null
    expect(document.documentElement.style.getPropertyValue(OFFSET_VARIABLE)).toBe("")
  })
})
