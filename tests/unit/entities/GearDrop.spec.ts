import { describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { nanoid } from "nanoid"
import { GearDrop, LOOT_ATLAS_KEY } from "@/game/entities/GearDrop"
import {
  AURA_DISTANCE,
  AURA_QUALITY,
  AURA_SCALE,
  AURA_STRENGTH,
  LOOT_DISPLAY_PX,
  LOOT_TEXTURE_PX,
} from "@/data/groundLoot.config"
import { createItem } from "@/data/itemFactory"
import { listItemBases } from "@/data/items.catalog"
import { MATERIAL_IDS } from "@/data/materials.config"
import { auraColorNumberOf, groundArtKey } from "@/itemArt/aura"
import { toItemId } from "@/types/ids"
import { RARITIES } from "@/types/item"
import type { Item, Rarity } from "@/types/item"
import type { GearDropIdentity } from "@/types/save"
import type { MaterialId } from "@/types/material"
import { createSceneStub } from "../../helpers/phaserStub"
import type { GlowFilterStub, SceneStub, createSpriteStub } from "../../helpers/phaserStub"

// Feature 025 (T016; FR-010, FR-011, FR-013, FR-014; data-model.md "GearDrop"; research R4, R7):
// the ground drop shows a frame of the loot atlas, bobs, and wears a constant coloured glow.

const BASE_SCALE = LOOT_DISPLAY_PX / LOOT_TEXTURE_PX
const GEAR_IDENTITY: GearDropIdentity = { dropKind: "gear", dropIndex: 3, stageTimeMs: 100 }
// Feature 037: piece 2 of mini chest 1.
const CHEST_PIECE_IDENTITY: GearDropIdentity = {
  dropKind: "chestPiece",
  dropIndex: 1,
  chestKind: "mini",
  piece: 2,
  stageTimeMs: 1,
}

const makeItem = (baseId: string, rarity: Rarity, level = 0): Item =>
  createItem({ id: toItemId(nanoid(10)), baseId, rarity, level })

const makeDrop = (scene: SceneStub = createSceneStub()) => {
  const drop = new GearDrop(scene as unknown as Phaser.Scene)
  const sprite = drop.sprite as unknown as ReturnType<typeof createSpriteStub>
  const glow = sprite.filters?.internal.addGlow.mock.results[0]?.value as GlowFilterStub
  return { scene, drop, sprite, glow }
}

const identityOf = (material: MaterialId): GearDropIdentity => ({
  dropKind:
    material === "enhancement_stone" ? "stone" : material === "purity_stone" ? "purity" : "scroll",
  dropIndex: 1,
  stageTimeMs: 50,
})

describe("GearDrop constructor", () => {
  it("creates its sprite on the loot atlas with the fallback frame", () => {
    const scene = createSceneStub()
    makeDrop(scene)
    expect(scene.add.sprite).toHaveBeenCalledWith(0, 0, LOOT_ATLAS_KEY, "fallback")
  })

  it("creates one Glow filter, with a padding override of null", () => {
    const { sprite, glow } = makeDrop()
    expect(sprite.enableFilters).toHaveBeenCalledTimes(1)
    expect(sprite.filters?.internal.addGlow).toHaveBeenCalledTimes(1)
    expect(sprite.filters?.internal.addGlow).toHaveBeenCalledWith(
      expect.any(Number),
      AURA_STRENGTH,
      0,
      AURA_SCALE,
      false,
      AURA_QUALITY,
      AURA_DISTANCE
    )
    expect(glow.setPaddingOverride).toHaveBeenCalledWith(null)
  })

  it("never creates another filter on later spawns", () => {
    const { drop, sprite } = makeDrop()
    drop.spawn(0, 0, makeItem("plate_helm", "rare"), GEAR_IDENTITY, null)
    drop.reset()
    drop.spawn(5, 5, makeItem("plate_helm", "epic"), GEAR_IDENTITY, null)
    expect(sprite.enableFilters).toHaveBeenCalledTimes(1)
    expect(sprite.filters?.internal.addGlow).toHaveBeenCalledTimes(1)
  })
})

describe("GearDrop spawn", () => {
  it("shows the frame of a rare plate helm with a blue glow and no tint", () => {
    const { drop, sprite, glow } = makeDrop()
    drop.spawn(10, 20, makeItem("plate_helm", "rare"), GEAR_IDENTITY, null)
    expect(sprite.setFrame).toHaveBeenLastCalledWith("knight2-helmet")
    expect(sprite.scaleX).toBe(0.5)
    expect(sprite.scaleY).toBe(0.5)
    expect(glow.color).toBe(0x5b92c4)
    expect(glow.active).toBe(true)
    expect(sprite.setTint).not.toHaveBeenCalled()
    expect(drop.baseScale).toBe(BASE_SCALE)
  })

  it("turns the glow off for a common item and a Low scroll", () => {
    const { drop, glow } = makeDrop()
    drop.spawn(0, 0, makeItem("plate_helm", "common"), GEAR_IDENTITY, null)
    expect(glow.active).toBe(false)
    drop.reset()
    drop.spawn(0, 0, null, identityOf("scroll_low"), "scroll_low")
    expect(glow.active).toBe(false)
  })

  it("turns the glow on again after a drop without one was reused", () => {
    const { drop, glow } = makeDrop()
    drop.spawn(0, 0, makeItem("plate_helm", "common"), GEAR_IDENTITY, null)
    drop.reset()
    drop.spawn(0, 0, makeItem("plate_helm", "legendary"), GEAR_IDENTITY, null)
    expect(glow.active).toBe(true)
    expect(glow.color).toBe(0xe8a23a)
  })

  it("gives a Purity Stone its own glow colour", () => {
    const { drop, glow, sprite } = makeDrop()
    drop.spawn(0, 0, null, identityOf("purity_stone"), "purity_stone")
    expect(glow.color).toBe(0xc4b5fd)
    expect(sprite.setFrame).toHaveBeenLastCalledWith("purity_stone")
    expect(drop.material).toBe("purity_stone")
    expect(drop.item).toBeNull()
  })

  it("uses the fallback frame when the atlas lacks the key", () => {
    const scene = createSceneStub()
    scene.textures.get.mockReturnValue({ has: (frame: string) => frame !== "knight2-helmet" })
    const { drop, sprite } = makeDrop(scene)
    drop.spawn(0, 0, makeItem("plate_helm", "rare"), GEAR_IDENTITY, null)
    expect(sprite.setFrame).toHaveBeenLastCalledWith("fallback")
  })

  // Feature 037: the visual-only `chestSpill` kind is gone; a drop with nothing to show is still
  // possible in principle, so the chest piece kind stands in for it here.
  it("shows the fallback frame, with no glow, for a reused drop spawned with no item and no material", () => {
    const { drop, sprite, glow } = makeDrop()
    drop.spawn(0, 0, makeItem("plate_helm", "legendary"), GEAR_IDENTITY, null)
    drop.reset()
    drop.spawn(0, 0, null, CHEST_PIECE_IDENTITY, null)
    expect(sprite.frameName).toBe("fallback")
    expect(glow.active).toBe(false)
  })

  it("never keeps the previous spawn's art for a drop spawned with nothing to show", () => {
    const { drop } = makeDrop()
    drop.spawn(0, 0, makeItem("plate_helm", "legendary"), GEAR_IDENTITY, null)
    drop.reset()
    drop.spawn(0, 0, null, CHEST_PIECE_IDENTITY, null)
    expect(drop.art).toEqual({ kind: "item", baseId: "", rarity: "common", level: 0 })
    expect(drop.hasArt).toBe(false)
  })

  // feature 026 (FR-016): the item art carries the item's level, on one reused object.
  it("sets the item art on spawn: kind, base, rarity and level", () => {
    const { drop } = makeDrop()
    drop.spawn(0, 0, makeItem("plate_helm", "epic", 4), GEAR_IDENTITY, null)
    expect(drop.art).toEqual({ kind: "item", baseId: "plate_helm", rarity: "epic", level: 4 })
  })

  it("reuses the same item art object across spawns and resets the level", () => {
    const { drop } = makeDrop()
    drop.spawn(0, 0, makeItem("plate_helm", "epic", 4), GEAR_IDENTITY, null)
    const firstArt = drop.art
    drop.reset()
    // feature 026 T014: releasing the drop clears the level at once, not only the next spawn
    expect(drop.art).toMatchObject({ level: 0 })
    drop.spawn(0, 0, makeItem("plate_helm", "rare", 1), GEAR_IDENTITY, null)
    expect(drop.art).toBe(firstArt)
    expect(drop.art).toMatchObject({ rarity: "rare", level: 1 })
    drop.reset()
    drop.spawn(0, 0, null, CHEST_PIECE_IDENTITY, null)
    expect(drop.art).toBe(firstArt)
    expect(drop.art).toMatchObject({ baseId: "", level: 0 })
  })

  it("gives a material drop's art no level", () => {
    const { drop } = makeDrop()
    drop.spawn(0, 0, makeItem("plate_helm", "epic", 4), GEAR_IDENTITY, null)
    drop.reset()
    drop.spawn(0, 0, null, identityOf("purity_stone"), "purity_stone")
    expect(drop.art).toEqual({ kind: "material", material: "purity_stone" })
    expect("level" in drop.art).toBe(false)
  })

  it("reports hasArt for item and material drops", () => {
    const { drop } = makeDrop()
    drop.spawn(0, 0, makeItem("plate_helm", "rare"), GEAR_IDENTITY, null)
    expect(drop.hasArt).toBe(true)
    drop.reset()
    drop.spawn(0, 0, null, identityOf("purity_stone"), "purity_stone")
    expect(drop.hasArt).toBe(true)
  })

  it("increases spawnSerial on every spawn", () => {
    const { drop } = makeDrop()
    const serials: number[] = []
    for (let spawn = 0; spawn < 3; spawn++) {
      drop.spawn(0, 0, makeItem("plate_helm", "rare"), GEAR_IDENTITY, null)
      serials.push(drop.spawnSerial)
      drop.reset()
    }
    expect(serials[1]).toBeGreaterThan(serials[0])
    expect(serials[2]).toBeGreaterThan(serials[1])
  })

  it("bobs 5 px over 900 ms, yoyo, forever, and never tweens the filter", () => {
    const scene = createSceneStub({ holdTweens: true })
    const { drop, sprite, glow } = makeDrop(scene)
    drop.spawn(0, 40, makeItem("plate_helm", "epic"), GEAR_IDENTITY, null)
    const configs = scene.tweens.add.mock.calls.map((call) => call[0] as Record<string, unknown>)
    expect(configs).toHaveLength(1)
    expect(configs[0]).toMatchObject({
      targets: sprite,
      y: 35,
      duration: 900,
      yoyo: true,
      repeat: -1,
    })
    for (const config of configs) {
      expect(config.targets).not.toBe(glow)
      expect(config.targets).not.toBe(sprite.filters)
    }
  })

  it("gives a debug item drop the frame and glow of a gear drop of that item", () => {
    const item = makeItem("plate_helm", "epic")
    const gear = makeDrop()
    gear.drop.spawn(0, 0, item, GEAR_IDENTITY, null)
    const debug = makeDrop()
    debug.drop.spawn(0, 0, item, { dropKind: "debug", dropIndex: 0, stageTimeMs: 0 }, null)
    expect(debug.sprite.frameName).toBe(gear.sprite.frameName)
    expect(debug.glow.color).toBe(gear.glow.color)
    expect(debug.glow.active).toBe(gear.glow.active)
  })

  it("shows every kind of drop with its own frame and aura (SC-003)", () => {
    const { drop, sprite, glow } = makeDrop()
    const check = (art: Parameters<typeof groundArtKey>[0]): void => {
      const aura = auraColorNumberOf(art)
      expect(sprite.frameName).toBe(groundArtKey(art))
      expect(glow.active).toBe(aura !== null)
      if (aura !== null) expect(glow.color).toBe(aura)
    }
    for (const base of listItemBases()) {
      for (const rarity of RARITIES) {
        drop.reset()
        drop.spawn(0, 0, makeItem(base.baseId, rarity), GEAR_IDENTITY, null)
        check({ kind: "item", baseId: base.baseId, rarity, level: 0 })
      }
    }
    for (const material of MATERIAL_IDS) {
      drop.reset()
      drop.spawn(0, 0, null, identityOf(material), material)
      check({ kind: "material", material })
    }
  })
})

// Feature 037 (T004; research R4, data-model "GearDrop"): a chest piece holds exactly one of an
// item, a material or a currency (gold or diamonds with an amount), and carries its chest kind
// and piece.
describe("GearDrop chest pieces and currency (feature 037)", () => {
  it("holds a gold pile: no item, no material, the currency and its amount", () => {
    const { drop } = makeDrop()
    drop.spawn(0, 0, null, CHEST_PIECE_IDENTITY, null, "gold", 184)
    expect(drop.item).toBeNull()
    expect(drop.material).toBeNull()
    expect(drop.currency).toBe("gold")
    expect(drop.amount).toBe(184)
  })

  it("holds a diamond with its amount", () => {
    const { drop } = makeDrop()
    drop.spawn(0, 0, null, CHEST_PIECE_IDENTITY, null, "diamonds", 3)
    expect(drop.currency).toBe("diamonds")
    expect(drop.amount).toBe(3)
  })

  it("shows a gold pile with its frame, gold glow and art, and a diamond likewise (feature 037 T011)", () => {
    const { drop, sprite, glow } = makeDrop()
    drop.spawn(0, 0, makeItem("plate_helm", "legendary"), GEAR_IDENTITY, null)
    drop.reset()
    drop.spawn(0, 0, null, CHEST_PIECE_IDENTITY, null, "gold", 184)
    expect(drop.hasArt).toBe(true)
    expect(drop.art).toEqual({ kind: "currency", currency: "gold", amount: 184 })
    expect(sprite.frameName).toBe("gold_pile")
    expect(glow.active).toBe(true)
    expect(glow.color).toBe(0xe8c33a)
    drop.spawn(0, 0, null, CHEST_PIECE_IDENTITY, null, "diamonds", 3)
    expect(drop.art).toEqual({ kind: "currency", currency: "diamonds", amount: 3 })
    expect(sprite.frameName).toBe("diamond")
    expect(glow.color).toBe(0xe05aa8)
  })

  it("reuses one currency art object across spawns (no allocation)", () => {
    const { drop } = makeDrop()
    drop.spawn(0, 0, null, CHEST_PIECE_IDENTITY, null, "gold", 10)
    const firstArt = drop.art
    drop.reset()
    drop.spawn(0, 0, null, CHEST_PIECE_IDENTITY, null, "diamonds", 2)
    expect(drop.art).toBe(firstArt)
    expect(drop.art).toEqual({ kind: "currency", currency: "diamonds", amount: 2 })
  })

  it("holds exactly one content: an item or a material wins over a currency", () => {
    const { drop } = makeDrop()
    drop.spawn(0, 0, makeItem("plate_helm", "rare"), CHEST_PIECE_IDENTITY, null, "gold", 9)
    expect(drop.item).not.toBeNull()
    expect(drop.currency).toBeNull()
    expect(drop.amount).toBe(0)
    drop.reset()
    drop.spawn(0, 0, null, CHEST_PIECE_IDENTITY, "scroll_low", "diamonds", 2)
    expect(drop.material).toBe("scroll_low")
    expect(drop.currency).toBeNull()
    expect(drop.amount).toBe(0)
  })

  it("resets the currency on every spawn and on reset", () => {
    const { drop } = makeDrop()
    drop.spawn(0, 0, null, CHEST_PIECE_IDENTITY, null, "gold", 120)
    drop.reset()
    expect(drop.currency).toBeNull()
    expect(drop.amount).toBe(0)
    drop.spawn(0, 0, null, CHEST_PIECE_IDENTITY, null, "diamonds", 4)
    drop.spawn(0, 0, makeItem("plate_helm", "rare"), GEAR_IDENTITY, null)
    expect(drop.currency).toBeNull()
    expect(drop.amount).toBe(0)
  })

  it("stores a chest piece's chest kind and piece; other drops get the defaults", () => {
    const { drop } = makeDrop()
    drop.spawn(0, 0, null, CHEST_PIECE_IDENTITY, null, "gold", 7)
    expect(drop.dropKind).toBe("chestPiece")
    expect(drop.dropIndex).toBe(1)
    expect(drop.chestKind).toBe("mini")
    expect(drop.piece).toBe(2)
    expect(drop.stageTimeMs).toBe(1)
    drop.reset()
    drop.spawn(0, 0, makeItem("plate_helm", "rare"), GEAR_IDENTITY, null)
    expect(drop.chestKind).toBe("boss")
    expect(drop.piece).toBe(0)
  })

  it("keeps a material or an item chest piece like any drop of that content", () => {
    const { drop, sprite } = makeDrop()
    drop.spawn(0, 0, null, CHEST_PIECE_IDENTITY, "purity_stone")
    expect(sprite.frameName).toBe("purity_stone")
    expect(drop.art).toEqual({ kind: "material", material: "purity_stone" })
    drop.reset()
    drop.spawn(0, 0, makeItem("plate_helm", "rare"), CHEST_PIECE_IDENTITY, null)
    expect(sprite.frameName).toBe("knight2-helmet")
  })
})

describe("GearDrop collect and reset", () => {
  it("flashes from the base scale to 1.8 times it and fades", () => {
    const scene = createSceneStub({ holdTweens: true })
    const { drop } = makeDrop(scene)
    drop.spawn(0, 0, makeItem("plate_helm", "rare"), GEAR_IDENTITY, null)
    scene.tweens.add.mockClear()
    drop.collect(vi.fn())
    expect(scene.tweens.add).toHaveBeenCalledWith(
      expect.objectContaining({
        scaleX: 1.8 * BASE_SCALE,
        scaleY: 1.8 * BASE_SCALE,
        alpha: 0,
      })
    )
  })

  it("restores the base scale on reset", () => {
    const { drop, sprite } = makeDrop()
    drop.spawn(0, 0, makeItem("plate_helm", "rare"), GEAR_IDENTITY, null)
    sprite.setScale(2)
    drop.reset()
    expect(sprite.scaleX).toBe(BASE_SCALE)
    expect(drop.material).toBeNull()
  })
})
