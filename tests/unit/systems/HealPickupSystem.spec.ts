import { describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { HealPickupSystem } from "@/game/systems/HealPickupSystem"
import type { HealTarget } from "@/game/systems/HealPickupSystem"
import { LOOT_ATLAS_KEY } from "@/game/entities/GearDrop"
import {
  DEFAULT_HEAL_SCHEDULE,
  HEAL_ARROW_BOTTOM_MARGIN_PX,
  HEAL_ARROW_ELIXIR_TINT,
  HEAL_ARROW_ICON_GAP_PX,
  HEAL_ARROW_ICON_PX,
  HEAL_ARROW_MEAT_TINT,
  HEAL_ARROW_SIDE_MARGIN_PX,
  HEAL_ARROW_SIZE_PX,
  HEAL_ARROW_TOP_MARGIN_PX,
  ELIXIR_HERO_CLEARANCE_PX,
  ELIXIR_OFFSET_PX,
  HEAL_OBJECT_CAPACITY,
  HEAL_PICKUP_SLOTS,
  HEAL_TOUCH_RADIUS_PX,
  MEAT_HEAL_SHARE,
} from "@/data/healing.config"
import { healEntryRng, pickHealSpot } from "@/data/healPlacement.rules"
import { HERO_BODY_RADIUS } from "@/data/crowd.config"
import { LOOT_DISPLAY_PX, LOOT_TEXTURE_PX } from "@/data/groundLoot.config"
import { createObstacleField } from "@/data/obstacleCollision.rules"
import { DROP_CLEARANCE_PX, VIGNETTE_DEPTH } from "@/data/stageLooks.config"
import { WORLD_MAX_PX, WORLD_MIN_PX } from "@/data/world.config"
import type { HealEntry } from "@/types/healing"
import type { HealLootSnapshot } from "@/types/save"
import type { ObstaclePiece } from "@/types/stageLooks"
import { countSceneCreations, createSceneStub } from "../../helpers/phaserStub"

// Feature 043 T005 (FR-001 to FR-014, FR-017, FR-029; research R1-R3): the healing pickups on the
// ground, dropped by the schedule, eaten by touch, saved and restored.

const RUN_SEED = "0123456789abcdef0123456789abcdef"
const FRAME_MS = 16
const HERO_X = 0
const HERO_Y = 0

interface HeroStub extends HealTarget {
  heal: ReturnType<typeof vi.fn<(amount: number) => boolean>>
}

const makeHero = (hp = 100, maxHp = 100): HeroStub => {
  const hero: HeroStub = {
    hp,
    maxHp,
    heal: vi.fn((amount: number) => {
      const before = Math.round(hero.hp)
      hero.hp = Math.min(hero.maxHp, hero.hp + amount)
      return Math.round(hero.hp) !== before
    }),
  }
  return hero
}

interface SetupOptions {
  schedule?: readonly HealEntry[]
  collectObjects?: (out: Float32Array) => number
  overlapsObstacle?: (x: number, y: number, radius: number) => boolean
}

const setup = (options: SetupOptions = {}) => {
  const scene = createSceneStub()
  const onHealed = vi.fn<(amount: number) => void>()
  const collectObjects = options.collectObjects ?? (() => 0)
  const overlapsObstacle = options.overlapsObstacle ?? (() => false)
  const system = new HealPickupSystem({
    scene: scene as unknown as Phaser.Scene,
    schedule: options.schedule ?? DEFAULT_HEAL_SCHEDULE,
    runSeed: RUN_SEED,
    worldMin: WORLD_MIN_PX,
    worldMax: WORLD_MAX_PX,
    propBoxes: new Float32Array(0),
    overlapsObstacle,
    collectObjects,
    onHealed,
  })
  return { scene, system, onHealed, collectObjects, overlapsObstacle }
}

/** The spot `pickHealSpot` gives for entry `index` with nothing else on the field. */
const expectedSpot = (index: number, heroX = HERO_X, heroY = HERO_Y) => {
  const out = { x: 0, y: 0 }
  pickHealSpot(
    healEntryRng(RUN_SEED, index),
    {
      heroX,
      heroY,
      worldMin: WORLD_MIN_PX,
      worldMax: WORLD_MAX_PX,
      overlapsObstacle: () => false,
      propBoxes: new Float32Array(0),
      objects: new Float32Array(0),
      objectCount: 0,
    },
    out
  )
  return out
}

describe("HealPickupSystem - schedule", () => {
  it("creates exactly HEAL_PICKUP_SLOTS hidden sprites on the loot atlas, scaled like a coin pile", () => {
    const { scene } = setup()
    // Ground sprites first, then (Revision 3) one arrow and one icon sprite per slot.
    expect(scene.add.sprite).toHaveBeenCalledTimes(HEAL_PICKUP_SLOTS * 3)
    const groundCalls = scene.add.sprite.mock.calls.slice(0, HEAL_PICKUP_SLOTS)
    for (const call of groundCalls) expect(call[2]).toBe(LOOT_ATLAS_KEY)
    for (const result of scene.add.sprite.mock.results.slice(0, HEAL_PICKUP_SLOTS)) {
      const sprite = result.value
      expect(sprite.visible).toBe(false)
      expect(sprite.active).toBe(false)
      expect(sprite.scaleX).toBeCloseTo(LOOT_DISPLAY_PX / LOOT_TEXTURE_PX, 6)
    }
  })

  it("drops nothing before 120000 ms", () => {
    const { system } = setup()
    system.updateSchedule(119_999, HERO_X, HERO_Y)
    expect(system.snapshot()).toEqual([])
  })

  it("drops one meat at 120000 ms at the spot pickHealSpot gives for entry 0", () => {
    const { system } = setup()
    system.updateSchedule(120_000, HERO_X, HERO_Y)
    const spot = expectedSpot(0)
    expect(system.snapshot()).toEqual([{ type: "heal", kind: "meat", x: spot.x, y: spot.y }])
    // The same stage time again drops nothing more.
    system.updateSchedule(120_016, HERO_X, HERO_Y)
    expect(system.activeCount("meat")).toBe(1)
  })

  it("shows the meat frame, and the fallback frame when the atlas lacks it", () => {
    const withFrames = setup()
    withFrames.system.updateSchedule(120_000, HERO_X, HERO_Y)
    const shown = withFrames.scene.add.sprite.mock.results
      .map((result) => result.value)
      .filter((sprite) => sprite.visible)
    expect(shown).toHaveLength(1)
    expect(shown[0].frameName).toBe("meat")

    const noFrames = setup()
    noFrames.scene.textures.get.mockImplementation(() => ({ has: () => false }))
    const bare = new HealPickupSystem({
      scene: noFrames.scene as unknown as Phaser.Scene,
      schedule: DEFAULT_HEAL_SCHEDULE,
      runSeed: RUN_SEED,
      worldMin: WORLD_MIN_PX,
      worldMax: WORLD_MAX_PX,
      propBoxes: new Float32Array(0),
      overlapsObstacle: () => false,
      collectObjects: () => 0,
      onHealed: vi.fn(),
    })
    bare.updateSchedule(120_000, HERO_X, HERO_Y)
    const fallbackShown = noFrames.scene.add.sprite.mock.results
      .map((result) => result.value)
      .filter((sprite) => sprite.visible)
    expect(fallbackShown[0].frameName).toBe("fallback")
  })

  it("avoids objects on the ground and its own pickups when placing", () => {
    const spot = expectedSpot(0)
    const collectObjects = vi.fn((out: Float32Array) => {
      out[0] = spot.x
      out[1] = spot.y
      return 1
    })
    const { system } = setup({ collectObjects })
    system.updateSchedule(120_000, HERO_X, HERO_Y)
    const placed = system.snapshot()[0]
    expect(collectObjects).toHaveBeenCalled()
    expect(Math.hypot(placed.x - spot.x, placed.y - spot.y)).toBeGreaterThanOrEqual(40)
  })

  it("skips the 4th meat for good while 3 wait, and drops the 5th after one is eaten", () => {
    const { system } = setup({
      schedule: [
        { atMs: 120_000, kind: "meat" },
        { atMs: 130_000, kind: "meat" },
        { atMs: 140_000, kind: "meat" },
        { atMs: 150_000, kind: "meat" },
        { atMs: 160_000, kind: "meat" },
      ],
    })
    for (const time of [120_000, 130_000, 140_000, 150_000]) {
      system.updateSchedule(time, HERO_X, HERO_Y)
    }
    expect(system.activeCount("meat")).toBe(3)

    // Eat the first meat, then the 5th entry arrives.
    const first = system.snapshot()[0]
    system.updateTouch(first.x, first.y, makeHero(50))
    expect(system.activeCount("meat")).toBe(2)
    system.updateSchedule(160_000, HERO_X, HERO_Y)
    expect(system.activeCount("meat")).toBe(3)
    // The skipped 4th entry never appears later.
    system.updateSchedule(600_000, HERO_X, HERO_Y)
    expect(system.activeCount("meat")).toBe(3)
  })

  it("drops a boss elixir with 3 meats waiting", () => {
    const { system } = setup({
      schedule: [
        { atMs: 120_000, kind: "meat" },
        { atMs: 130_000, kind: "meat" },
        { atMs: 140_000, kind: "meat" },
      ],
    })
    system.updateSchedule(140_000, HERO_X, HERO_Y)
    expect(system.activeCount("meat")).toBe(3)
    system.dropElixir(500, 500, HERO_X, HERO_Y)
    expect(system.activeCount("elixir")).toBe(1)
  })

  it("follows a custom schedule and nothing at the default times (US6 scenario 2, FR-029)", () => {
    const { system } = setup({
      schedule: [
        { atMs: 180_000, kind: "meat" },
        { atMs: 480_000, kind: "elixir" },
      ],
    })
    // The default times 120000 and 179999 are before the custom first entry.
    system.updateSchedule(120_000, HERO_X, HERO_Y)
    system.updateSchedule(179_999, HERO_X, HERO_Y)
    expect(system.snapshot()).toEqual([])
    system.updateSchedule(240_000, HERO_X, HERO_Y)
    expect(system.snapshot().map((pickup) => pickup.kind)).toEqual(["meat"])
    system.updateSchedule(420_000, HERO_X, HERO_Y)
    expect(system.snapshot()).toHaveLength(1)
    system.updateSchedule(480_000, HERO_X, HERO_Y)
    expect(
      system
        .snapshot()
        .map((pickup) => pickup.kind)
        .sort()
    ).toEqual(["elixir", "meat"])
  })

  it("keeps a pickup on the ground for as long as the stage runs (FR-010)", () => {
    const { system } = setup({ schedule: [{ atMs: 120_000, kind: "meat" }] })
    system.updateSchedule(120_000, HERO_X, HERO_Y)
    system.updateSchedule(720_000, HERO_X, HERO_Y)
    system.updateTouch(5_000, 5_000, makeHero(50))
    expect(system.activeCount("meat")).toBe(1)
  })

  it("drops entries one by one when a frame passes several (a long hitch)", () => {
    const { system } = setup()
    system.updateSchedule(250_000, HERO_X, HERO_Y)
    expect(system.activeCount("meat")).toBe(2)
  })
})

describe("HealPickupSystem - touch", () => {
  const dropOne = (hero: HeroStub) => {
    const made = setup({ schedule: [{ atMs: 120_000, kind: "meat" }] })
    made.system.updateSchedule(120_000, HERO_X, HERO_Y)
    const pickup = made.system.snapshot()[0]
    return { ...made, pickup, hero }
  }

  it("heals 30% at 50% HP, reports it, and removes the pickup", () => {
    const hero = makeHero(50, 100)
    const { system, onHealed, pickup } = dropOne(hero)
    system.updateTouch(pickup.x, pickup.y, hero)
    expect(hero.hp).toBeCloseTo(50 + 100 * MEAT_HEAL_SHARE, 6)
    expect(onHealed).toHaveBeenCalledWith(100 * MEAT_HEAL_SHARE)
    expect(system.activeCount("meat")).toBe(0)
  })

  it("consumes it at full HP with amount 0 (FR-014)", () => {
    const hero = makeHero(100, 100)
    const { system, onHealed, pickup } = dropOne(hero)
    system.updateTouch(pickup.x, pickup.y, hero)
    expect(onHealed).toHaveBeenCalledWith(0)
    expect(system.activeCount("meat")).toBe(0)
  })

  it("does not read the pickup radius: a hero 30 px away eats nothing", () => {
    const hero = makeHero(50, 100) as HeroStub & { pickupRadius: number }
    hero.pickupRadius = 10_000
    const { system, onHealed, pickup } = dropOne(hero)
    expect(30).toBeGreaterThan(HERO_BODY_RADIUS + HEAL_TOUCH_RADIUS_PX)
    system.updateTouch(pickup.x + 30, pickup.y, hero)
    expect(onHealed).not.toHaveBeenCalled()
    expect(system.activeCount("meat")).toBe(1)
  })

  it("eats a meat while the schedule step is not called (a boss fight)", () => {
    const hero = makeHero(40, 100)
    const { system, pickup } = dropOne(hero)
    for (let frame = 0; frame < 10; frame++) system.updateTouch(pickup.x, pickup.y, hero)
    expect(system.activeCount("meat")).toBe(0)
    expect(hero.hp).toBeCloseTo(70, 6)
  })

  it("consumes nothing for a dead hero", () => {
    const hero = makeHero(0, 100)
    const { system, onHealed, pickup } = dropOne(hero)
    system.updateTouch(pickup.x, pickup.y, hero)
    expect(onHealed).not.toHaveBeenCalled()
    expect(hero.heal).not.toHaveBeenCalled()
    expect(system.activeCount("meat")).toBe(1)
  })

  it("an elixir restores all missing HP", () => {
    const { system, onHealed } = setup()
    const hero = makeHero(10, 100)
    system.dropElixir(500, 500, HERO_X, HERO_Y)
    const elixir = system.snapshot()[0]
    system.updateTouch(elixir.x, elixir.y, hero)
    expect(hero.hp).toBe(100)
    expect(onHealed).toHaveBeenCalledWith(90)
  })
})

describe("HealPickupSystem - boss elixir", () => {
  it("puts the elixir at bossX - 48 when the hero is elsewhere", () => {
    const { system } = setup()
    system.dropElixir(300, 200, 0, 0)
    expect(system.snapshot()).toEqual([
      { type: "heal", kind: "elixir", x: 300 - ELIXIR_OFFSET_PX, y: 200 },
    ])
  })

  it("puts it below the chest when the hero stands on bossX - 48", () => {
    const { system } = setup()
    system.dropElixir(300, 200, 300 - ELIXIR_OFFSET_PX, 200)
    expect(system.snapshot()).toEqual([
      { type: "heal", kind: "elixir", x: 300, y: 200 + ELIXIR_OFFSET_PX },
    ])
  })

  it("falls through to above, then to the first candidate, when the hero is close to the others", () => {
    const { system } = setup()
    // Hero between the first and second candidates and close to both: the third wins if it is clear.
    const heroX = 300 - ELIXIR_OFFSET_PX / 2
    const heroY = 200 + ELIXIR_OFFSET_PX / 2
    system.dropElixir(300, 200, heroX, heroY)
    const first = system.snapshot()[0]
    expect(Math.hypot(first.x - heroX, first.y - heroY)).toBeGreaterThanOrEqual(
      ELIXIR_HERO_CLEARANCE_PX
    )
    expect(first.y).toBe(200 - ELIXIR_OFFSET_PX)
  })

  it("is ignored when no slot is free", () => {
    const { system } = setup()
    for (let drop = 0; drop < HEAL_PICKUP_SLOTS + 2; drop++) system.dropElixir(drop * 60, 0, 0, 900)
    expect(system.snapshot()).toHaveLength(HEAL_PICKUP_SLOTS)
  })
})

describe("HealPickupSystem - obstacles", () => {
  const ROCK: ObstaclePiece = {
    frame: "rock",
    weight: 1,
    shape: { offsetX: 0, offsetY: 0, halfWidth: 30, halfHeight: 20, cornerRadius: 6 },
  }
  const rockField = () =>
    createObstacleField([{ x: 1000, y: 1000, pieceIndex: 0, flipX: false }], [ROCK])
  const distanceToRock = (point: { x: number; y: number }): number => {
    const deltaX = Math.max(Math.abs(point.x - 1000) - 24, 0)
    const deltaY = Math.max(Math.abs(point.y - 1000) - 14, 0)
    return Math.hypot(deltaX, deltaY) - 6
  }

  it("pushes an elixir dropped inside a rock out of it", () => {
    const { system } = setup()
    system.setObstacles(rockField())
    system.dropElixir(1004 + ELIXIR_OFFSET_PX, 1003, 0, 0)
    expect(distanceToRock(system.snapshot()[0])).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX - 1e-6)
  })

  it("pushes a restored pickup out, and resolveObstacles moves one the field now covers", () => {
    const { system } = setup()
    system.restore([{ type: "heal", kind: "meat", x: 1004, y: 1003 }])
    // Without a field the saved point stays.
    expect(system.snapshot()[0]).toMatchObject({ x: 1004, y: 1003 })
    system.setObstacles(rockField())
    system.resolveObstacles()
    expect(distanceToRock(system.snapshot()[0])).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX - 1e-6)
    system.setObstacles(null)
    expect(() => system.resolveObstacles()).not.toThrow()
  })
})

describe("HealPickupSystem - save, restore, resume and jump", () => {
  it("round-trips a snapshot onto a fresh system", () => {
    const first = setup()
    first.system.updateSchedule(240_000, HERO_X, HERO_Y)
    first.system.dropElixir(700, -300, 0, 0)
    const saved = first.system.snapshot()
    expect(saved).toHaveLength(3)

    const second = setup()
    second.system.restore(saved)
    expect(second.system.snapshot()).toEqual(saved)
    expect(second.system.activeCount("meat")).toBe(2)
    expect(second.system.activeCount("elixir")).toBe(1)
  })

  it("drops a malformed entry and any entry beyond the slots", () => {
    const { system } = setup()
    const entries = [
      { type: "heal", kind: "bacon", x: 1, y: 2 },
      { type: "heal", kind: "meat", x: Number.NaN, y: 2 },
      { type: "heal", kind: "meat", x: 1, y: Number.POSITIVE_INFINITY },
      { type: "heal", kind: "meat", x: 10, y: 20 },
    ] as unknown as HealLootSnapshot[]
    system.restore(entries)
    expect(system.snapshot()).toEqual([{ type: "heal", kind: "meat", x: 10, y: 20 }])

    const crowded = setup()
    const many: HealLootSnapshot[] = Array.from({ length: HEAL_PICKUP_SLOTS + 3 }, (_, index) => ({
      type: "heal",
      kind: "elixir",
      x: index,
      y: 0,
    }))
    crowded.system.restore(many)
    expect(crowded.system.snapshot()).toHaveLength(HEAL_PICKUP_SLOTS)
  })

  it("rebuilds the cursor from stage time: entries already due are not dropped again (SC-009)", () => {
    const { system } = setup()
    system.setCursorFromStageTime(250_000)
    system.updateSchedule(250_000, HERO_X, HERO_Y)
    expect(system.snapshot()).toEqual([])
    system.updateSchedule(420_000, HERO_X, HERO_Y)
    expect(system.activeCount("meat")).toBe(1)
  })

  it("a jump past two entries drops neither, and the next entry still drops", () => {
    const { system } = setup()
    system.jumpTo(300_000)
    system.updateSchedule(300_000, HERO_X, HERO_Y)
    expect(system.snapshot()).toEqual([])
    system.updateSchedule(420_000, HERO_X, HERO_Y)
    expect(system.activeCount("meat")).toBe(1)
  })

  it("a jump to exactly an entry time still drops that entry", () => {
    const { system } = setup()
    system.jumpTo(240_000)
    system.updateSchedule(240_000, HERO_X, HERO_Y)
    expect(system.activeCount("meat")).toBe(1)
  })

  it("clear hides every pickup", () => {
    const { system, scene } = setup()
    system.updateSchedule(240_000, HERO_X, HERO_Y)
    system.dropElixir(700, 0, 0, 0)
    system.clear()
    expect(system.snapshot()).toEqual([])
    const visible = scene.add.sprite.mock.results.filter((result) => result.value.visible)
    expect(visible).toHaveLength(0)
  })
})

describe("HealPickupSystem - allocation guard", () => {
  it("creates no objects, tweens or timers when nothing is due and in the touch step", () => {
    const { scene, system } = setup()
    const hero = makeHero(50, 100)
    system.updateSchedule(120_000, HERO_X, HERO_Y)
    const creationsBefore = countSceneCreations(scene)
    for (let frame = 0; frame < 1_000; frame++) {
      system.updateSchedule(121_000 + frame * FRAME_MS, HERO_X, HERO_Y)
      system.updateTouch(3_000, 3_000, hero)
    }
    expect(countSceneCreations(scene)).toBe(creationsBefore)
  })

  it("uses an object buffer of HEAL_OBJECT_CAPACITY points and never reads past it", () => {
    const seen: number[] = []
    const { system } = setup({
      collectObjects: (out) => {
        seen.push(out.length)
        return 0
      },
    })
    system.updateSchedule(120_000, HERO_X, HERO_Y)
    expect(seen[0]).toBe(HEAL_OBJECT_CAPACITY * 2)
  })
})

// Revision 3 (FR-032, SC-010): the edge arrow of an off-screen pickup.

const SCREEN_WIDTH = 390
const SCREEN_HEIGHT = 844
const HERO_SCREEN_X = SCREEN_WIDTH / 2
const HERO_SCREEN_Y = SCREEN_HEIGHT / 2
const ARROW_KEY = "heal-arrow"

/** A view of the screen size with the hero at its centre. */
const viewAround = (heroX: number, heroY: number) => ({
  left: heroX - HERO_SCREEN_X,
  top: heroY - HERO_SCREEN_Y,
  right: heroX + HERO_SCREEN_X,
  bottom: heroY + HERO_SCREEN_Y,
})

const arrowsOf = (scene: ReturnType<typeof createSceneStub>) =>
  scene.add.sprite.mock.calls
    .map((call, index) => ({ call, sprite: scene.add.sprite.mock.results[index].value }))
    .filter((entry) => entry.call[2] === ARROW_KEY)
    .map((entry) => entry.sprite)

const iconsOf = (scene: ReturnType<typeof createSceneStub>) =>
  scene.add.sprite.mock.calls
    .map((call, index) => ({ call, sprite: scene.add.sprite.mock.results[index].value }))
    .slice(HEAL_PICKUP_SLOTS)
    .filter((entry) => entry.call[2] === LOOT_ATLAS_KEY)
    .map((entry) => entry.sprite)

const updateArrowsFor = (system: HealPickupSystem, heroX: number, heroY: number) =>
  system.updateArrows(viewAround(heroX, heroY), heroX, heroY, SCREEN_WIDTH, SCREEN_HEIGHT)

const restoreMeat = (system: HealPickupSystem, x: number, y: number) =>
  system.restore([{ type: "heal", kind: "meat", x, y }])

describe("HealPickupSystem - edge arrows", () => {
  it("creates one hidden, screen-fixed arrow and icon per slot above the vignette", () => {
    const { scene } = setup()
    const arrows = arrowsOf(scene)
    const icons = iconsOf(scene)
    expect(arrows).toHaveLength(HEAL_PICKUP_SLOTS)
    expect(icons).toHaveLength(HEAL_PICKUP_SLOTS)
    for (const sprite of [...arrows, ...icons]) {
      expect(sprite.visible).toBe(false)
      expect(sprite.scrollFactorX).toBe(0)
      expect(sprite.scrollFactorY).toBe(0)
      expect(sprite.depth).toBe(VIGNETTE_DEPTH + 1)
    }
    for (const icon of icons) {
      expect(icon.displayWidth).toBe(HEAL_ARROW_ICON_PX)
      expect(icon.displayHeight).toBe(HEAL_ARROW_ICON_PX)
    }
  })

  it("draws the arrow texture once, HEAL_ARROW_SIZE_PX wide", () => {
    const { scene } = setup()
    expect(scene.make.graphics).toHaveBeenCalledTimes(1)
    const generator = scene.make.graphics.mock.results[0].value
    expect(generator.generateTexture).toHaveBeenCalledWith(
      ARROW_KEY,
      HEAL_ARROW_SIZE_PX,
      HEAL_ARROW_SIZE_PX
    )
  })

  it("shows exactly one arrow inside the margins, pointing at an off-view meat", () => {
    const { scene, system } = setup()
    restoreMeat(system, 1_500, 800)
    updateArrowsFor(system, 1_000, 800)
    const shownArrows = arrowsOf(scene).filter((sprite) => sprite.visible)
    const shownIcons = iconsOf(scene).filter((sprite) => sprite.visible)
    expect(shownArrows).toHaveLength(1)
    expect(shownIcons).toHaveLength(1)
    const arrow = shownArrows[0]
    expect(arrow.x).toBeCloseTo(SCREEN_WIDTH - HEAL_ARROW_SIDE_MARGIN_PX, 4)
    expect(arrow.y).toBeCloseTo(HERO_SCREEN_Y, 4)
    expect(arrow.rotation).toBeCloseTo(0, 6)
    expect(arrow.y).toBeGreaterThanOrEqual(HEAL_ARROW_TOP_MARGIN_PX)
    expect(arrow.y).toBeLessThanOrEqual(SCREEN_HEIGHT - HEAL_ARROW_BOTTOM_MARGIN_PX)
    const icon = shownIcons[0]
    expect(arrow.x - icon.x).toBeCloseTo(HEAL_ARROW_ICON_GAP_PX, 4)
    expect(icon.y).toBeCloseTo(arrow.y, 4)
    expect(icon.frameName).toBe("meat")
  })

  it("points within 1 degree at a meat up and to the left", () => {
    const { scene, system } = setup()
    restoreMeat(system, 400, 200)
    updateArrowsFor(system, 1_000, 800)
    const arrow = arrowsOf(scene).filter((sprite) => sprite.visible)[0]
    const expected = Math.atan2(200 - 800, 400 - 1_000)
    const diff = Math.abs(
      Math.atan2(Math.sin(arrow.rotation - expected), Math.cos(arrow.rotation - expected))
    )
    expect(diff * (180 / Math.PI)).toBeLessThan(1)
  })

  it("hides the arrow in the same call once the meat is in view", () => {
    const { scene, system } = setup()
    restoreMeat(system, 1_500, 800)
    updateArrowsFor(system, 1_000, 800)
    expect(arrowsOf(scene).filter((sprite) => sprite.visible)).toHaveLength(1)
    updateArrowsFor(system, 1_400, 800)
    expect(arrowsOf(scene).filter((sprite) => sprite.visible)).toHaveLength(0)
    expect(iconsOf(scene).filter((sprite) => sprite.visible)).toHaveLength(0)
  })

  it("hides the arrow when the meat is eaten", () => {
    const { scene, system } = setup()
    const hero = makeHero(50, 100)
    restoreMeat(system, 1_500, 800)
    updateArrowsFor(system, 1_000, 800)
    system.updateTouch(1_500, 800, hero)
    updateArrowsFor(system, 1_000, 800)
    expect(arrowsOf(scene).filter((sprite) => sprite.visible)).toHaveLength(0)
    expect(iconsOf(scene).filter((sprite) => sprite.visible)).toHaveLength(0)
  })

  it("hide and clear hide the arrow and icon without another updateArrows call", () => {
    const { scene, system } = setup()
    const hero = makeHero(50, 100)
    restoreMeat(system, 1_500, 800)
    restoreMeat(system, 1_600, 900)
    updateArrowsFor(system, 1_000, 800)
    expect(arrowsOf(scene).filter((sprite) => sprite.visible)).toHaveLength(2)
    system.updateTouch(1_500, 800, hero)
    expect(arrowsOf(scene).filter((sprite) => sprite.visible)).toHaveLength(1)
    system.clear()
    expect(arrowsOf(scene).filter((sprite) => sprite.visible)).toHaveLength(0)
    expect(iconsOf(scene).filter((sprite) => sprite.visible)).toHaveLength(0)
  })

  it("tints a meat arrow warm orange and an elixir arrow light blue, with the elixir frame", () => {
    const { scene, system } = setup()
    restoreMeat(system, 1_500, 800)
    system.dropElixir(500, 800, 1_000, 800)
    updateArrowsFor(system, 1_000, 800)
    const shown = arrowsOf(scene).filter((sprite) => sprite.visible)
    expect(shown).toHaveLength(2)
    const tints = shown.map((sprite) => sprite.tint).sort()
    expect(tints).toEqual([HEAL_ARROW_ELIXIR_TINT, HEAL_ARROW_MEAT_TINT].sort())
    const frames = iconsOf(scene)
      .filter((sprite) => sprite.visible)
      .map((sprite) => sprite.frameName)
      .sort()
    expect(frames).toEqual(["elixir", "meat"])
  })

  it("draws the arrow texture only once for a second system on the same scene (restart)", () => {
    const { scene } = setup()
    new HealPickupSystem({
      scene: scene as unknown as Phaser.Scene,
      schedule: DEFAULT_HEAL_SCHEDULE,
      runSeed: RUN_SEED,
      worldMin: WORLD_MIN_PX,
      worldMax: WORLD_MAX_PX,
      propBoxes: new Float32Array(0),
      overlapsObstacle: () => false,
      collectObjects: () => 0,
      onHealed: vi.fn(),
    })
    expect(scene.make.graphics).toHaveBeenCalledTimes(1)
  })

  it("shows nothing with no pickup on the ground", () => {
    const { scene, system } = setup()
    updateArrowsFor(system, 1_000, 800)
    expect(arrowsOf(scene).filter((sprite) => sprite.visible)).toHaveLength(0)
  })

  it("creates nothing per updateArrows call", () => {
    const { scene, system } = setup()
    restoreMeat(system, 1_500, 800)
    restoreMeat(system, 100, 100)
    const creationsBefore = countSceneCreations(scene)
    for (let frame = 0; frame < 1_000; frame++) {
      updateArrowsFor(system, 1_000 + (frame % 50), 800)
    }
    expect(countSceneCreations(scene)).toBe(creationsBefore)
  })
})
