import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { loadSave, persistSave, wipeSave, createDebouncedSaver } from "@/composables/usePersistence"
import { createEmptySave, isSaveFileV1, SAVE_VERSION } from "@/types/save"

// @capacitor/preferences is mocked globally in tests/setup.ts to an in-memory store
import { Preferences } from "@capacitor/preferences"

// Typed helpers for vi.mocked calls to the Capacitor mock
const mockedPreferencesSet = vi.mocked(Preferences.set)
const mockedPreferencesGet = vi.mocked(Preferences.get)

// ─── loadSave ────────────────────────────────────────────────────────────────

describe("loadSave", () => {
  it("returns createEmptySave() when nothing is stored", async () => {
    const result = await loadSave()
    expect(result.version).toBe(SAVE_VERSION)
    expect(result.gold).toBe(0)
    expect(result.activeRun).toBeNull()
  })

  it("loads and normalizes a valid persisted save", async () => {
    const save = { ...createEmptySave(), gold: 999, diamonds: 42 }
    await persistSave(save)
    const result = await loadSave()
    expect(result.gold).toBe(999)
    expect(result.diamonds).toBe(42)
  })

  it("returns empty save when stored JSON is corrupt", async () => {
    // Write corrupt JSON directly to Preferences mock
    await mockedPreferencesSet({
      key: "gem-survivor.save.v1",
      value: "NOT_VALID_JSON{",
    })
    const result = await loadSave()
    expect(result.gold).toBe(0)
  })

  it("returns empty save when stored value fails isSaveFileV1 check (wrong version)", async () => {
    await mockedPreferencesSet({
      key: "gem-survivor.save.v1",
      value: JSON.stringify({ version: 0, gold: 500 }),
    })
    const result = await loadSave()
    expect(result.gold).toBe(0)
  })

  it("falls back to localStorage when Capacitor.get rejects", async () => {
    // Make Preferences.get throw so usePersistence falls through to localStorage
    mockedPreferencesGet.mockRejectedValueOnce(new Error("native error"))
    const save = { ...createEmptySave(), gold: 777 }
    window.localStorage.setItem("gem-survivor.save.v1", JSON.stringify(save))

    const result = await loadSave()
    expect(result.gold).toBe(777)
  })
})

// ─── persistSave ─────────────────────────────────────────────────────────────

describe("persistSave", () => {
  it("serializes and stores the save so loadSave can retrieve it", async () => {
    const save = { ...createEmptySave(), gold: 1234 }
    await persistSave(save)
    const loaded = await loadSave()
    expect(loaded.gold).toBe(1234)
  })

  it("overwrites a previous save", async () => {
    await persistSave({ ...createEmptySave(), gold: 100 })
    await persistSave({ ...createEmptySave(), gold: 200 })
    const loaded = await loadSave()
    expect(loaded.gold).toBe(200)
  })

  it("falls back to localStorage when Preferences.set rejects", async () => {
    mockedPreferencesSet.mockRejectedValueOnce(new Error("native error"))
    const save = { ...createEmptySave(), gold: 555 }
    await persistSave(save)
    const raw = window.localStorage.getItem("gem-survivor.save.v1")
    expect(raw).not.toBeNull()
    if (raw === null) throw new Error("localStorage item missing")
    const parsed: unknown = JSON.parse(raw)
    expect(isSaveFileV1(parsed)).toBe(true)
  })
})

// ─── wipeSave ─────────────────────────────────────────────────────────────────

describe("wipeSave", () => {
  it("clears the saved data so loadSave returns empty", async () => {
    await persistSave({ ...createEmptySave(), gold: 500 })
    await wipeSave()
    const result = await loadSave()
    expect(result.gold).toBe(0)
  })

  it("clears localStorage as well as Capacitor Preferences", async () => {
    await persistSave({ ...createEmptySave(), gold: 300 })
    // Also write to localStorage directly (simulates native fallback having written there)
    window.localStorage.setItem("gem-survivor.save.v1", JSON.stringify({ ...createEmptySave(), gold: 300 }))
    await wipeSave()
    expect(window.localStorage.getItem("gem-survivor.save.v1")).toBeNull()
  })
})

// ─── createDebouncedSaver ─────────────────────────────────────────────────────

describe("createDebouncedSaver", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    // Drop timers left pending by a test and restore real timers so fake-timer
    // state never leaks into the next test or the rest of the worker.
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it("batches multiple schedule() calls into a single persistSave after the delay", async () => {
    const saver = createDebouncedSaver(250)
    let buildCallCount = 0

    const build = () => {
      buildCallCount++
      return createEmptySave()
    }

    // Fire 5 times within the debounce window
    saver.schedule(build)
    saver.schedule(build)
    saver.schedule(build)
    saver.schedule(build)
    saver.schedule(build)

    // Build thunk should NOT have been called yet
    expect(buildCallCount).toBe(0)

    // Advance past the debounce window
    await vi.advanceTimersByTimeAsync(300)

    // Build thunk runs exactly once at flush time
    expect(buildCallCount).toBe(1)
  })

  it("flush() forces immediate write even mid-debounce", async () => {
    const saver = createDebouncedSaver(250)
    let flushed = false
    saver.schedule(() => {
      flushed = true
      return createEmptySave()
    })

    // Don't wait for timer — flush manually
    await saver.flush()
    expect(flushed).toBe(true)
  })

  it("cancel() discards the pending write and does not persist", async () => {
    let buildCalled = false
    const saver = createDebouncedSaver(250)
    saver.schedule(() => {
      buildCalled = true
      return { ...createEmptySave(), gold: 999 }
    })

    saver.cancel()
    await vi.advanceTimersByTimeAsync(500)

    expect(buildCalled).toBe(false)
    // Storage should be empty
    const loaded = await loadSave()
    expect(loaded.gold).toBe(0)
  })

  it("always uses the latest build thunk when called multiple times", async () => {
    const saver = createDebouncedSaver(250)
    saver.schedule(() => ({ ...createEmptySave(), gold: 1 }))
    saver.schedule(() => ({ ...createEmptySave(), gold: 2 }))
    saver.schedule(() => ({ ...createEmptySave(), gold: 3 }))

    await vi.advanceTimersByTimeAsync(300)

    const loaded = await loadSave()
    // The last-scheduled thunk should win
    expect(loaded.gold).toBe(3)
  })
})
