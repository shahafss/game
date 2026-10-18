import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"
import type { ApiResult } from "@/api/client"
import { useConnection } from "@/composables/useConnection"
import { clearState, refresh, useGameState } from "@/composables/useGameState"
import { installLobbyRefresh, refreshLobby } from "@/composables/useLobbyRefresh"
import { useRunSession } from "@/composables/useRunSession"
import { buildPlayerStateDto, resetPlayerState } from "../../helpers/playerStateFixture"
import { authMock, resetAuthMock } from "../../helpers/authStateMock"

// Feature 007 T047 (Story 1 AC 4, Story 5 AC 1): the lobby shows what another device changed,
// without a reload, within 5 seconds of the lobby appearing. One guarded function does it; the
// browser events and the Home view only call it.

const playerApi = vi.hoisted(() => ({ getPlayerState: vi.fn(), sendAction: vi.fn() }))
vi.mock("@/api/player", () => playerApi)
vi.mock("@/composables/useAuth", async () =>
  (await import("../../helpers/authStateMock")).authModuleMock()
)

const ok = <T>(data: T): ApiResult<T> => ({ ok: true, data })

let dispose: (() => void) | null = null
const install = (): void => {
  dispose = installLobbyRefresh()
}

const setVisibility = (state: "visible" | "hidden"): void => {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true })
}

beforeEach(() => {
  vi.useFakeTimers()
  playerApi.getPlayerState.mockReset()
  playerApi.getPlayerState.mockImplementation(async () => ok(buildPlayerStateDto({ gold: 900 })))
  resetAuthMock()
  authMock.status.value = "guest"
  resetPlayerState()
  useConnection().reportResult({ ok: true, data: {} })
  useRunSession().resetRunState()
  setVisibility("visible")
})

afterEach(() => {
  dispose?.()
  dispose = null
  vi.useRealTimers()
})

/** Moves past the minimum gap between two refreshes. */
const waitOutTheGap = (): Promise<unknown> => vi.advanceTimersByTimeAsync(3000)

describe("refreshLobby", () => {
  it("fetches the player state and shows the other device's change", async () => {
    install()
    await waitOutTheGap()

    await refreshLobby()

    expect(playerApi.getPlayerState).toHaveBeenCalledTimes(1)
    expect(useGameState().state.gold).toBe(900)
  })

  it("does nothing during a run", async () => {
    install()
    await waitOutTheGap()
    useRunSession().startRun()

    await refreshLobby()

    expect(playerApi.getPlayerState).not.toHaveBeenCalled()
  })

  it("does nothing while the state has not loaded yet", async () => {
    install()
    clearState()
    await waitOutTheGap()

    await refreshLobby()

    expect(playerApi.getPlayerState).not.toHaveBeenCalled()
  })

  it("does nothing while not online", async () => {
    install()
    await waitOutTheGap()
    useConnection().reportResult({ ok: false, error: { kind: "unreachable" } })

    await refreshLobby()

    expect(playerApi.getPlayerState).not.toHaveBeenCalled()
  })

  it("does nothing while the page is hidden", async () => {
    install()
    await waitOutTheGap()
    setVisibility("hidden")

    await refreshLobby()

    expect(playerApi.getPlayerState).not.toHaveBeenCalled()
  })

  it("sends one request when called again while one is in flight", async () => {
    install()
    await waitOutTheGap()
    let answer: (value: ApiResult<unknown>) => void = () => undefined
    playerApi.getPlayerState.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve
      })
    )

    const first = refreshLobby()
    const second = refreshLobby()
    answer(ok(buildPlayerStateDto({ gold: 5 })))
    await Promise.all([first, second])

    expect(playerApi.getPlayerState).toHaveBeenCalledTimes(1)
  })

  it("skips a call right after the state was loaded, so launch does not fetch twice", async () => {
    install()
    clearState()
    await nextTick()
    resetPlayerState()
    await nextTick()

    await refreshLobby()

    expect(playerApi.getPlayerState).not.toHaveBeenCalled()
  })
})

describe("refreshLobby inside the minimum gap", () => {
  it("runs one trailing refresh when the gap ends, so a late change is not missed", async () => {
    install()
    await waitOutTheGap()
    await refreshLobby()
    expect(playerApi.getPlayerState).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(500)
    await refreshLobby()
    await refreshLobby()
    expect(playerApi.getPlayerState).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1400)
    expect(playerApi.getPlayerState).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(200)
    expect(playerApi.getPlayerState).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(5000)
    expect(playerApi.getPlayerState).toHaveBeenCalledTimes(2)
  })

  it("drops the trailing refresh when disposed", async () => {
    install()
    await waitOutTheGap()
    await refreshLobby()
    await vi.advanceTimersByTimeAsync(500)
    await refreshLobby()
    dispose?.()
    dispose = null

    await vi.advanceTimersByTimeAsync(5000)

    expect(playerApi.getPlayerState).toHaveBeenCalledTimes(1)
  })

  it("does not add a trailing refresh right after the state loaded", async () => {
    install()
    clearState()
    await nextTick()
    resetPlayerState()
    await nextTick()
    await refreshLobby()

    await vi.advanceTimersByTimeAsync(5000)

    expect(playerApi.getPlayerState).not.toHaveBeenCalled()
  })
})

describe("refreshLobby failures", () => {
  it("leaves the shared load-failed flag and the state as they were", async () => {
    install()
    await waitOutTheGap()
    playerApi.getPlayerState.mockResolvedValueOnce({ ok: false, error: { kind: "unreachable" } })
    const goldBefore = useGameState().state.gold

    await refreshLobby()

    expect(playerApi.getPlayerState).toHaveBeenCalledTimes(1)
    expect(useGameState().loadFailed.value).toBe(false)
    expect(useGameState().state.gold).toBe(goldBefore)
  })

  it("does not wipe out a failed foreground load when a late lobby answer comes back", async () => {
    install()
    await waitOutTheGap()
    let answerLobby: (value: ApiResult<unknown>) => void = () => undefined
    playerApi.getPlayerState.mockReturnValueOnce(
      new Promise((resolve) => {
        answerLobby = resolve
      })
    )
    const lobbyRefresh = refreshLobby()

    clearState()
    playerApi.getPlayerState.mockResolvedValueOnce({ ok: false, error: { kind: "unreachable" } })
    await refresh()
    expect(useGameState().loadFailed.value).toBe(true)

    answerLobby(ok(buildPlayerStateDto({ gold: 5 })))
    await lobbyRefresh

    expect(useGameState().loadFailed.value).toBe(true)
  })
})

describe("installLobbyRefresh", () => {
  it("refreshes when the page becomes visible, and not when it becomes hidden", async () => {
    install()
    await waitOutTheGap()

    setVisibility("hidden")
    document.dispatchEvent(new Event("visibilitychange"))
    await vi.advanceTimersByTimeAsync(0)
    expect(playerApi.getPlayerState).not.toHaveBeenCalled()

    setVisibility("visible")
    document.dispatchEvent(new Event("visibilitychange"))
    await vi.advanceTimersByTimeAsync(0)
    expect(playerApi.getPlayerState).toHaveBeenCalledTimes(1)
  })

  it("refreshes when the window gets focus", async () => {
    install()
    await waitOutTheGap()

    window.dispatchEvent(new Event("focus"))
    await vi.advanceTimersByTimeAsync(0)

    expect(playerApi.getPlayerState).toHaveBeenCalledTimes(1)
  })

  it("joins focus and visibilitychange into one request, plus one trailing refresh", async () => {
    install()
    await waitOutTheGap()

    document.dispatchEvent(new Event("visibilitychange"))
    window.dispatchEvent(new Event("focus"))
    await vi.advanceTimersByTimeAsync(0)
    document.dispatchEvent(new Event("visibilitychange"))
    await vi.advanceTimersByTimeAsync(500)
    expect(playerApi.getPlayerState).toHaveBeenCalledTimes(1)

    // The calls inside the gap are joined into one trailing refresh, then nothing more.
    await vi.advanceTimersByTimeAsync(2000)
    expect(playerApi.getPlayerState).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(5000)
    expect(playerApi.getPlayerState).toHaveBeenCalledTimes(2)
  })

  it("refreshes again once the gap is over", async () => {
    install()
    await waitOutTheGap()

    window.dispatchEvent(new Event("focus"))
    await waitOutTheGap()
    window.dispatchEvent(new Event("focus"))
    await vi.advanceTimersByTimeAsync(0)

    expect(playerApi.getPlayerState).toHaveBeenCalledTimes(2)
  })

  it("removes its listeners when disposed", async () => {
    install()
    await waitOutTheGap()
    dispose?.()
    dispose = null

    window.dispatchEvent(new Event("focus"))
    document.dispatchEvent(new Event("visibilitychange"))
    await vi.advanceTimersByTimeAsync(0)

    expect(playerApi.getPlayerState).not.toHaveBeenCalled()
  })
})

// FR-014c: the lobby also refreshes on a fixed 15-second interval, so a lobby left open notices
// what another device changed (and that a run on another device ended).
describe("the 15-second interval", () => {
  it("refreshes every 15 seconds while the lobby is visible, loaded and online", async () => {
    install()

    await vi.advanceTimersByTimeAsync(14000)
    expect(playerApi.getPlayerState).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(playerApi.getPlayerState).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(15000)
    expect(playerApi.getPlayerState).toHaveBeenCalledTimes(2)
  })

  it("sends nothing on the interval while hidden, offline, not loaded or in a run", async () => {
    install()

    setVisibility("hidden")
    await vi.advanceTimersByTimeAsync(15000)
    setVisibility("visible")

    useConnection().reportResult({ ok: false, error: { kind: "unreachable" } })
    await vi.advanceTimersByTimeAsync(15000)
    useConnection().reportResult({ ok: true, data: {} })

    clearState()
    await vi.advanceTimersByTimeAsync(15000)
    resetPlayerState()

    useRunSession().startRun()
    await vi.advanceTimersByTimeAsync(15000)

    expect(playerApi.getPlayerState).not.toHaveBeenCalled()
  })

  it("stops when disposed", async () => {
    install()
    dispose?.()
    dispose = null

    await vi.advanceTimersByTimeAsync(60000)

    expect(playerApi.getPlayerState).not.toHaveBeenCalled()
  })
})
