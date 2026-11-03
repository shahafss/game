import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { HERO_ART_URLS } from "@/heroArt/assets"

// Feature 017 T022 (research R12, FR-028): the lobby art loads once per app through one
// module-level promise. tests/setup.ts stubs the composable globally, so this spec loads the real
// module with importActual. T050 (feature 017: art source change, R19): the shared load also
// fetches parts.json, and ready needs it.

import type * as HeroArtNamespace from "@/composables/useHeroArt"

type HeroArtModule = typeof HeroArtNamespace

const actual = async (): Promise<HeroArtModule> =>
  vi.importActual<HeroArtModule>("@/composables/useHeroArt")

const requestedImages: string[] = []
let imageShouldFail = false
let failingImage: string | null = null

class FakeImage {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  private source = ""
  get src(): string {
    return this.source
  }
  set src(value: string) {
    this.source = value
    requestedImages.push(value)
    queueMicrotask(() =>
      imageShouldFail || value === failingImage ? this.onerror?.() : this.onload?.()
    )
  }
}

const ATLAS_JSON = { frames: {}, meta: { image: "x", size: { w: 1, h: 1 }, scale: 0.9 } }
const PARTS_JSON = { knight1: { Body: { x: 1, y: 2 } } }

const fetchMock = vi.fn()

const respondJson = (body: unknown, ok = true) => ({ ok, json: async () => body })

beforeEach(async () => {
  requestedImages.length = 0
  imageShouldFail = false
  failingImage = null
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url: string) => {
    if (url === HERO_ART_URLS.lobbyAtlasJson) return respondJson(ATLAS_JSON)
    if (url === HERO_ART_URLS.parts) return respondJson(PARTS_JSON)
    return respondJson({ version: 3, url })
  })
  vi.stubGlobal("fetch", fetchMock)
  vi.stubGlobal("Image", FakeImage)
  ;(await actual()).resetHeroArtForTests()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn++) await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe("useHeroArt", () => {
  it("starts loading, then is ready with the lobby atlas, the three rigs and the parts file", async () => {
    const { useHeroArt } = await actual()
    const art = useHeroArt()
    expect(art.status.value).toBe("loading")
    expect(art.lobbyAtlas.value).toBeNull()
    expect(art.rigs.value).toBeNull()
    expect(art.parts.value).toBeNull()
    expect(art.weaponImages.value).toBeNull()

    await settle()

    expect(art.status.value).toBe("ready")
    expect(art.lobbyAtlas.value?.frames).toEqual(ATLAS_JSON)
    expect(art.lobbyAtlas.value?.image).toBeInstanceOf(FakeImage)
    expect(Object.keys(art.rigs.value ?? {}).sort()).toEqual(["archer", "mage", "warrior"])
    expect(art.parts.value).toEqual(PARTS_JSON)
  })

  it("is not ready until parts.json has loaded, and fails when it is refused", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    let releaseParts: () => void = () => {}
    const partsGate = new Promise<void>((resolve) => {
      releaseParts = resolve
    })
    fetchMock.mockImplementation(async (url: string) => {
      if (url === HERO_ART_URLS.parts) {
        await partsGate
        return respondJson({}, false)
      }
      return url === HERO_ART_URLS.lobbyAtlasJson ? respondJson(ATLAS_JSON) : respondJson({})
    })
    const { useHeroArt } = await actual()
    const art = useHeroArt()
    await settle()

    // everything else has loaded, parts.json has not: still loading
    expect(art.status.value).toBe("loading")
    expect(art.lobbyAtlas.value).toBeNull()

    releaseParts()
    await settle()

    expect(art.status.value).toBe("failed")
    expect(art.parts.value).toBeNull()
    expect(art.lobbyAtlas.value).toBeNull()
    expect(art.rigs.value).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
  })

  // Feature 017 T038 (research R17): the three weapon images load with the rest; ready needs all
  it("also loads the three weapon images, and is ready only with all of them", async () => {
    const { useHeroArt } = await actual()
    const art = useHeroArt()
    await settle()

    expect(art.status.value).toBe("ready")
    expect(Object.keys(art.weaponImages.value ?? {}).sort()).toEqual(["bow", "staff", "sword"])
    for (const id of ["sword", "bow", "staff"] as const) {
      expect(requestedImages).toContain(HERO_ART_URLS.weapons[id])
    }
  })

  it("fails when one weapon image does not load", async () => {
    failingImage = HERO_ART_URLS.weapons.bow
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const { useHeroArt } = await actual()
    const art = useHeroArt()
    await settle()

    expect(art.status.value).toBe("failed")
    expect(art.weaponImages.value).toBeNull()
    expect(art.lobbyAtlas.value).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
    // The warning names the weapon image, not the atlas
    const error = warn.mock.calls[0][1] as Error
    expect(error.message).toMatch(/weapon/i)
    expect(error.message).toContain(HERO_ART_URLS.weapons.bow)
  })

  it("loads the image, its JSON and the rig files from HERO_ART_URLS, once", async () => {
    const { useHeroArt } = await actual()
    useHeroArt()
    useHeroArt()
    await settle()
    useHeroArt()
    await settle()

    expect(requestedImages.sort()).toEqual(
      [HERO_ART_URLS.lobbyAtlasImage, ...Object.values(HERO_ART_URLS.weapons)].sort()
    )
    const fetched = fetchMock.mock.calls.map((call) => call[0]).sort()
    expect(fetched).toEqual(
      [
        HERO_ART_URLS.lobbyAtlasJson,
        HERO_ART_URLS.rigs.warrior,
        HERO_ART_URLS.rigs.archer,
        HERO_ART_URLS.rigs.mage,
        HERO_ART_URLS.parts,
      ].sort()
    )
  })

  it("shares the same refs between calls", async () => {
    const { useHeroArt } = await actual()
    const first = useHeroArt()
    const second = useHeroArt()
    expect(second.status).toBe(first.status)
    expect(second.lobbyAtlas).toBe(first.lobbyAtlas)
  })

  it("fails when the image does not load: both data refs stay null, one warning, no retry", async () => {
    imageShouldFail = true
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const { useHeroArt } = await actual()
    const art = useHeroArt()
    await settle()

    expect(art.status.value).toBe("failed")
    expect(art.lobbyAtlas.value).toBeNull()
    expect(art.rigs.value).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)

    const requestedBefore = requestedImages.length
    useHeroArt()
    await settle()
    expect(requestedImages).toHaveLength(requestedBefore)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it("fails when a file request is refused", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    fetchMock.mockImplementation(async (url: string) =>
      url === HERO_ART_URLS.rigs.mage ? respondJson({}, false) : respondJson(ATLAS_JSON)
    )
    const { useHeroArt } = await actual()
    const art = useHeroArt()
    await settle()

    expect(art.status.value).toBe("failed")
    expect(art.lobbyAtlas.value).toBeNull()
    expect(art.rigs.value).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it("fails when fetch throws", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    fetchMock.mockRejectedValue(new Error("offline"))
    const { useHeroArt } = await actual()
    const art = useHeroArt()
    await settle()

    expect(art.status.value).toBe("failed")
    expect(warn).toHaveBeenCalledTimes(1)
  })
})
