import { afterEach, describe, it, expect, vi } from "vitest"
import * as persistence from "@/composables/usePersistence"
import { loadAuthRecord, updateAuthRecord } from "@/composables/usePersistence"
import * as saveTypes from "@/types/save"

// @capacitor/preferences is mocked globally in tests/setup.ts to an in-memory store
import { Preferences } from "@capacitor/preferences"

// Feature 007 T026 (research R8, R10): the player's progress lives on the server, so the device
// keeps no save. The old cases for loadSave, persistSave, wipeSave and createDebouncedSaver are
// deleted with the functions: "SaveFileV1 retired (constitution II transition, fresh start)".
// What stays in usePersistence is the auth record, the token set and the device record, which all
// go through the same Preferences-then-localStorage storage.

const LEGACY_SAVE_KEY = "gem-survivor.save.v1"

describe("the retired save API", () => {
  it("is no longer exported by usePersistence", () => {
    for (const name of ["loadSave", "persistSave", "wipeSave", "createDebouncedSaver"]) {
      expect(persistence, name).not.toHaveProperty(name)
    }
  })

  it("is no longer exported by useGameState", async () => {
    const gameState = await import("@/composables/useGameState")
    for (const name of [
      "flushSave",
      "installSaveOnHide",
      "resetProgress",
      "equipItem",
      "unequipSlot",
      "addItem",
      "addNewItem",
      "removeItem",
      "updateItem",
      "spendCurrency",
      "spendPassivePoints",
      "setSkillNodeUnlocked",
      "setSelectedHero",
      "setSelectedStage",
      "setSelectedDifficulty",
    ]) {
      expect(gameState, name).not.toHaveProperty(name)
    }
    expect(gameState.useGameState()).not.toHaveProperty("awaitHydration")
  })

  it("leaves no SaveFileV1 in the save types", () => {
    for (const name of ["SAVE_VERSION", "createEmptySave", "isSaveFileV1", "normalizeSave"]) {
      expect(saveTypes, name).not.toHaveProperty(name)
    }
    // The run snapshot's defaults stay.
    expect(saveTypes.DEFAULT_STAGE_ID).toBe("stage_1")
    expect(saveTypes.DEFAULT_DIFFICULTY).toBe("normal")
  })
})

describe("what usePersistence still stores", () => {
  it("leaves an old save on the device untouched (only the fresh-start step reads it, T050)", async () => {
    await Preferences.set({ key: LEGACY_SAVE_KEY, value: '{"version":1,"gold":999}' })
    window.localStorage.setItem("gem-survivor.hero", "mage")

    await updateAuthRecord({ guestReminderSeen: true })
    await loadAuthRecord()

    expect((await Preferences.get({ key: LEGACY_SAVE_KEY })).value).toBe('{"version":1,"gold":999}')
    expect(window.localStorage.getItem("gem-survivor.hero")).toBe("mage")
  })

  it("falls back to localStorage when Preferences rejects", async () => {
    vi.mocked(Preferences.set).mockRejectedValueOnce(new Error("native error"))

    await updateAuthRecord({ guestReminderSeen: true })

    expect(window.localStorage.getItem("gem-survivor.auth.v1")).not.toBeNull()
    vi.mocked(Preferences.get).mockRejectedValueOnce(new Error("native error"))
    expect((await loadAuthRecord()).guestReminderSeen).toBe(true)
  })
})

// ─── The DEV tutorial switch (feature 044 T003, research R12) ────────────────

describe("isDevTutorialOff", () => {
  afterEach(() => {
    window.localStorage.removeItem(persistence.DEV_TUTORIAL_OFF_KEY)
    vi.restoreAllMocks()
  })

  it("names the key the E2E seed writes", () => {
    expect(persistence.DEV_TUTORIAL_OFF_KEY).toBe("gem-survivor.dev.tutorial-off")
  })

  it("is false with no key", () => {
    expect(persistence.isDevTutorialOff()).toBe(false)
  })

  it("is true with 1 and false with 0", () => {
    window.localStorage.setItem(persistence.DEV_TUTORIAL_OFF_KEY, "1")
    expect(persistence.isDevTutorialOff()).toBe(true)
    window.localStorage.setItem(persistence.DEV_TUTORIAL_OFF_KEY, "0")
    expect(persistence.isDevTutorialOff()).toBe(false)
  })

  it("is false when reading the storage throws", () => {
    window.localStorage.setItem(persistence.DEV_TUTORIAL_OFF_KEY, "1")
    vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
      throw new Error("blocked")
    })
    expect(persistence.isDevTutorialOff()).toBe(false)
  })
})
