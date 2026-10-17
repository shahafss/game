import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Ref } from "vue"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { authMock, resetAuthMock } from "../../helpers/authStateMock"
import { clearState, refresh } from "@/composables/useGameState"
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
})
