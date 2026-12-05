import { describe, expect, it } from "vitest"
import type { HeroRigFile, WeaponArtId } from "@/types/heroArt"
import { fitBounds, glowMarginPx, heroFitBounds } from "@/components/meta/heroCanvasDraw"
import {
  HERO_CARD_BORDER_REM,
  HERO_PORTRAIT_REM,
  HERO_SLOT_FRACTION,
  HERO_SLOT_GUTTER_REM,
  HOME_SIDE_PADDING_REM,
  LEGACY_PORTRAIT_BOX_390,
  portraitBoxAt,
} from "@/components/meta/heroCardLayout"
import { spacing } from "@/styles/tokens"
import warriorRig from "@/assets/heroes/warrior.rig.json"
import mageRig from "@/assets/heroes/mage.rig.json"
import archerRig from "@/assets/heroes/archer.rig.json"

// Feature 042 T011 (research R4, SC-004): the hero picture on a card is 8 to 12 times the area of
// today's, and the card is upright.

const PX_PER_REM = 16
const SCREEN_WIDTH_PX = 390

// One weapon per class: six fixed cases (each rig bare and with its own weapon)
const CASES: { hero: string; rig: HeroRigFile; weapon: WeaponArtId }[] = [
  { hero: "warrior", rig: warriorRig as unknown as HeroRigFile, weapon: "sword" },
  { hero: "mage", rig: mageRig as unknown as HeroRigFile, weapon: "staff" },
  { hero: "archer", rig: archerRig as unknown as HeroRigFile, weapon: "bow" },
]

const areaRatio = (rig: HeroRigFile, weapon: WeaponArtId | null): number => {
  const bounds = heroFitBounds(rig, weapon)
  const marginPx = glowMarginPx(PX_PER_REM)
  const box = portraitBoxAt(SCREEN_WIDTH_PX, PX_PER_REM)
  const grown = fitBounds(bounds, { ...box, marginPx }).pxPerUnit
  const legacy = fitBounds(bounds, { ...LEGACY_PORTRAIT_BOX_390, marginPx }).pxPerUnit
  return (grown / legacy) ** 2
}

describe("heroCardLayout", () => {
  it("keeps the tuned constants inside the research R4 ranges", () => {
    expect(HERO_SLOT_FRACTION).toBeGreaterThanOrEqual(0.5)
    expect(HERO_SLOT_FRACTION).toBeLessThanOrEqual(0.55)
    expect(HERO_PORTRAIT_REM).toBeGreaterThanOrEqual(11)
    expect(HERO_PORTRAIT_REM).toBeLessThanOrEqual(12.5)
  })

  it("matches the rem values the styles use", () => {
    expect(spacing.md).toBe(`${HOME_SIDE_PADDING_REM}rem`)
    expect(spacing.xs).toBe(`${HERO_SLOT_GUTTER_REM}rem`)
  })

  it("computes the canvas box from the container, slot, gutter and border", () => {
    const box = portraitBoxAt(SCREEN_WIDTH_PX, PX_PER_REM)
    const container = 390 - 2 * 0.75 * 16
    const expectedWidth = container * HERO_SLOT_FRACTION - 2 * 0.25 * 16 - 2 * 0.1 * 16
    expect(HERO_CARD_BORDER_REM).toBe(0.1)
    expect(box.width).toBeCloseTo(expectedWidth, 6)
    expect(box.height).toBe(HERO_PORTRAIT_REM * 16)
  })

  it("makes the canvas box taller than wide", () => {
    const box = portraitBoxAt(SCREEN_WIDTH_PX, PX_PER_REM)
    expect(box.height).toBeGreaterThan(box.width)
  })

  for (const { hero, rig, weapon } of CASES) {
    it(`draws the ${hero} 8 to 12 times larger by area, bare and with its ${weapon} (SC-004)`, () => {
      for (const held of [null, weapon]) {
        const ratio = areaRatio(rig, held)
        expect(ratio, `${hero} ${held ?? "bare"}`).toBeGreaterThanOrEqual(8)
        expect(ratio, `${hero} ${held ?? "bare"}`).toBeLessThanOrEqual(12)
      }
    })
  }
})
