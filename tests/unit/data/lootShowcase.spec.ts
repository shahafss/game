import { describe, expect, it } from "vitest"
import { LOOT_SHOWCASE_RADIUS_PX, lootShowcaseSlots } from "@/data/lootShowcase.rules"
import { BASE_CHARACTER_STATS } from "@/types/character"
import { RARITIES } from "@/types/item"

// Feature 025 T029: the dev-panel showcase drops one of every look in a ring around the hero.
describe("lootShowcaseSlots", () => {
  const slots = lootShowcaseSlots()

  it("holds one gear item per rarity, both stones and the four scroll ranks", () => {
    const gear = slots.flatMap((slot) => (slot.kind === "gear" ? [slot.rarity] : []))
    const materials = slots.flatMap((slot) => (slot.kind === "material" ? [slot.material] : []))
    expect(gear).toEqual([...RARITIES])
    expect(materials).toEqual([
      "enhancement_stone",
      "purity_stone",
      "scroll_low",
      "scroll_medium",
      "scroll_high",
      "scroll_highest",
    ])
  })

  it("places every slot on the ring, clear of the base pickup radius, at distinct points", () => {
    expect(LOOT_SHOWCASE_RADIUS_PX).toBeGreaterThan(BASE_CHARACTER_STATS.pickupRadius + 40)
    for (const slot of slots) {
      expect(Math.hypot(slot.dx, slot.dy)).toBeCloseTo(LOOT_SHOWCASE_RADIUS_PX, 5)
    }
    const points = new Set(slots.map((slot) => `${slot.dx.toFixed(2)},${slot.dy.toFixed(2)}`))
    expect(points.size).toBe(slots.length)
  })
})
