import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import type * as HttpModule from "@/api/http"
import { buildTokenSet, createFakeAdapter, networkError, pairBody, reply } from "../api/apiTestKit"
import type { AdapterOutcome } from "../api/apiTestKit"
import { buildPlayerStateDto } from "../../helpers/playerStateFixture"

// Feature 007 T078: the real installAuth, installConnection and ConnectionRequiredScreen, with
// only the HTTP adapter faked. A server that is down, then comes back.

type ServerMode = "down" | "up" | "rate-limited"
const server = {
  mode: "down" as ServerMode,
  // Answers `GET /player/state` with the player state instead of a 500.
  stateOk: false,
  // While set, `/health` waits for it (a probe in flight), then answers like the mode says.
  holdHealth: null as Promise<void> | null,
}
const stateLoads = { served: 0 }
const guestCreations = { attempts: 0, served: 0 }
const fakeServer = createFakeAdapter((config): AdapterOutcome => {
  const path = config.url ?? ""
  if (path.endsWith("/health") && server.holdHealth !== null) {
    return server.holdHealth.then(() =>
      server.mode === "down" ? networkError() : reply(200, { status: "ok" })
    )
  }
  if (server.mode === "down") return networkError()
  if (path.endsWith("/auth/guest")) {
    guestCreations.attempts += 1
    if (server.mode === "rate-limited") {
      return reply(429, { code: "RATE_LIMITED", message: "slow down" })
    }
    guestCreations.served += 1
    return reply(201, pairBody())
  }
  if (path.endsWith("/health")) return reply(200, { status: "ok" })
  if (path.endsWith("/player/state") && server.stateOk) {
    stateLoads.served += 1
    return reply(200, buildPlayerStateDto({ gold: 8 }))
  }
  // The player state and everything else: a server error keeps the screen up, which is fine here.
  return reply(500, { code: "INTERNAL", message: "raw" })
})

vi.mock("@/api/http", async (importOriginal) => {
  const actual = await importOriginal<typeof HttpModule>()
  return {
    ...actual,
    configureApi: (config: Parameters<typeof actual.configureApi>[0]) =>
      actual.configureApi({ ...config, adapter: fakeServer.adapter }),
  }
})

import { createPreferencesTokenStore } from "@/composables/usePersistence"
import { installAuth } from "@/composables/useAuth"
import { installConnection, useConnection } from "@/composables/useConnection"
import { updateAuthRecord } from "@/composables/usePersistence"
import { clearState, refresh } from "@/composables/useGameState"
import { ConnectionRequiredScreen } from "@/components/meta/ConnectionRequiredScreen"

let wrapper: VueWrapper | null = null
let disposers: Array<() => void> = []

const setDeviceOnline = (online: boolean): void => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online)
  window.dispatchEvent(new Event(online ? "online" : "offline"))
}
const advance = async (ms: number): Promise<void> => {
  await vi.advanceTimersByTimeAsync(ms)
}
const healthCalls = (): number =>
  fakeServer.calls.filter((call) => (call.url ?? "").endsWith("/health")).length

const start = async (): Promise<void> => {
  disposers = [installConnection(), installAuth()]
  wrapper = mount(ConnectionRequiredScreen)
  await advance(0)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
  window.localStorage.clear()
  server.mode = "down"
  server.stateOk = false
  server.holdHealth = null
  stateLoads.served = 0
  guestCreations.attempts = 0
  guestCreations.served = 0
  fakeServer.calls.length = 0
  clearState()
  useConnection().reportResult({ ok: true, data: {} })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  disposers.forEach((dispose) => dispose())
  disposers = []
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe("connection recovery with the real auth and connection", () => {
  it("creates exactly one guest when a real online event arrives and the server answers", async () => {
    setDeviceOnline(false)
    await start()
    expect(wrapper?.text()).toContain("You're offline")

    server.mode = "up"
    setDeviceOnline(true)
    await advance(100)

    expect(guestCreations.attempts).toBe(1)
    expect(guestCreations.served).toBe(1)
  })

  it("notices by itself that a down server is back and creates exactly one guest", async () => {
    await start()
    expect(wrapper?.text()).toContain("Can't reach the game server")
    expect(guestCreations.attempts).toBe(0)

    await advance(3_000)
    await advance(6_000)
    expect(healthCalls()).toBe(2)
    expect(wrapper?.text()).toContain("Can't reach the game server")

    server.mode = "up"
    await advance(12_000)

    expect(healthCalls()).toBe(3)
    expect(guestCreations.served).toBe(1)
    // Only one guest, however long the screen stays. The state load fails with a 500, which sets
    // the status back to online, so the probe stops for good: no further /health calls.
    await advance(120_000)
    expect(guestCreations.served).toBe(1)
    expect(healthCalls()).toBe(3)
  })

  it("probes nothing while the device is offline", async () => {
    await start()
    setDeviceOnline(false)
    await advance(0)
    const callsBefore = healthCalls()

    await advance(120_000)

    expect(healthCalls()).toBe(callsBefore)
  })

  it("does not retry by itself after a 429, not even on a real online event; Retry works", async () => {
    server.mode = "rate-limited"
    await start()
    expect(guestCreations.attempts).toBe(1)
    expect(wrapper?.text()).toContain("Couldn't create your account right now.")

    setDeviceOnline(false)
    setDeviceOnline(true)
    await advance(120_000)

    expect(guestCreations.attempts).toBe(1)
    expect(healthCalls()).toBe(0)

    server.mode = "up"
    await wrapper?.get('[data-testid="connection-retry"]').trigger("click")
    await advance(100)

    expect(guestCreations.attempts).toBe(2)
    expect(guestCreations.served).toBe(1)
  })

  it("stops probing once the screen is unmounted", async () => {
    await start()
    await advance(3_000)
    const callsBefore = healthCalls()
    wrapper?.unmount()
    wrapper = null

    server.mode = "up"
    await advance(120_000)

    expect(healthCalls()).toBe(callsBefore)
    expect(guestCreations.attempts).toBe(0)
  })

  it("reloads the state of an existing account when a down server comes back", async () => {
    await updateAuthRecord({
      account: { ...pairBody().account, kind: "guest" } as Parameters<
        typeof updateAuthRecord
      >[0]["account"],
    })
    await createPreferencesTokenStore().save(buildTokenSet())
    await start()
    await refresh()
    await advance(0)
    expect(wrapper?.text()).toContain("Can't reach the game server")

    server.mode = "up"
    server.stateOk = true
    await advance(3_000)
    await advance(6_000)

    expect(stateLoads.served).toBe(1)
    expect(guestCreations.attempts).toBe(0)
  })

  it("creates exactly one guest when the device comes online while the server is still down", async () => {
    setDeviceOnline(false)
    await start()

    setDeviceOnline(true)
    await advance(100)
    expect(wrapper?.text()).toContain("Can't reach the game server")
    expect(guestCreations.attempts).toBe(0)

    server.mode = "up"
    await advance(3_000)
    await advance(6_000)

    expect(guestCreations.attempts).toBe(1)
    expect(guestCreations.served).toBe(1)
  })

  it("a Retry tap while a probe is in flight creates exactly one guest", async () => {
    let release: () => void = () => undefined
    server.holdHealth = new Promise<void>((resolve) => (release = resolve))
    await start()
    await advance(3_000)
    expect(healthCalls()).toBe(1)

    server.mode = "up"
    await wrapper?.get('[data-testid="connection-retry"]').trigger("click")
    await advance(100)
    release()
    await advance(120_000)

    expect(guestCreations.attempts).toBe(1)
    expect(guestCreations.served).toBe(1)
    expect(healthCalls()).toBe(1)
  })

  it("does not probe after the state load answers with a server error", async () => {
    server.mode = "up"
    await updateAuthRecord({
      account: { ...pairBody().account, kind: "guest" } as Parameters<
        typeof updateAuthRecord
      >[0]["account"],
    })
    await createPreferencesTokenStore().save(buildTokenSet())
    await start()
    await refresh()
    await advance(0)
    expect(wrapper?.text()).toContain("Can't reach the game server")

    await advance(120_000)

    expect(healthCalls()).toBe(0)
  })

  // Feature 007 T080: coming back to the page checks the server at once.
  describe("when the page becomes visible again", () => {
    const setVisibility = async (state: "visible" | "hidden"): Promise<void> => {
      Object.defineProperty(document, "visibilityState", { configurable: true, value: state })
      document.dispatchEvent(new Event("visibilitychange"))
      await advance(0)
    }

    afterEach(() => {
      Reflect.deleteProperty(document, "visibilityState")
    })

    it("probes at once, then continues the grown schedule", async () => {
      await start()
      await advance(3_000)
      await advance(6_000)
      expect(healthCalls()).toBe(2)

      await setVisibility("hidden")
      await advance(60_000)
      expect(healthCalls()).toBe(2)

      await setVisibility("visible")
      expect(healthCalls()).toBe(3)

      // The schedule goes on (3, 6, 12 s done, now 24 s), not reset to 3 s.
      await advance(23_999)
      expect(healthCalls()).toBe(3)
      await advance(1)
      expect(healthCalls()).toBe(4)
    })

    it("continues by itself when the immediate probe finds the server back", async () => {
      await start()
      await setVisibility("hidden")
      server.mode = "up"
      await setVisibility("visible")
      await advance(100)

      expect(guestCreations.served).toBe(1)
    })

    it("sends no extra probe while one is in flight, however often it toggles", async () => {
      await start()
      let release: () => void = () => undefined
      server.holdHealth = new Promise<void>((resolve) => (release = resolve))
      await advance(3_000)
      expect(healthCalls()).toBe(1)

      for (let toggle = 0; toggle < 4; toggle++) {
        await setVisibility("hidden")
        await setVisibility("visible")
      }
      expect(healthCalls()).toBe(1)

      release()
      server.holdHealth = null
      await advance(0)

      // The loop resumes with exactly one next probe, after the next (grown) pause.
      const callsAfterRelease = healthCalls()
      await advance(2_999)
      expect(healthCalls()).toBe(callsAfterRelease)
      await advance(1)
      expect(healthCalls()).toBe(callsAfterRelease + 1)
    })

    it("does not probe when the page becomes visible while the device is offline", async () => {
      await start()
      setDeviceOnline(false)
      await advance(0)
      const callsBefore = healthCalls()

      await setVisibility("hidden")
      await setVisibility("visible")
      await advance(120_000)

      expect(healthCalls()).toBe(callsBefore)
    })

    it("does not probe on a visible page after a server error (Retry only)", async () => {
      server.mode = "up"
      await start()
      await advance(100)
      const callsBefore = healthCalls()

      await setVisibility("hidden")
      await setVisibility("visible")

      expect(healthCalls()).toBe(callsBefore)
    })
  })
})
