import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { HeroPortrait } from "@/components/meta/HeroPortrait"
import { drawHeroFrame, glowMarginPx, layoutHeroFrame } from "@/components/meta/heroCanvasDraw"
import { WEAPON_ARM_POSE } from "@/data/heroArt.config"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import type { EquipSlot, Item } from "@/types/item"
import type { ItemId } from "@/types/ids"
import { LOADING_HERO_ART, readyHeroArt, setHeroArtState } from "../../helpers/heroArtStub"

// Feature 017 T026 (research R12, FR-027, FR-028): the carousel's still portrait. It draws once
// when the art is ready and again only when the five-look key changes. T050 (feature 017: art
// source change, R19): look ids are characters and parts.json goes to the drawing.

vi.mock("@/components/meta/heroCanvasDraw", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  drawHeroFrame: vi.fn(),
}))

const drawSpy = vi.mocked(drawHeroFrame)

const sword = createItem({ id: toItemId("sword"), baseId: "dex_sword", rarity: "common" })
const helm = createItem({ id: toItemId("helm"), baseId: "plate_helm", rarity: "epic" })
const inventory: Item[] = [sword, helm]
const equipped: Partial<Record<EquipSlot, ItemId>> = { weapon: sword.id }

let wrapper: VueWrapper | null = null

beforeEach(() => {
  drawSpy.mockReset()
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    new Proxy({}, { get: () => vi.fn() }) as unknown as CanvasRenderingContext2D
  )
  setHeroArtState(readyHeroArt())
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get: () => 100,
  })
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get: () => 60,
  })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.restoreAllMocks()
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight
})

const mountPortrait = (props: Record<string, unknown> = {}): VueWrapper => {
  wrapper = mount(HeroPortrait, { props: { heroId: "warrior", inventory, equipped, ...props } })
  return wrapper
}

describe("HeroPortrait", () => {
  it("exposes the hero and the five-look key", () => {
    const root = mountPortrait()
    const element = root.get('[data-testid="hero-portrait-warrior"]')
    expect(element.attributes("data-hero")).toBe("warrior")
    expect(element.attributes("data-look-key")).toBe("sword|none|none|none|none")
  })

  // The default mock's canvas cannot be read (getImageData is a no-op returning nothing), so the
  // portrait draws once, unshifted; the centring sequence is tested in its own describe below
  it("draws once when the art is ready", async () => {
    mountPortrait()
    await flushPromises()
    expect(drawSpy).toHaveBeenCalledTimes(1)
  })

  // Feature 017 T038 (research R17): no crop; the whole hero and its weapon fit the box, with one
  // fixed glow margin (PORTRAIT_CROP is gone)
  it("draws the Idle clip's frame 0, the whole hero with its weapon, no crop", async () => {
    const state = readyHeroArt()
    setHeroArtState(state)
    mountPortrait()
    await flushPromises()
    const call = drawSpy.mock.calls[0]
    expect(call[3]).toBe("warrior")
    expect(call[5]).toBe(state.rigs?.warrior.clips.Idle)
    expect(call[6]).toBe(0)
    expect(call[7]).not.toHaveProperty("cropRatio")
    expect(call[7].width).toBe(100)
    expect(call[7].height).toBe(60)
    expect(call[7].marginPx).toBeGreaterThan(0)
    // One fixed margin (the largest glow step's outline), whatever the weapon's glow
    expect(call[7].marginPx).toBeCloseTo(glowMarginPx(16), 6)
    // The weapon images go to the drawing with the atlas
    expect(call[1].weaponImages).toBe(state.weaponImages)
    expect(call[1].parts).toBe(state.parts)
  })

  // feature 017: T056 second re-check, R19.12 (T062): the carousel draws the weapon arm with the
  // same still pose and arm pose as the run (through layoutHeroFrame, which drawHeroFrame calls)
  it("draws the weapon arm with the weapon's arm pose", async () => {
    const original = { ...WEAPON_ARM_POSE.sword }
    try {
      WEAPON_ARM_POSE.sword = { dx: 0, dy: 0, angle: 0.5 }
      const state = readyHeroArt()
      setHeroArtState(state)
      mountPortrait()
      await flushPromises()
      const [, atlas, rigs, heroId, looks, clip, frame, box] = drawSpy.mock.calls[0]
      const turned = layoutHeroFrame(atlas, rigs, heroId, looks, clip, frame, box).map((part) => ({
        slot: part.slot,
        angle: part.transform.angle,
      }))

      // The same hero without an arm pose, from a copy of the rigs (the poses are cached per rig)
      WEAPON_ARM_POSE.sword = { dx: 0, dy: 0, angle: 0 }
      const plainRigs = structuredClone(rigs)
      const plain = layoutHeroFrame(
        atlas,
        plainRigs,
        heroId,
        looks,
        plainRigs[heroId].clips.Idle,
        frame,
        box
      )

      expect(turned.length).toBe(plain.length)
      turned.forEach((part, index) => {
        const holds =
          part.slot === "Right_Arm" || part.slot === "Right_Hand" || part.slot === "Weapon"
        expect(part.angle - plain[index].transform.angle, String(part.slot)).toBeCloseTo(
          holds ? 0.5 : 0,
          8
        )
      })
    } finally {
      Object.assign(WEAPON_ARM_POSE.sword, original)
    }
  })

  it("does not draw while parts.json is missing", async () => {
    setHeroArtState({ ...readyHeroArt(), parts: null })
    mountPortrait()
    await flushPromises()
    expect(drawSpy).not.toHaveBeenCalled()
  })

  // Relies on the default mock's unreadable canvas: one draw per look change
  it("redraws when the look key changes", async () => {
    const root = mountPortrait()
    await flushPromises()
    await root.setProps({ equipped: { weapon: sword.id, helmet: helm.id } })
    await flushPromises()
    expect(drawSpy).toHaveBeenCalledTimes(2)
    expect(root.get('[data-testid="hero-portrait-warrior"]').attributes("data-look-key")).toBe(
      "sword|knight3|none|none|none"
    )
  })

  it("does not redraw on a re-render with the same look key", async () => {
    const root = mountPortrait()
    await flushPromises()
    await root.setProps({ equipped: { ...equipped }, inventory: [...inventory] })
    await flushPromises()
    expect(drawSpy).toHaveBeenCalledTimes(1)
  })

  it("draws when the art finishes loading", async () => {
    setHeroArtState(LOADING_HERO_ART)
    mountPortrait()
    await flushPromises()
    expect(drawSpy).not.toHaveBeenCalled()
    setHeroArtState(readyHeroArt())
    await flushPromises()
    expect(drawSpy).toHaveBeenCalledTimes(1)
  })

  it.each(["loading", "failed"] as const)(
    "keeps its box, empty and without a glyph, while the art is %s",
    async (status) => {
      setHeroArtState({ status, lobbyAtlas: null, rigs: null, weaponImages: null })
      const root = mountPortrait()
      await flushPromises()
      expect(root.find("canvas").exists()).toBe(true)
      expect(root.text()).toBe("")
      expect(drawSpy).not.toHaveBeenCalled()
    }
  )

  it("does not draw while the canvas has no size", async () => {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get: () => 0,
    })
    mountPortrait()
    await flushPromises()
    expect(drawSpy).not.toHaveBeenCalled()
  })

  it("does not throw when the canvas has no 2D context", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    mountPortrait()
    await flushPromises()
    expect(drawSpy).not.toHaveBeenCalled()
  })

  // Feature 042 Revision 3, research R13: the body, not the weapon's reach, is centred
  describe("centring the drawn body", () => {
    // A canvas of 100 px: first read (full figure) columns 10..90, second (body only) 20..39
    const mockReads = (reads: Array<{ minX: number; maxX: number }>, events: string[] = []) => {
      const queue = [...reads]
      const clearRect = vi.fn(() => events.push("clear"))
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
        new Proxy(
          {},
          {
            get: (_target, property) => {
              if (property === "clearRect") return clearRect
              if (property !== "getImageData") return vi.fn()
              return (_x: number, _y: number, width: number, height: number) => {
                events.push("read")
                const range = queue.shift()
                if (!range) throw new Error("unexpected read")
                const data = new Uint8ClampedArray(width * height * 4)
                for (let column = range.minX; column <= range.maxX; column++) {
                  data[column * 4 + 3] = 255
                }
                return { data }
              }
            },
          }
        ) as unknown as CanvasRenderingContext2D
      )
    }

    it("draws the figure, the body alone, then the figure shifted onto the canvas centre", async () => {
      mockReads([
        { minX: 10, maxX: 90 },
        { minX: 20, maxX: 39 },
      ])
      mountPortrait()
      await flushPromises()
      expect(drawSpy).toHaveBeenCalledTimes(3)
      expect(drawSpy.mock.calls[0][7].shiftXPx).toBeUndefined()
      expect(drawSpy.mock.calls[0][9]).toBeUndefined()
      expect(drawSpy.mock.calls[1][9]).toEqual({ skipWeapon: true })
      // Body columns 20..39 centre at 30, canvas centre 50: wanted shift 20, clamped to 9 so the figure ends at column 99
      expect(drawSpy.mock.calls[2][7].shiftXPx).toBe(9)
      expect(drawSpy.mock.calls[2][9]).toBeUndefined()
    })

    it("clears the canvas before every draw", async () => {
      const events: string[] = []
      drawSpy.mockImplementation(() => {
        events.push("draw")
      })
      mockReads(
        [
          { minX: 10, maxX: 90 },
          { minX: 20, maxX: 39 },
        ],
        events
      )
      mountPortrait()
      await flushPromises()
      expect(events).toEqual(["clear", "draw", "read", "clear", "draw", "read", "clear", "draw"])
    })

    it("shifts by the full distance when the figure still fits", async () => {
      mockReads([
        { minX: 20, maxX: 60 },
        { minX: 20, maxX: 39 },
      ])
      mountPortrait()
      await flushPromises()
      expect(drawSpy.mock.calls[2][7].shiftXPx).toBe(20)
    })

    it("draws once, unshifted, when the canvas cannot be read", async () => {
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
        new Proxy(
          {},
          {
            get: (_target, property) => {
              if (property !== "getImageData") return vi.fn()
              return () => {
                throw new Error("tainted canvas")
              }
            },
          }
        ) as unknown as CanvasRenderingContext2D
      )
      mountPortrait()
      await flushPromises()
      expect(drawSpy).toHaveBeenCalledTimes(1)
      expect(drawSpy.mock.calls[0][7].shiftXPx).toBeUndefined()
    })
  })
})
