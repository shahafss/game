import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { defineComponent, h, nextTick } from "vue"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { Preferences } from "@capacitor/preferences"
import { authMock, resetAuthMock } from "../../helpers/authStateMock"
import { clearState, useGameState } from "@/composables/useGameState"
import { useConnection } from "@/composables/useConnection"
import { buildPlayerStateDto } from "../../helpers/playerStateFixture"
import { useTutorial } from "@/composables/useTutorial"

const getPlayerStateMock = vi.hoisted(() => vi.fn())
const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ getPlayerState: getPlayerStateMock, sendAction: sendActionMock }))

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
  GuestReminder: defineComponent({ name: "GuestReminderStub", setup: () => () => null }),
}))

import App from "@/App"
import { useRunSession } from "@/composables/useRunSession"

// Feature 007 T049 (Story 6, FR-027): the fresh-start notice sits above the lobby, and the old
// data never reaches the server.

const SAVE_KEY = "gem-survivor.save.v1"
const HERO_KEY = "gem-survivor.hero"
const LEGACY_MARKER = "legacy-gold-777"

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  resetAuthMock()
  useRunSession().endRun()
  useConnection().reportResult({ ok: true, data: {} })
  getPlayerStateMock.mockReset()
  getPlayerStateMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto({ gold: 12 }) })
  sendActionMock.mockReset()
  clearState()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  useRunSession().endRun()
  vi.restoreAllMocks()
})

const getRaw = async (key: string) => (await Preferences.get({ key })).value

describe("App fresh-start notice", () => {
  it("shows the notice above the lobby when the legacy save exists", async () => {
    await Preferences.set({ key: SAVE_KEY, value: JSON.stringify({ gold: LEGACY_MARKER }) })
    authMock.status.value = "guest"
    mountedWrapper = mount(App)
    await flushPromises()

    expect(mountedWrapper.find('[data-testid="navigation-shell"]').exists()).toBe(true)
    expect(mountedWrapper.find('[data-testid="fresh-start-notice"]').exists()).toBe(true)
  })

  it("shows no notice without a legacy save", async () => {
    authMock.status.value = "guest"
    mountedWrapper = mount(App)
    await flushPromises()

    expect(mountedWrapper.find('[data-testid="fresh-start-notice"]').exists()).toBe(false)
  })

  it("waits for the lobby: not over the connection gate or a run", async () => {
    await Preferences.set({ key: SAVE_KEY, value: "{}" })
    authMock.status.value = "none"
    mountedWrapper = mount(App)
    await flushPromises()
    expect(mountedWrapper.find('[data-testid="fresh-start-notice"]').exists()).toBe(false)

    authMock.status.value = "guest"
    authMock.ready.value = false
    await nextTick()
    authMock.ready.value = true
    await flushPromises()
    expect(mountedWrapper.find('[data-testid="fresh-start-notice"]').exists()).toBe(true)

    useRunSession().startRun()
    await flushPromises()
    expect(mountedWrapper.find('[data-testid="fresh-start-notice"]').exists()).toBe(false)
  })

  it("deletes the old hero key at launch even when there is no notice", async () => {
    await Preferences.set({ key: HERO_KEY, value: "hero-1" })
    authMock.status.value = "guest"
    mountedWrapper = mount(App)
    await flushPromises()

    expect(await getRaw(HERO_KEY)).toBeNull()
  })

  it("never sends the legacy data to the server, and dismissing removes it", async () => {
    await Preferences.set({ key: SAVE_KEY, value: JSON.stringify({ gold: LEGACY_MARKER }) })
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const xhrOpenSpy = vi.spyOn(XMLHttpRequest.prototype, "open")
    const xhrSendSpy = vi.spyOn(XMLHttpRequest.prototype, "send")
    authMock.status.value = "guest"
    mountedWrapper = mount(App)
    await flushPromises()

    expect(useGameState().state.gold).toBe(12)
    expect(await getRaw(SAVE_KEY)).toContain(LEGACY_MARKER)

    await mountedWrapper.get('[data-testid="fresh-start-dismiss"]').trigger("click")
    await flushPromises()
    await nextTick()

    expect(
      JSON.stringify([...getPlayerStateMock.mock.calls, ...sendActionMock.mock.calls])
    ).not.toContain(LEGACY_MARKER)
    const transportCalls = [
      ...fetchSpy.mock.calls,
      ...xhrOpenSpy.mock.calls,
      ...xhrSendSpy.mock.calls,
    ].map((call) => String(call.map((argument) => String(argument))))
    expect(transportCalls.join("|")).not.toContain(LEGACY_MARKER)
    expect(useGameState().state.gold).toBe(12)
    expect(await getRaw(SAVE_KEY)).toBeNull()
    expect(mountedWrapper.find('[data-testid="fresh-start-notice"]').exists()).toBe(false)
  })
})

// Feature 044 T012 (research R9): for a new account the guide waits for the notice in the real app.
describe("App fresh-start notice and the tutorial guide", () => {
  it("hides the guide while the notice shows and shows it after the dismiss", async () => {
    getPlayerStateMock.mockResolvedValue({
      ok: true,
      data: buildPlayerStateDto({ tutorialStep: "notStarted" }),
    })
    await Preferences.set({ key: SAVE_KEY, value: "{}" })
    authMock.status.value = "guest"
    mountedWrapper = mount(App)
    await flushPromises()

    expect(mountedWrapper.find('[data-testid="fresh-start-notice"]').exists()).toBe(true)
    expect(useTutorial().shown.value).toBe(false)

    await mountedWrapper.get('[data-testid="fresh-start-dismiss"]').trigger("click")
    await flushPromises()
    expect(useTutorial().shown.value).toBe(true)
  })
})
