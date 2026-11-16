import { describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import type { CharacterStats } from "@/types/character"
import type { HeroRigFile, PartsFile } from "@/types/heroArt"
import { RUN_DRAW_SCALE, WEAPON_ART, WEAPON_IMAGE_PX } from "@/data/heroArt.config"
import { THROWN_BOW_HEIGHT_PX } from "@/data/specialSkills.config"
import { HERO_BODY_RADIUS } from "@/data/crowd.config"
import { ITEM_GLOW_DISTANCE } from "@/game/entities/player/HeroItemGlow"
import { PARTS_JSON_KEY, RUN_ATLAS_KEY, rigJsonKey, weaponTextureKey } from "@/heroArt/assets"
import { Player } from "@/game/entities/Player"
import { createItem } from "@/data/itemFactory"
import { getGlowStep } from "@/styles/tokens"
import { toItemId } from "@/types/ids"
import type { Item } from "@/types/item"
import { FIXTURE_ATLAS_SCALE, fakeParts, fakeRig } from "../../helpers/heroArtStub"
import warriorRig from "@/assets/heroes/warrior.rig.json"
import mageRig from "@/assets/heroes/mage.rig.json"
import archerRig from "@/assets/heroes/archer.rig.json"
import runAtlas from "@/assets/heroes/run-atlas.json"

const realRigs = { warrior: warriorRig, mage: mageRig, archer: archerRig }
const realRunAtlas = runAtlas as unknown as { meta: { scale: number } }

// Feature 017 (W4 of the T013-T016 review): the Player constructor wiring, with a fake scene. The
// wiring is checked through what the fakes receive, not by mocking the collaborators. Rewritten at
// T049 (feature 017: art source change, R19): one rig file and parts.json from the caches.

const ATLAS_SCALE = FIXTURE_ATLAS_SCALE

const STATS: CharacterStats = {
  hp: 100,
  atk: 10,
  def: 1,
  moveSpeed: 100,
  attackSpeed: 1,
  critChance: 0,
  critDmg: 1.5,
  pickupRadius: 40,
} as CharacterStats

const addGlowCalls: unknown[][] = []

const fakeGameObject = () => {
  const object: Record<string, unknown> = { list: [], body: null, filters: null }
  object.enableFilters = vi.fn(() => {
    object.filters = {
      internal: {
        addGlow: vi.fn((...args: unknown[]) => {
          addGlowCalls.push(args)
          return { setPaddingOverride: vi.fn() }
        }),
        remove: vi.fn(),
      },
    }
  })
  for (const method of [
    "add",
    "setVisible",
    "setSize",
    "setDepth",
    "setFrame",
    "setPosition",
    "setRotation",
    "setScale",
    "setAlpha",
    "setOrigin",
    "setTexture",
    "setTint",
    "setTintMode",
    "clearTint",
    "destroy",
  ]) {
    object[method] = vi.fn(() => object)
  }
  return object
}

type Cached = Record<string, HeroRigFile | PartsFile | undefined>

const createScene = (loaded: Cached) => {
  const body = { setCircle: vi.fn(), setAllowGravity: vi.fn(), setImmovable: vi.fn(), offset: {} }
  const containers: Record<string, unknown>[] = []
  const sprites: Array<{ key: string; object: Record<string, unknown> }> = []
  const scene = {
    tweens: { add: vi.fn(() => ({ stop: vi.fn(), remove: vi.fn() })) },
    cache: { json: { get: vi.fn((key: string) => loaded[key]) } },
    textures: {
      get: vi.fn(() => ({ customData: { meta: { scale: ATLAS_SCALE } } })),
    },
    add: {
      container: vi.fn(() => {
        const container = fakeGameObject()
        containers.push(container)
        return container
      }),
      sprite: vi.fn((_x: number, _y: number, key: string) => {
        const object = fakeGameObject()
        sprites.push({ key, object })
        return object
      }),
    },
    physics: {
      add: {
        existing: vi.fn((target: Record<string, unknown>) => {
          target.body = body
        }),
      },
    },
  }
  return { scene, body, containers, sprites }
}

const allFiles = (): Cached => ({
  [rigJsonKey("warrior")]: fakeRig("warrior"),
  [rigJsonKey("archer")]: fakeRig("archer"),
  [rigJsonKey("mage")]: fakeRig("mage"),
  [PARTS_JSON_KEY]: fakeParts(),
})

const sword = (level: number): Item => ({
  ...createItem({ id: toItemId("sword"), baseId: "dex_sword", rarity: "common" }),
  level,
})

describe("new Player(scene, ...)", () => {
  it("keeps critChance and critDmg as given and caps critRollChance at 50% (feature 036)", () => {
    const { scene } = createScene(allFiles())
    const player = new Player(
      scene as unknown as Phaser.Scene,
      0,
      0,
      { ...STATS, critChance: 0.67, critDmg: 2.96 } as CharacterStats,
    )

    expect(player.critChance).toBe(0.67)
    expect(player.critDmg).toBe(2.96)
    expect(player.critRollChance).toBe(0.5)
  })

  it("reads its hero's rig file and parts.json from the JSON cache, and no other hero's rig", () => {
    const { scene } = createScene(allFiles())

    new Player(scene as unknown as Phaser.Scene, 0, 0, STATS, "archer")

    const keys = scene.cache.json.get.mock.calls.map((call) => call[0])
    expect(keys.sort()).toEqual([rigJsonKey("archer"), PARTS_JSON_KEY].sort())
  })

  it("centres the physics body at construction (offset 0, R19.4)", () => {
    const { scene, body } = createScene(allFiles())

    new Player(scene as unknown as Phaser.Scene, 0, 0, STATS)

    expect(body.setCircle).toHaveBeenCalledWith(HERO_BODY_RADIUS, 0, 0)
  })

  it("builds the rig for the given hero from its own file", () => {
    const files = allFiles()
    const archer = files[rigJsonKey("archer")] as HeroRigFile
    archer.armorBounds = { minX: -5, minY: -1, maxX: 5, maxY: 1 }
    const { scene } = createScene(files)

    const player = new Player(scene as unknown as Phaser.Scene, 0, 0, STATS, "archer")

    const armorCopy = player.armorContainer as unknown as { setSize: ReturnType<typeof vi.fn> }
    const [width] = armorCopy.setSize.mock.calls[0] as [number, number]
    expect(width).toBeCloseTo(2 * 5 * ATLAS_SCALE * RUN_DRAW_SCALE + 2 * ITEM_GLOW_DISTANCE, 6)
  })

  it("reads the atlas scale from the run atlas texture", () => {
    const { scene } = createScene(allFiles())

    const player = new Player(scene as unknown as Phaser.Scene, 0, 0, STATS)

    expect(scene.textures.get).toHaveBeenCalledWith(RUN_ATLAS_KEY)
    // The glow copy is sized from armorBounds (the fixture's widest side: 40 rig units) x atlas
    // scale x draw scale
    const armorCopy = player.armorContainer as unknown as { setSize: ReturnType<typeof vi.fn> }
    const [width] = armorCopy.setSize.mock.calls[0] as [number, number]
    expect(width).toBeCloseTo(2 * 40 * ATLAS_SCALE * RUN_DRAW_SCALE + 2 * ITEM_GLOW_DISTANCE, 6)
  })

  it("exposes visualCentreOffsetY: the middle of the rig's idleBounds y x the rig's px per unit", () => {
    const files = allFiles()
    ;(files[rigJsonKey("archer")] as HeroRigFile).idleBounds = {
      minX: -1,
      minY: -300,
      maxX: 1,
      maxY: 100,
    }
    const { scene } = createScene(files)

    const archer = new Player(scene as unknown as Phaser.Scene, 0, 0, STATS, "archer")
    const warrior = new Player(scene as unknown as Phaser.Scene, 0, 0, STATS, "warrior")

    // Archer: (-300 + 100) / 2 = -100 rig units; warrior: the fixture's (-200 + 0) / 2 = -100
    expect(archer.visualCentreOffsetY).toBeCloseTo(-100 * ATLAS_SCALE * RUN_DRAW_SCALE, 9)
    expect(warrior.visualCentreOffsetY).toBeCloseTo(-100 * ATLAS_SCALE * RUN_DRAW_SCALE, 9)
  })

  it.each([
    ["warrior", -15.48],
    ["mage", -15.48],
    ["archer", -15.14],
  ])("the real %s rig puts the drawn centre %f px above the container", (heroId, expected) => {
    const rigFile = (realRigs as unknown as Record<string, HeroRigFile>)[heroId]
    const atlasScale = realRunAtlas.meta.scale
    const files = allFiles()
    ;(files[rigJsonKey(heroId as "warrior")] as HeroRigFile).idleBounds = rigFile.idleBounds
    const { scene } = createScene(files)
    scene.textures.get.mockImplementation(() => ({ customData: { meta: { scale: atlasScale } } }))

    const player = new Player(scene as unknown as Phaser.Scene, 0, 0, STATS, heroId)

    expect(player.visualCentreOffsetY).toBeCloseTo(expected, 2)
  })

  it("hands the swing's offset object to the rig", () => {
    const { scene } = createScene(allFiles())
    const player = new Player(scene as unknown as Phaser.Scene, 0, 0, STATS)
    const swing = (player as unknown as { swing: { offset: { x: number } } }).swing
    player.updateAppearance({ inventory: [sword(0)], equipped: { weapon: sword(0).id } })
    const weapon = player.weaponSprite as unknown as { setPosition: ReturnType<typeof vi.fn> }
    const lastX = () => weapon.setPosition.mock.calls.at(-1)?.[0] as number

    player.move({ x: 0, y: 0 }, 16, -1000, 1000)
    const restX = lastX()
    swing.offset.x = 7
    player.move({ x: 0, y: 0 }, 16, -1000, 1000)

    // The sword is not flipped (the art faces right), so the swing x moves it as is
    expect(lastX() - restX).toBeCloseTo(7, 6)
  })

  it("hands the rig's weaponBaseScale to the item glow and exposes it as a getter", () => {
    const { scene } = createScene(allFiles())
    addGlowCalls.length = 0
    const player = new Player(scene as unknown as Phaser.Scene, 0, 0, STATS)
    const item = sword(6)

    player.updateAppearance({ inventory: [item], equipped: { weapon: item.id } })

    const baseScale = WEAPON_ART.sword.heightPx / 256
    expect(player.weaponBaseScale).toBe(baseScale)
    const step = getGlowStep(6)
    expect(addGlowCalls).toHaveLength(1)
    // addGlow(color, outer strength, inner strength, scale, ...): scale undoes the base scale
    expect(addGlowCalls[0][0]).toBe(step?.phaserColor)
    expect(addGlowCalls[0][3]).toBeCloseTo(1 / baseScale, 9)
  })

  it("rebuilds the weapon glow with the new base scale when the weapon type changes at one step", () => {
    const original = { ...WEAPON_ART }
    try {
      WEAPON_ART.sword = { ...WEAPON_ART.sword, heightPx: 32 }
      WEAPON_ART.bow = { ...WEAPON_ART.bow, heightPx: 64 }
      const { scene } = createScene(allFiles())
      addGlowCalls.length = 0
      const player = new Player(scene as unknown as Phaser.Scene, 0, 0, STATS)
      const swordItem = sword(9)
      const bowItem: Item = {
        ...createItem({ id: toItemId("bow"), baseId: "dex_bow", rarity: "common" }),
        level: 9,
      }

      player.updateAppearance({ inventory: [swordItem], equipped: { weapon: swordItem.id } })
      player.updateAppearance({ inventory: [bowItem], equipped: { weapon: bowItem.id } })

      expect(addGlowCalls).toHaveLength(2)
      // The looks are applied before the glow, so each glow already has its own weapon's scale
      expect(addGlowCalls[0][3]).toBeCloseTo(256 / 32, 9)
      expect(addGlowCalls[1][3]).toBeCloseTo(256 / 64, 9)
    } finally {
      Object.assign(WEAPON_ART, original)
    }
  })

  it("has no facing field left on the Player (the mirror is the rig's, R19.4)", () => {
    const { scene } = createScene(allFiles())

    const player = new Player(scene as unknown as Phaser.Scene, 0, 0, STATS)

    expect("facingX" in player).toBe(false)
    expect("facing" in player).toBe(false)
  })

  it("throws when the hero's rig file is not loaded", () => {
    const files = allFiles()
    delete files[rigJsonKey("mage")]
    const { scene } = createScene(files)

    expect(() => new Player(scene as unknown as Phaser.Scene, 0, 0, STATS, "mage")).toThrow(/mage/)
  })

  it("does not need the other heroes' rig files", () => {
    const files = allFiles()
    delete files[rigJsonKey("mage")]
    const { scene } = createScene(files)

    expect(() => new Player(scene as unknown as Phaser.Scene, 0, 0, STATS, "warrior")).not.toThrow()
  })

  it("throws when parts.json is not loaded", () => {
    const files = allFiles()
    delete files[PARTS_JSON_KEY]
    const { scene } = createScene(files)

    expect(() => new Player(scene as unknown as Phaser.Scene, 0, 0, STATS)).toThrow(/parts/)
  })

  // Feature 027 T011 (FR-020; research R3): the Archer's thrown bow
  describe("the thrown bow (feature 027)", () => {
    const bowItem = (level: number): Item => ({
      ...createItem({ id: toItemId("bow"), baseId: "dex_bow", rarity: "common" }),
      level,
    })

    it("builds one hidden thrown bow for the Archer: bow texture, origin 0.5, its own scale, last child of the container", () => {
      const { scene, sprites } = createScene(allFiles())

      const player = new Player(scene as unknown as Phaser.Scene, 0, 0, STATS, "archer")

      const thrownEntries = sprites.filter((entry) => entry.key === weaponTextureKey("bow"))
      expect(thrownEntries).toHaveLength(1)
      const thrown = player.thrownWeapon as unknown as Record<string, ReturnType<typeof vi.fn>>
      expect(thrown).toBe(thrownEntries[0].object)
      expect(thrown.setOrigin).toHaveBeenCalledWith(0.5, 0.5)
      expect(thrown.setScale).toHaveBeenCalledWith(THROWN_BOW_HEIGHT_PX / WEAPON_IMAGE_PX)
      expect(thrown.setVisible).toHaveBeenCalledWith(false)
      const container = player.container as unknown as { add: ReturnType<typeof vi.fn> }
      expect(container.add.mock.calls.at(-1)?.[0]).toBe(thrown)
      // outside the mirrored parts: the rig's parts container does not hold it
      const partsContainer = container.add.mock.calls[0][0] as { add: ReturnType<typeof vi.fn> }
      for (const call of partsContainer.add.mock.calls) expect(call[0]).not.toBe(thrown)
    })

    it("builds none for the Warrior and the Mage", () => {
      for (const heroId of ["warrior", "mage"]) {
        const { scene, sprites } = createScene(allFiles())

        const player = new Player(scene as unknown as Phaser.Scene, 0, 0, STATS, heroId)

        expect(player.thrownWeapon).toBeNull()
        expect(sprites.filter((entry) => entry.key === weaponTextureKey("bow"))).toHaveLength(0)
      }
    })

    it("outlines the held and the thrown bow from +6, the thrown one at 1 / its scale", () => {
      const { scene } = createScene(allFiles())
      addGlowCalls.length = 0
      const player = new Player(scene as unknown as Phaser.Scene, 0, 0, STATS, "archer")
      const item = bowItem(6)

      player.updateAppearance({ inventory: [item], equipped: { weapon: item.id } })

      const step = getGlowStep(6)
      expect(addGlowCalls).toHaveLength(2)
      expect(addGlowCalls[0][0]).toBe(step?.phaserColor)
      expect(addGlowCalls[0][3]).toBeCloseTo(1 / (WEAPON_ART.bow.heightPx / WEAPON_IMAGE_PX), 9)
      expect(addGlowCalls[1][0]).toBe(step?.phaserColor)
      expect(addGlowCalls[1][3]).toBeCloseTo(WEAPON_IMAGE_PX / THROWN_BOW_HEIGHT_PX, 9)
    })

    it("outlines neither bow below +6", () => {
      const { scene } = createScene(allFiles())
      addGlowCalls.length = 0
      const player = new Player(scene as unknown as Phaser.Scene, 0, 0, STATS, "archer")
      const item = bowItem(5)

      player.updateAppearance({ inventory: [item], equipped: { weapon: item.id } })

      expect(addGlowCalls).toHaveLength(0)
    })

    it("destroys the thrown bow once on destroy", () => {
      const { scene } = createScene(allFiles())
      const player = new Player(scene as unknown as Phaser.Scene, 0, 0, STATS, "archer")
      const thrown = player.thrownWeapon as unknown as { destroy: ReturnType<typeof vi.fn> }

      player.destroy()

      expect(thrown.destroy).toHaveBeenCalledTimes(1)
    })
  })
})
