import { describe, it, expect, vi } from "vitest"
import { Preferences } from "@capacitor/preferences"
import { deleteLegacyHeroKey, deleteLegacySave, hasLegacySave } from "@/composables/usePersistence"

// Feature 007 T049 (FR-027, research R10): the pre-007 save is only ever detected and deleted.

const SAVE_KEY = "gem-survivor.save.v1"
const HERO_KEY = "gem-survivor.hero"

const setRaw = (key: string, value: string) => Preferences.set({ key, value })
const getRaw = async (key: string) => (await Preferences.get({ key })).value

describe("legacy save", () => {
  it("is found when the key exists, and not found when it does not", async () => {
    expect(await hasLegacySave()).toBe(false)

    await setRaw(SAVE_KEY, JSON.stringify({ version: 1, gold: 999 }))

    expect(await hasLegacySave()).toBe(true)
  })

  it("is found even when its content is not valid JSON (it is never parsed)", async () => {
    await setRaw(SAVE_KEY, "{not json")

    expect(await hasLegacySave()).toBe(true)
  })

  it("deleteLegacySave removes the save and the old hero key", async () => {
    await setRaw(SAVE_KEY, "{}")
    await setRaw(HERO_KEY, "hero-1")

    await deleteLegacySave()

    expect(await getRaw(SAVE_KEY)).toBeNull()
    expect(await getRaw(HERO_KEY)).toBeNull()
    expect(await hasLegacySave()).toBe(false)
  })

  it("deleteLegacyHeroKey removes only the hero key", async () => {
    await setRaw(SAVE_KEY, "{}")
    await setRaw(HERO_KEY, "hero-1")

    await deleteLegacyHeroKey()

    expect(await getRaw(HERO_KEY)).toBeNull()
    expect(await getRaw(SAVE_KEY)).toBe("{}")
  })

  it("does not throw when storage throws", async () => {
    vi.mocked(Preferences.get).mockRejectedValueOnce(new Error("blocked"))
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked")
    })
    vi.mocked(Preferences.remove).mockRejectedValueOnce(new Error("blocked"))
    const removeItem = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("blocked")
    })

    await expect(hasLegacySave()).resolves.toBe(false)
    await expect(deleteLegacySave()).resolves.toBeUndefined()

    getItem.mockRestore()
    removeItem.mockRestore()
  })
})
