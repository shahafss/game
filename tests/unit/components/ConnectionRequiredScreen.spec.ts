import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Ref } from "vue"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { authMock, resetAuthMock } from "../../helpers/authStateMock"
import { clearState, refresh, useGameState } from "@/composables/useGameState"
import { buildPlayerStateDto } from "../../helpers/playerStateFixture"
import type { ConnectionStatus } from "@/composables/useConnection"

// Feature 007 T041 (spec Story 3, FR-016, research R9): the screen shown instead of the lobby
// until auth is ready, the player state is loaded and the server can be reached.

const connectionMock = vi.hoisted(() => ({
  status: { value: "online" } as { value: string },
  retry: vi.fn(),
}))
const getPlayerStateMock = vi.hoisted(() => vi.fn())

vi.mock("@/composables/useAuth", async () =>
  (await import("../../helpers/authStateMock")).authModuleMock()
)
vi.mock("@/api/player", () => ({ getPlayerState: getPlayerStateMock, sendAction: vi.fn() }))
vi.mock("@/composables/useConnection", async () => {
  const { ref: makeRef } = await import("vue")
  connectionMock.status = makeRef<ConnectionStatus>("online")
  return {
    useConnection: () => ({
      status: connectionMock.status,
      retry: connectionMock.retry,
      reportResult: vi.fn(),
    }),
    installConnection: () => () => undefined,
  }
})

import { ConnectionRequiredScreen } from "@/components/meta/ConnectionRequiredScreen"

let wrapper: VueWrapper | null = null
const mountScreen = (): VueWrapper => {
  wrapper = mount(ConnectionRequiredScreen)
  return wrapper
}
const setStatus = (status: ConnectionStatus): void => {
  ;(connectionMock.status as Ref<string>).value = status
}

beforeEach(() => {
  resetAuthMock()
  clearState()
  setStatus("online")
  connectionMock.retry.mockReset()
  connectionMock.retry.mockResolvedValue("online")
  getPlayerStateMock.mockReset()
  getPlayerStateMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

describe("ConnectionRequiredScreen", () => {
  it("says the device is offline, with a Retry button", () => {
    setStatus("offline")
    authMock.status.value = "guest"
    const screen = mountScreen()

    expect(screen.get('[data-testid="connection-required"]').text()).toContain("You're offline")
    expect(screen.find('[data-testid="connection-retry"]').exists()).toBe(true)
  })

  it("says the server is unavailable, with different wording than offline", () => {
    authMock.status.value = "guest"
    setStatus("offline")
    const offlineText = mountScreen().text()
    wrapper?.unmount()

    setStatus("server-unreachable")
    const screen = mountScreen()

    expect(screen.text()).toContain("Can't reach the game server")
    expect(screen.text()).not.toBe(offlineText)
    expect(screen.text()).not.toContain("You're offline")
  })

  it("Retry probes the connection and then fetches the player state", async () => {
    setStatus("server-unreachable")
    authMock.status.value = "guest"
    const screen = mountScreen()

    await screen.get('[data-testid="connection-retry"]').trigger("click")
    await flushPromises()

    expect(connectionMock.retry).toHaveBeenCalledTimes(1)
    expect(getPlayerStateMock).toHaveBeenCalledTimes(1)
  })

  it("shows a loading variant without Retry while the state loads on a working connection", () => {
    authMock.status.value = "guest"
    const screen = mountScreen()

    expect(screen.get('[data-testid="connection-required"]').text()).toContain("Loading")
    expect(screen.find('[data-testid="connection-retry"]').exists()).toBe(false)
  })

  it("shows the loading variant while auth is not ready", () => {
    authMock.ready.value = false
    const screen = mountScreen()

    expect(screen.text()).toContain("Loading")
    expect(screen.find('[data-testid="connection-retry"]').exists()).toBe(false)
  })

  it("explains that this version can't connect when no server is configured, with no Retry", () => {
    authMock.available.value = false
    const screen = mountScreen()

    expect(screen.text()).toContain("This version can't connect to the game server.")
    expect(screen.find('[data-testid="connection-retry"]').exists()).toBe(false)
  })

  it("explains a guest-limit failure and Retry tries to create the guest again", async () => {
    authMock.status.value = "none"
    authMock.lastError.value = "RATE_LIMITED"
    const screen = mountScreen()

    expect(screen.text()).toContain(
      "Couldn't create your account right now. Try again in a few minutes."
    )

    await screen.get('[data-testid="connection-retry"]').trigger("click")
    await flushPromises()

    expect(authMock.continueAsGuest).toHaveBeenCalledTimes(1)
  })

  it("offers Retry once a state load has failed on a working connection, and Retry fetches again", async () => {
    authMock.status.value = "guest"
    getPlayerStateMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 500, body: { code: "INTERNAL", message: "raw" } },
    })
    await refresh()
    const screen = mountScreen()

    expect(screen.text()).toContain("Can't reach the game server")
    expect(screen.find('[data-testid="connection-retry"]').exists()).toBe(true)

    let finishFetch: (value: unknown) => void = () => undefined
    getPlayerStateMock.mockReturnValue(new Promise((resolve) => (finishFetch = resolve)))
    getPlayerStateMock.mockClear()
    await screen.get('[data-testid="connection-retry"]').trigger("click")
    await flushPromises()

    expect(getPlayerStateMock).toHaveBeenCalledTimes(1)
    expect(screen.text()).toContain("Loading")
    expect(screen.find('[data-testid="connection-retry"]').exists()).toBe(false)

    finishFetch({ ok: false, error: { kind: "api", status: 500, body: { code: "INTERNAL", message: "raw" } } })
    await flushPromises()

    expect(screen.find('[data-testid="connection-retry"]').exists()).toBe(true)
  })

  // ─── Feature 007 T045 (FR-019, batch 8 warning a): automatic guest creation fails ───

  describe("no account yet (automatic guest creation)", () => {
    it("shows Loading, with no Retry, while the guest is being created", () => {
      authMock.status.value = "none"
      const screen = mountScreen()

      expect(screen.text()).toContain("Loading")
      expect(screen.find('[data-testid="connection-retry"]').exists()).toBe(false)
    })

    it("shows Retry, not an endless Loading, when creation failed with a server error", () => {
      authMock.status.value = "none"
      authMock.lastError.value = "INTERNAL"
      const screen = mountScreen()

      expect(screen.text()).not.toContain("Loading")
      expect(screen.text()).toContain("Can't reach the game server")
      expect(screen.find('[data-testid="connection-retry"]').exists()).toBe(true)
    })

    it.each(["INTERNAL", "unreachable", "timeout"] as const)(
      "Retry after a %s failure creates the guest again through continueAsGuest",
      async (failure) => {
        authMock.status.value = "none"
        authMock.lastError.value = failure
        const screen = mountScreen()

        await screen.get('[data-testid="connection-retry"]').trigger("click")
        await flushPromises()

        expect(authMock.continueAsGuest).toHaveBeenCalledTimes(1)
      }
    )

    it("says the device is offline, with Retry, when it is offline and there is no account", async () => {
      setStatus("offline")
      authMock.status.value = "none"
      authMock.lastError.value = "offline"
      const screen = mountScreen()

      expect(screen.get('[data-testid="connection-required"]').text()).toContain("You're offline")

      await screen.get('[data-testid="connection-retry"]').trigger("click")
      await flushPromises()

      expect(authMock.continueAsGuest).toHaveBeenCalledTimes(1)
    })

    it("keeps the guest-limit text for a 429 and does not show the generic one", () => {
      authMock.status.value = "none"
      authMock.lastError.value = "RATE_LIMITED"
      const screen = mountScreen()

      expect(screen.text()).toContain("Couldn't create your account right now.")
      expect(screen.text()).not.toContain("Can't reach the game server")
    })
  })

  // ─── Feature 007 T077: the guest creation runs again by itself when the connection is back ───

  describe("no account: automatic guest creation after a failure", () => {
    const failGuestCreation = (error: "offline" | "unreachable" | "INTERNAL" = "offline"): void => {
      authMock.status.value = "none"
      authMock.lastError.value = error
    }

    it("creates the guest again when the connection comes back after an offline failure", async () => {
      setStatus("offline")
      failGuestCreation("offline")
      mountScreen()

      setStatus("online")
      await flushPromises()

      expect(authMock.continueAsGuest).toHaveBeenCalledTimes(1)
    })

    it("creates the guest again when the server becomes reachable after an unreachable failure", async () => {
      setStatus("server-unreachable")
      failGuestCreation("unreachable")
      mountScreen()

      setStatus("online")
      await flushPromises()

      expect(authMock.continueAsGuest).toHaveBeenCalledTimes(1)
    })

    it("does nothing for the guest-limit failure", async () => {
      setStatus("offline")
      failGuestCreation()
      authMock.lastError.value = "RATE_LIMITED"
      mountScreen()

      setStatus("online")
      await flushPromises()

      expect(authMock.continueAsGuest).not.toHaveBeenCalled()
    })

    it("does nothing while an ended session waits on its own screen", async () => {
      setStatus("offline")
      failGuestCreation()
      authMock.endedReason.value = "expired"
      mountScreen()

      setStatus("online")
      await flushPromises()

      expect(authMock.continueAsGuest).not.toHaveBeenCalled()
    })

    it("does nothing when no creation failed yet (it is still on its way)", async () => {
      setStatus("offline")
      authMock.status.value = "none"
      mountScreen()

      setStatus("online")
      await flushPromises()

      expect(authMock.continueAsGuest).not.toHaveBeenCalled()
    })

    it("does not start a second creation while Retry's creation is running", async () => {
      setStatus("offline")
      failGuestCreation()
      let finishCreation: (created: boolean) => void = () => undefined
      authMock.continueAsGuest.mockReturnValue(new Promise<boolean>((resolve) => (finishCreation = resolve)))
      const screen = mountScreen()

      await screen.get('[data-testid="connection-retry"]').trigger("click")
      setStatus("online")
      await flushPromises()

      expect(authMock.continueAsGuest).toHaveBeenCalledTimes(1)
      finishCreation(true)
      await flushPromises()
    })

    it("does not start a second creation when the status flips online twice", async () => {
      setStatus("offline")
      failGuestCreation()
      authMock.continueAsGuest.mockReturnValue(new Promise<boolean>(() => undefined))
      mountScreen()

      setStatus("online")
      await flushPromises()
      setStatus("offline")
      await flushPromises()
      setStatus("online")
      await flushPromises()

      expect(authMock.continueAsGuest).toHaveBeenCalledTimes(1)
    })

    it("does not start a creation while auth is already creating the guest", async () => {
      setStatus("offline")
      failGuestCreation()
      authMock.busy.value = "guest"
      mountScreen()

      setStatus("online")
      await flushPromises()

      expect(authMock.continueAsGuest).not.toHaveBeenCalled()
    })

    it("stops following the connection once unmounted", async () => {
      setStatus("offline")
      failGuestCreation()
      const screen = mountScreen()
      screen.unmount()
      wrapper = null

      setStatus("online")
      await flushPromises()

      expect(authMock.continueAsGuest).not.toHaveBeenCalled()
    })
  })

  // ─── Feature 007 T078: the screen notices by itself that the server is back ───

  describe("health probe while the server is unreachable", () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    const wait = async (ms: number): Promise<void> => {
      await vi.advanceTimersByTimeAsync(ms)
    }

    it("probes in the background with a growing pause while the server-unreachable text shows", async () => {
      setStatus("server-unreachable")
      authMock.status.value = "none"
      authMock.lastError.value = "unreachable"
      connectionMock.retry.mockResolvedValue("server-unreachable")
      mountScreen()

      await wait(2_999)
      expect(connectionMock.retry).not.toHaveBeenCalled()
      await wait(1)
      expect(connectionMock.retry).toHaveBeenCalledTimes(1)
      await wait(5_999)
      expect(connectionMock.retry).toHaveBeenCalledTimes(1)
      await wait(1)
      expect(connectionMock.retry).toHaveBeenCalledTimes(2)
    })

    it("creates the guest by itself when a probe answers (no account)", async () => {
      setStatus("server-unreachable")
      authMock.status.value = "none"
      authMock.lastError.value = "unreachable"
      connectionMock.retry.mockImplementation(async () => {
        setStatus("online")
        return "online"
      })
      mountScreen()

      await wait(3_000)
      await wait(60_000)

      expect(authMock.continueAsGuest).toHaveBeenCalledTimes(1)
    })

    it("reloads the state by itself when a probe answers (existing account, failed load)", async () => {
      authMock.status.value = "guest"
      getPlayerStateMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })
      await refresh()
      setStatus("server-unreachable")
      connectionMock.retry.mockImplementation(async () => {
        setStatus("online")
        return "online"
      })
      getPlayerStateMock.mockClear()
      getPlayerStateMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto({ gold: 8 }) })
      mountScreen()

      await wait(3_000)

      expect(connectionMock.retry).toHaveBeenCalledTimes(1)
      expect(getPlayerStateMock).toHaveBeenCalledTimes(1)
      expect(useGameState().state.gold).toBe(8)
    })

    it.each([500, 429])(
      "probes nothing after a state load failed with %s (Retry only)",
      async (status) => {
        authMock.status.value = "guest"
        getPlayerStateMock.mockResolvedValue({
          ok: false,
          error: { kind: "api", status, body: { code: "INTERNAL", message: "raw" } },
        })
        await refresh()
        const screen = mountScreen()

        await wait(120_000)

        expect(screen.text()).toContain("Can't reach the game server")
        expect(connectionMock.retry).not.toHaveBeenCalled()
        expect(getPlayerStateMock).toHaveBeenCalledTimes(1)
      }
    )

    it("probes nothing after a guest creation failed with a server error (Retry only)", async () => {
      authMock.status.value = "none"
      authMock.lastError.value = "INTERNAL"
      const screen = mountScreen()

      await wait(120_000)

      expect(screen.find('[data-testid="connection-retry"]').exists()).toBe(true)
      expect(connectionMock.retry).not.toHaveBeenCalled()
      expect(authMock.continueAsGuest).not.toHaveBeenCalled()
    })

    describe("hidden page", () => {
      const setVisibility = (state: "hidden" | "visible"): void => {
        vi.spyOn(document, "visibilityState", "get").mockReturnValue(state)
        document.dispatchEvent(new Event("visibilitychange"))
      }

      afterEach(() => {
        vi.restoreAllMocks()
      })

      it("probes nothing while the page is hidden and starts again when it is visible", async () => {
        setStatus("server-unreachable")
        authMock.status.value = "none"
        authMock.lastError.value = "unreachable"
        connectionMock.retry.mockResolvedValue("server-unreachable")
        mountScreen()
        await wait(3_000)
        expect(connectionMock.retry).toHaveBeenCalledTimes(1)

        setVisibility("hidden")
        await wait(120_000)
        expect(connectionMock.retry).toHaveBeenCalledTimes(1)

        setVisibility("visible")
        await wait(120_000)
        expect(connectionMock.retry.mock.calls.length).toBeGreaterThan(1)
      })

      it("does not start probing when it mounts on a hidden page, and removes its listener", async () => {
        vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
        setStatus("server-unreachable")
        authMock.status.value = "none"
        authMock.lastError.value = "unreachable"
        connectionMock.retry.mockResolvedValue("server-unreachable")
        const removeSpy = vi.spyOn(document, "removeEventListener")
        const screen = mountScreen()
        await wait(120_000)
        expect(connectionMock.retry).not.toHaveBeenCalled()

        screen.unmount()
        wrapper = null

        expect(removeSpy).toHaveBeenCalledWith("visibilitychange", expect.any(Function))
      })
    })

    it("probes nothing while the device is offline", async () => {
      setStatus("offline")
      authMock.status.value = "none"
      authMock.lastError.value = "offline"
      mountScreen()

      await wait(120_000)

      expect(connectionMock.retry).not.toHaveBeenCalled()
    })

    it("probes nothing for the guest-limit screen or while loading", async () => {
      authMock.status.value = "none"
      authMock.lastError.value = "RATE_LIMITED"
      mountScreen()
      await wait(120_000)
      authMock.lastError.value = null
      await wait(120_000)

      expect(connectionMock.retry).not.toHaveBeenCalled()
    })

    it("stops probing when the variant changes", async () => {
      setStatus("server-unreachable")
      authMock.status.value = "none"
      authMock.lastError.value = "unreachable"
      connectionMock.retry.mockResolvedValue("server-unreachable")
      mountScreen()
      await wait(3_000)
      expect(connectionMock.retry).toHaveBeenCalledTimes(1)

      setStatus("offline")
      await wait(120_000)

      expect(connectionMock.retry).toHaveBeenCalledTimes(1)
    })

    it("stops probing when unmounted", async () => {
      setStatus("server-unreachable")
      authMock.status.value = "none"
      authMock.lastError.value = "unreachable"
      connectionMock.retry.mockResolvedValue("server-unreachable")
      const screen = mountScreen()
      screen.unmount()
      wrapper = null

      await wait(120_000)

      expect(connectionMock.retry).not.toHaveBeenCalled()
    })
  })

  // ─── Batch 8 warning b: an offline first load refetches when the device is back ───

  describe("offline first load", () => {
    const failFirstLoadOffline = async (): Promise<void> => {
      authMock.status.value = "guest"
      setStatus("offline")
      await refresh()
      getPlayerStateMock.mockClear()
    }

    it("uses the offline wording, not 'can't reach the server', while the device is offline", async () => {
      await failFirstLoadOffline()
      const screen = mountScreen()

      expect(screen.text()).toContain("You're offline")
      expect(screen.text()).not.toContain("Can't reach the game server")
    })

    it("fetches the state again by itself when the device comes back online", async () => {
      await failFirstLoadOffline()
      getPlayerStateMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto({ gold: 31 }) })
      mountScreen()

      setStatus("online")
      await flushPromises()

      expect(getPlayerStateMock).toHaveBeenCalledTimes(1)
      expect(useGameState().isReady.value).toBe(true)
      expect(useGameState().state.gold).toBe(31)
    })

    it("shows Loading while the automatic fetch is on its way, with no stale server-unreachable text", async () => {
      await failFirstLoadOffline()
      getPlayerStateMock.mockReturnValue(new Promise(() => undefined))
      const screen = mountScreen()

      setStatus("online")
      await flushPromises()

      expect(screen.text()).toContain("Loading")
      expect(screen.text()).not.toContain("Can't reach the game server")
    })

    it("fetches nothing while still offline", async () => {
      await failFirstLoadOffline()
      mountScreen()

      setStatus("server-unreachable")
      await flushPromises()
      setStatus("offline")
      await flushPromises()

      expect(getPlayerStateMock).not.toHaveBeenCalled()
    })

    it("fetches nothing when the load did not fail (a fetch is already on its way)", async () => {
      authMock.status.value = "guest"
      setStatus("offline")
      mountScreen()

      setStatus("online")
      await flushPromises()

      expect(getPlayerStateMock).not.toHaveBeenCalled()
    })

    it("fetches nothing without a session (the guest path takes over there)", async () => {
      authMock.status.value = "none"
      setStatus("offline")
      mountScreen()

      setStatus("online")
      await flushPromises()

      expect(getPlayerStateMock).not.toHaveBeenCalled()
    })

    it("stops following the connection once unmounted", async () => {
      await failFirstLoadOffline()
      const screen = mountScreen()
      screen.unmount()
      wrapper = null

      setStatus("online")
      await flushPromises()

      expect(getPlayerStateMock).not.toHaveBeenCalled()
    })
  })
})
