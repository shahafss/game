import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { Preferences } from "@capacitor/preferences"
import {
  addCurrency,
  installSaveOnHide,
  resetProgress,
  useGameState,
} from "@/composables/useGameState"

const flushMicrotasks = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve()
}

const lastSavedGold = (): number | undefined => {
  const setMock = vi.mocked(Preferences.set)
  const lastCall = setMock.mock.calls[setMock.mock.calls.length - 1]
  if (!lastCall) return undefined
  return (JSON.parse(lastCall[0].value) as { gold: number }).gold
}

describe("installSaveOnHide", () => {
  let disposeSaveOnHide: (() => void) | null = null

  beforeEach(async () => {
    await resetProgress()
    await useGameState().awaitHydration()
    await useGameState().flushSave()
    vi.useFakeTimers()
    vi.mocked(Preferences.set).mockClear()
    disposeSaveOnHide = installSaveOnHide()
  })

  afterEach(() => {
    disposeSaveOnHide?.()
    disposeSaveOnHide = null
    vi.restoreAllMocks()
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it("writes the latest state on pagehide without waiting for the debounce", async () => {
    addCurrency({ gold: 5 })
    window.dispatchEvent(new Event("pagehide"))
    await flushMicrotasks()

    expect(Preferences.set).toHaveBeenCalled()
    expect(lastSavedGold()).toBe(5)
  })

  it("writes the latest state when the document becomes hidden", async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
    addCurrency({ gold: 7 })
    window.dispatchEvent(new Event("visibilitychange"))
    await flushMicrotasks()

    expect(Preferences.set).toHaveBeenCalled()
    expect(lastSavedGold()).toBe(7)
  })

  it("writes nothing when visibilitychange reports visible", async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible")
    addCurrency({ gold: 3 })
    window.dispatchEvent(new Event("visibilitychange"))
    await flushMicrotasks()

    expect(Preferences.set).not.toHaveBeenCalled()
  })

  it("writes nothing after the disposer ran", async () => {
    disposeSaveOnHide?.()
    disposeSaveOnHide = null
    addCurrency({ gold: 9 })
    window.dispatchEvent(new Event("pagehide"))
    await flushMicrotasks()

    expect(Preferences.set).not.toHaveBeenCalled()
  })
})

describe("installSaveOnHide before hydration", () => {
  let disposeFreshSaveOnHide: (() => void) | null = null

  afterEach(() => {
    disposeFreshSaveOnHide?.()
    disposeFreshSaveOnHide = null
    vi.doUnmock("@capacitor/preferences")
    vi.resetModules()
  })

  it("never writes while the stored save has not loaded", async () => {
    vi.resetModules()
    const set = vi.fn(async () => undefined)
    vi.doMock("@capacitor/preferences", () => ({
      Preferences: {
        get: vi.fn(() => new Promise(() => undefined)),
        set,
        remove: vi.fn(async () => undefined),
      },
    }))
    const freshState = await import("@/composables/useGameState")
    await import("@capacitor/preferences")

    disposeFreshSaveOnHide = freshState.installSaveOnHide()
    void freshState.useGameState().awaitHydration()
    window.dispatchEvent(new Event("pagehide"))
    await flushMicrotasks()

    expect(set).not.toHaveBeenCalled()
  })
})
