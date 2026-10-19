import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { defineComponent, nextTick } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { resetAuthMock } from "../../helpers/authStateMock"
import { clearState } from "@/composables/useGameState"
import { buildPlayerStateDto } from "../../helpers/playerStateFixture"
import { phaserBridge } from "@/game/PhaserBridge"
import type * as RunSyncModuleNamespace from "@/composables/useRunSync"

// Feature 007 T040: App installs the run sync (and the loadout push) once, and removes both on
// unmount, so no run:* event is ever handled twice and nothing grants locally.

const getPlayerStateMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ getPlayerState: getPlayerStateMock, sendAction: vi.fn() }))

vi.mock("@/composables/useAuth", async () =>
  (await import("../../helpers/authStateMock")).authModuleMock()
)
vi.mock("@/components/game/Battlefield", () => ({
  Battlefield: defineComponent({ name: "BattlefieldStub", setup: () => () => null }),
}))
vi.mock("@/components/meta/NavigationShell", () => ({
  NavigationShell: defineComponent({ name: "NavigationShellStub", setup: () => () => null }),
}))

type RunSyncModule = typeof RunSyncModuleNamespace

const spies = vi.hoisted(() => ({ install: vi.fn(), dispose: vi.fn() }))
const lobbyRefreshSpies = vi.hoisted(() => ({ install: vi.fn(), dispose: vi.fn() }))
vi.mock("@/composables/useLobbyRefresh", () => ({
  refreshLobby: vi.fn(),
  installLobbyRefresh: () => {
    lobbyRefreshSpies.install()
    return lobbyRefreshSpies.dispose
  },
}))
vi.mock("@/composables/useRunSync", async (importOriginal) => {
  const actual = await importOriginal<RunSyncModule>()
  return {
    ...actual,
    installRunSync: () => {
      spies.install()
      const disposeActual = actual.installRunSync()
      return () => {
        spies.dispose()
        disposeActual()
      }
    },
  }
})

import App from "@/App"
import { useRunSession } from "@/composables/useRunSession"

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  resetAuthMock()
  useRunSession().endRun()
  spies.install.mockClear()
  spies.dispose.mockClear()
  lobbyRefreshSpies.install.mockClear()
  lobbyRefreshSpies.dispose.mockClear()
  getPlayerStateMock.mockReset()
  getPlayerStateMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto() })
  clearState()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

describe("App run sync", () => {
  it("installs the run sync once on mount and removes it on unmount", () => {
    mountedWrapper = mount(App)

    expect(spies.install).toHaveBeenCalledTimes(1)
    expect(spies.dispose).not.toHaveBeenCalled()

    mountedWrapper.unmount()
    mountedWrapper = null

    expect(spies.dispose).toHaveBeenCalledTimes(1)
  })

  it("installs the lobby refresh once on mount and removes it on unmount (Story 5)", () => {
    mountedWrapper = mount(App)

    expect(lobbyRefreshSpies.install).toHaveBeenCalledTimes(1)
    expect(lobbyRefreshSpies.dispose).not.toHaveBeenCalled()

    mountedWrapper.unmount()
    mountedWrapper = null

    expect(lobbyRefreshSpies.dispose).toHaveBeenCalledTimes(1)
  })

  it("keeps pushing the loadout to Phaser while mounted", () => {
    const loadoutSpy = vi.fn()
    phaserBridge.on("cmd:sync-loadout", loadoutSpy)

    mountedWrapper = mount(App)

    expect(loadoutSpy).toHaveBeenCalled()
  })

  it("shows the reconnecting overlay only during a run", async () => {
    mountedWrapper = mount(App)

    useRunSession().setConnectionLost(true)
    await nextTick()
    expect(mountedWrapper.find('[data-testid="reconnecting-overlay"]').exists()).toBe(false)

    useRunSession().startRun()
    useRunSession().setConnectionLost(true)
    await nextTick()
    expect(mountedWrapper.find('[data-testid="reconnecting-overlay"]').exists()).toBe(true)
  })
})
