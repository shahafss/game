import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { CARD_ICON_KEYS } from "@/assets/cardIcons/layout"

// Feature 030 (T004, contracts/card-icons.md): the CSS sprite helpers of the card icon sheet.

const SIZE = "calc(var(--icon-size) * 7.1875) calc(var(--icon-size) * 4.09375)"
const factor = (value: number): string => `calc(var(--icon-size) * ${value})`

describe("cardIconStyle", () => {
  it("returns only backgroundSize and backgroundPosition", async () => {
    const { cardIconStyle } = await import("@/components/game/levelUp/cardIcon")
    expect(Object.keys(cardIconStyle(CARD_ICON_KEYS[0])).sort()).toEqual([
      "backgroundPosition",
      "backgroundSize",
    ])
  })

  it("places the first key at the origin", async () => {
    const { cardIconStyle } = await import("@/components/game/levelUp/cardIcon")
    expect(cardIconStyle(CARD_ICON_KEYS[0])).toEqual({
      backgroundSize: SIZE,
      backgroundPosition: `${factor(0)} ${factor(0)}`,
    })
  })

  it("places a key in column 6 (index 6, row 0)", async () => {
    const { cardIconStyle } = await import("@/components/game/levelUp/cardIcon")
    expect(cardIconStyle(CARD_ICON_KEYS[6])).toEqual({
      backgroundSize: SIZE,
      backgroundPosition: `${factor(-6.1875)} ${factor(0)}`,
    })
  })

  it("places a key in row 2 (index 14, column 0)", async () => {
    const { cardIconStyle } = await import("@/components/game/levelUp/cardIcon")
    expect(cardIconStyle(CARD_ICON_KEYS[14])).toEqual({
      backgroundSize: SIZE,
      backgroundPosition: `${factor(0)} ${factor(-2.0625)}`,
    })
  })

  it("places the last fallback key in column 6, row 2", async () => {
    const { cardIconStyle } = await import("@/components/game/levelUp/cardIcon")
    expect(cardIconStyle(CARD_ICON_KEYS[20]).backgroundPosition).toBe(
      `${factor(-6.1875)} ${factor(-2.0625)}`
    )
  })

  it("places the last key (a basic-attack Mega) in column 5, row 3", async () => {
    const { cardIconStyle } = await import("@/components/game/levelUp/cardIcon")
    expect(CARD_ICON_KEYS).toHaveLength(27)
    expect(cardIconStyle(CARD_ICON_KEYS[26]).backgroundPosition).toBe(
      `${factor(-5.15625)} ${factor(-3.09375)}`
    )
  })
})

describe("cardIconSheetClass", () => {
  it("is a class name", async () => {
    const { cardIconSheetClass } = await import("@/components/game/levelUp/cardIcon")
    expect(typeof cardIconSheetClass).toBe("string")
    expect(cardIconSheetClass.length).toBeGreaterThan(0)
  })
})

describe("warmCardIconSheet", () => {
  const originalImage = globalThis.Image
  let created: Array<{ src: string; decode?: () => Promise<void> }>

  const installImage = (decode: (() => Promise<void>) | undefined): void => {
    created = []
    class FakeImage {
      src = ""
      decode = decode
      constructor() {
        created.push(this)
      }
    }
    globalThis.Image = FakeImage as unknown as typeof Image
  }

  beforeEach(() => {
    vi.resetModules()
  })
  afterEach(() => {
    globalThis.Image = originalImage
  })

  it("creates at most one image per page session", async () => {
    installImage(vi.fn(() => Promise.resolve()))
    const { warmCardIconSheet } = await import("@/components/game/levelUp/cardIcon")
    const { CARD_ICON_SHEET_URL } = await import("@/assets/cardIcons")
    warmCardIconSheet()
    warmCardIconSheet()
    expect(created).toHaveLength(1)
    expect(created[0].src).toBe(CARD_ICON_SHEET_URL)
    expect(created[0].decode).toHaveBeenCalledTimes(1)
  })

  it("swallows a rejected decode", async () => {
    const unhandled = vi.fn()
    process.on("unhandledRejection", unhandled)
    installImage(vi.fn(() => Promise.reject(new Error("decode failed"))))
    const { warmCardIconSheet } = await import("@/components/game/levelUp/cardIcon")
    expect(() => warmCardIconSheet()).not.toThrow()
    await new Promise((resolve) => setTimeout(resolve, 0))
    process.off("unhandledRejection", unhandled)
    expect(unhandled).not.toHaveBeenCalled()
  })

  it("does nothing harmful when decode is missing", async () => {
    installImage(undefined)
    const { warmCardIconSheet } = await import("@/components/game/levelUp/cardIcon")
    expect(() => warmCardIconSheet()).not.toThrow()
    expect(created).toHaveLength(1)
  })
})
