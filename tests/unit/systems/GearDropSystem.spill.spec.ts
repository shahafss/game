import { afterEach, describe, expect, it, vi } from "vitest"
import type { GearDropSystem } from "@/game/systems/GearDropSystem"
import type { ChestPieceContent } from "@/game/util/chestPieceContent"
import { CHEST_SPILL_MAX_DISTANCE, CHEST_SPILL_MIN_DISTANCE } from "@/data/loot.config"
import { CHEST_SPILL_REST_MS } from "@/data/groundLoot.config"
import type { RunClaim } from "@/types/api"
import type { LootReport } from "@/types/save"
import {
  CHEST_PIECE_IDENTITY,
  FRAME_MS,
  MAX_FRAMES,
  DROP_POOL_CAPACITY,
  buildItem,
  createSystem,
  gearPiece,
  materialPiece,
  runFrames,
} from "./helpers/gearDropSystemHarness"

afterEach(() => {
  vi.restoreAllMocks()
})

const aliveDrops = (system: GearDropSystem) => system.drops.filter((drop) => drop.alive)

/** Every chest or mini chest claim of the reports names its piece (a whole-chest claim never). */
const expectEveryChestClaimHasAPiece = (reports: ReadonlyArray<LootReport>): void => {
  const chestClaims: RunClaim[] = reports
    .flatMap((report) => report.claims)
    .filter((claim) => claim.kind === "chest" || claim.kind === "miniChest")
  for (const claim of chestClaims) {
    expect(Number.isInteger(claim.piece), `piece of ${JSON.stringify(claim)}`).toBe(true)
    expect(claim.piece).toBeGreaterThanOrEqual(0)
  }
}

// Feature 037 (T005; FR-002, FR-003, FR-005; research R4): a chest spills claimable chest pieces.
// Before, chest spills were visual only (feature 025) because the chest claim granted the whole
// chest when it opened; picking a piece up now claims exactly that piece and reports its content.
describe("GearDropSystem chest pieces (feature 037)", () => {
  const GOLD_PIECE = { ...CHEST_PIECE_IDENTITY, piece: 3 } as const
  const MINI_PIECE = { ...CHEST_PIECE_IDENTITY, chestKind: "mini", dropIndex: 6, piece: 1 } as const

  /** A landed piece with the hero standing on it, its rest already over. */
  const landedPiece = (
    content: ChestPieceContent,
    identity: typeof CHEST_PIECE_IDENTITY | typeof GOLD_PIECE | typeof MINI_PIECE
  ) => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const setup = createSystem()
    setup.system.spawnChestPiece(1000, 0, content, identity)
    const [drop] = aliveDrops(setup.system)
    setup.scene.tweens.__completeHeld()
    setup.system.update(CHEST_SPILL_REST_MS + 1)
    return { ...setup, drop }
  }

  const pickUp = (setup: ReturnType<typeof landedPiece>): void => {
    setup.player.container.x = setup.drop.sprite.x - 50
    setup.player.container.y = setup.drop.sprite.y
    for (let frame = 0; frame < MAX_FRAMES * 20 && setup.drop.state !== "collected"; frame++) {
      setup.system.update(FRAME_MS)
    }
  }

  it("flies a piece out of the chest within the spill distance, holding its content", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system } = createSystem()

    const spawned = system.spawnChestPiece(100, 100, materialPiece("scroll_high"), MINI_PIECE)

    expect(spawned).toBe(true)
    const [drop] = aliveDrops(system)
    expect(drop.state).toBe("spilling")
    expect(drop.material).toBe("scroll_high")
    expect(drop.item).toBeNull()
    expect(drop.currency).toBeNull()
    expect(drop.dropKind).toBe("chestPiece")
    expect(drop.chestKind).toBe("mini")
    expect(drop.dropIndex).toBe(6)
    expect(drop.piece).toBe(1)
    const distance = Math.hypot(drop.landingX - 100, drop.landingY - 100)
    expect(distance).toBeGreaterThanOrEqual(CHEST_SPILL_MIN_DISTANCE - 0.001)
    expect(distance).toBeLessThanOrEqual(CHEST_SPILL_MAX_DISTANCE + 0.001)
    expect(scene.tweens.__held.length).toBeGreaterThan(0)
  })

  it("holds an item, a gold pile or a diamond as its one content", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system } = createSystem()
    const item = buildItem()

    system.spawnChestPiece(0, 0, gearPiece(item), CHEST_PIECE_IDENTITY)
    system.spawnChestPiece(0, 0, { kind: "gold", amount: 184 }, GOLD_PIECE)
    system.spawnChestPiece(0, 0, { kind: "diamonds", amount: 3 }, GOLD_PIECE)

    const [gear, gold, diamond] = aliveDrops(system)
    expect(gear.item).toBe(item)
    expect(gear.currency).toBeNull()
    expect(gold).toMatchObject({ item: null, material: null, currency: "gold", amount: 184 })
    expect(diamond).toMatchObject({ item: null, material: null, currency: "diamonds", amount: 3 })
  })

  it("returns false (spawning nothing) when the pool is full", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system } = createSystem()
    for (let filled = 0; filled < DROP_POOL_CAPACITY; filled++) {
      expect(
        system.spawnChestPiece(0, 0, materialPiece("purity_stone"), CHEST_PIECE_IDENTITY)
      ).toBe(true)
    }
    expect(system.spawnChestPiece(0, 0, materialPiece("purity_stone"), CHEST_PIECE_IDENTITY)).toBe(
      false
    )
    expect(system.countAlive()).toBe(DROP_POOL_CAPACITY)
  })

  it("rests on the ground after landing outside the pickup radius and reports nothing", () => {
    const { system, drop, onLootCollected } = landedPiece(
      materialPiece("enhancement_stone"),
      CHEST_PIECE_IDENTITY
    )

    runFrames(system, 200)

    expect(drop.state).toBe("grounded")
    expect(onLootCollected).not.toHaveBeenCalled()
  })

  it("claims a picked gear piece with its chest, index, piece and stage time, and reports the item", () => {
    const item = buildItem()
    const setup = landedPiece(gearPiece(item), CHEST_PIECE_IDENTITY)

    pickUp(setup)

    expect(setup.onLootCollected).toHaveBeenCalledTimes(1)
    expect(setup.onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "chest", index: 4, piece: 0, stageTimeMs: 10 }],
      items: [item],
      gold: 0,
      diamonds: 0,
    })
  })

  it("claims a mini chest's material piece as miniChest and reports one unit of the material", () => {
    const setup = landedPiece(materialPiece("scroll_medium"), MINI_PIECE)

    pickUp(setup)

    expect(setup.onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "miniChest", index: 6, piece: 1, stageTimeMs: 10 }],
      items: [],
      gold: 0,
      diamonds: 0,
      materials: { scroll_medium: 1 },
    })
  })

  it("reports a gold pile's whole amount as gold, with its claim", () => {
    const setup = landedPiece({ kind: "gold", amount: 184 }, GOLD_PIECE)

    pickUp(setup)

    expect(setup.onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "chest", index: 4, piece: 3, stageTimeMs: 10 }],
      items: [],
      gold: 184,
      diamonds: 0,
    })
  })

  it("reports a diamond's amount as diamonds, with its claim", () => {
    const setup = landedPiece({ kind: "diamonds", amount: 3 }, GOLD_PIECE)

    pickUp(setup)

    expect(setup.onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "chest", index: 4, piece: 3, stageTimeMs: 10 }],
      items: [],
      gold: 0,
      diamonds: 3,
    })
  })

  it("plays the pickup flash, then releases the piece", () => {
    const setup = landedPiece(materialPiece("enhancement_stone"), CHEST_PIECE_IDENTITY)

    pickUp(setup)

    expect(setup.drop.state).toBe("collected")
    const flash = setup.scene.tweens.__held.find((tween) => tween.alpha === 0)
    expect(flash?.scaleX).toBeCloseTo(setup.drop.baseScale * 1.8)
    setup.scene.tweens.__completeHeld()
    expect(aliveDrops(setup.system)).toHaveLength(0)
  })

  it("is taken by the end-of-round pull and reported exactly once", () => {
    const { system, drop, onLootCollected } = landedPiece({ kind: "gold", amount: 40 }, GOLD_PIECE)

    system.startVictoryPull()
    for (let frame = 0; frame < MAX_FRAMES * 20 && drop.state !== "collected"; frame++) {
      system.update(FRAME_MS)
    }
    runFrames(system, 20)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected.mock.calls[0][0]).toMatchObject({ gold: 40, diamonds: 0 })
  })

  it("collectAllNow claims every remaining piece once, sums gold and diamonds, and leaves none alive", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, onLootCollected } = createSystem()
    const item = buildItem()
    system.spawnChestPiece(0, 0, gearPiece(item), CHEST_PIECE_IDENTITY)
    system.spawnChestPiece(0, 0, materialPiece("purity_stone"), {
      ...CHEST_PIECE_IDENTITY,
      piece: 1,
    })
    system.spawnChestPiece(
      0,
      0,
      { kind: "gold", amount: 90 },
      { ...CHEST_PIECE_IDENTITY, piece: 2 }
    )
    system.spawnChestPiece(
      0,
      0,
      { kind: "diamonds", amount: 2 },
      { ...CHEST_PIECE_IDENTITY, piece: 3 }
    )
    system.spawnChestPiece(0, 0, { kind: "gold", amount: 15 }, MINI_PIECE)

    system.collectAllNow()

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [
        { kind: "chest", index: 4, piece: 0, stageTimeMs: 10 },
        { kind: "chest", index: 4, piece: 1, stageTimeMs: 10 },
        { kind: "chest", index: 4, piece: 2, stageTimeMs: 10 },
        { kind: "chest", index: 4, piece: 3, stageTimeMs: 10 },
        { kind: "miniChest", index: 6, piece: 1, stageTimeMs: 10 },
      ],
      items: [item],
      gold: 105,
      diamonds: 2,
      materials: { purity_stone: 1 },
    })
    expect(system.countAlive()).toBe(0)
  })

  it("collectAllNow credits a lone gold pile or diamond at the victory limit (FR-005)", () => {
    for (const content of [
      { kind: "gold", amount: 77 },
      { kind: "diamonds", amount: 4 },
    ] as const) {
      vi.spyOn(Math, "random").mockReturnValue(0.5)
      const { system, onLootCollected } = createSystem()
      system.spawnChestPiece(0, 0, content, GOLD_PIECE)

      system.collectAllNow()

      expect(onLootCollected).toHaveBeenCalledTimes(1)
      expect(onLootCollected).toHaveBeenCalledWith({
        claims: [{ kind: "chest", index: 4, piece: 3, stageTimeMs: 10 }],
        items: [],
        gold: content.kind === "gold" ? 77 : 0,
        diamonds: content.kind === "diamonds" ? 4 : 0,
      })
      expect(system.countAlive()).toBe(0)
    }
  })

  it("collectAllNow counts kill drops and chest pieces together in one report", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, onLootCollected } = createSystem()
    system.spawnNextStoneDropAt(500, 500, "stone", 3)
    system.spawnChestPiece(0, 0, materialPiece("enhancement_stone"), CHEST_PIECE_IDENTITY)

    system.collectAllNow()

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    const report = onLootCollected.mock.calls[0][0]
    expect(report.materials).toEqual({ enhancement_stone: 2 })
    expect(report.claims).toEqual([
      { kind: "stone", index: 0, stageTimeMs: 3 },
      { kind: "chest", index: 4, piece: 0, stageTimeMs: 10 },
    ])
    expect(system.countAlive()).toBe(0)
  })

  it("is skipped by the stone and scroll iterators and the DEV showcase iterator", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system } = createSystem()
    system.spawnChestPiece(0, 0, materialPiece("enhancement_stone"), CHEST_PIECE_IDENTITY)
    system.spawnChestPiece(0, 0, materialPiece("scroll_low"), CHEST_PIECE_IDENTITY)
    const seen: string[] = []
    system.forEachAliveStoneDrop((material) => seen.push(material))
    system.forEachAliveScrollDrop(() => seen.push("scroll"))
    system.forEachAliveSpilledMaterial((material) => seen.push(material))
    expect(seen).toEqual([])
  })

  it("never claims a chest or mini chest without its piece (pickup, victory pull or collectAllNow)", () => {
    const reports: LootReport[] = []
    const record = (setup: { onLootCollected: ReturnType<typeof vi.fn> }) =>
      setup.onLootCollected.mock.calls.forEach(([report]) => reports.push(report as LootReport))

    const picked = landedPiece(materialPiece("scroll_low"), MINI_PIECE)
    pickUp(picked)
    record(picked)

    const pulled = landedPiece({ kind: "gold", amount: 5 }, GOLD_PIECE)
    pulled.system.startVictoryPull()
    runFrames(pulled.system, MAX_FRAMES)
    record(pulled)

    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const capped = createSystem()
    capped.system.spawnChestPiece(0, 0, gearPiece(buildItem()), CHEST_PIECE_IDENTITY)
    capped.system.spawnChestPiece(0, 0, { kind: "diamonds", amount: 1 }, MINI_PIECE)
    capped.system.collectAllNow()
    record(capped)

    expect(reports.flatMap((report) => report.claims)).toHaveLength(4)
    expectEveryChestClaimHasAPiece(reports)
  })
})

// Feature 025 T029: the dev showcase's stones and scrolls are display-only drops. Feature 037: they
// have their own kind `display` (before, they borrowed the visual-only `chestSpill` kind).
describe("GearDropSystem display-only material drop (dev showcase)", () => {
  const readDisplayMaterials = (system: GearDropSystem) => {
    const found: Array<{
      material: string
      chestIndex: number
      stageTimeMs: number
      x: number
      y: number
    }> = []
    system.forEachAliveSpilledMaterial((material, chestIndex, stageTimeMs, x, y) =>
      found.push({ material, chestIndex, stageTimeMs, x, y })
    )
    return found
  }

  it("rests exactly at the point (no scatter) holding the material, as a display drop", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.9)
    const { system } = createSystem()

    system.spawnDisplayMaterialAt(300, -200, "scroll_highest", 55)

    const [drop] = system.drops.filter((candidate) => candidate.alive)
    expect(drop.sprite.x).toBe(300)
    expect(drop.sprite.y).toBe(-200)
    expect(drop.state).toBe("grounded")
    expect(drop.material).toBe("scroll_highest")
    expect(drop.dropKind).toBe("display")
    expect(drop.stageTimeMs).toBe(55)
  })

  it("is picked up with the flash, reports nothing and moves no drop counter", () => {
    const { system, player, onLootCollected } = createSystem()
    system.spawnDisplayMaterialAt(300, 0, "purity_stone", 0)
    player.container.x = 260
    for (let frame = 0; frame < MAX_FRAMES * 20 && system.countAlive() > 0; frame++) {
      system.update(FRAME_MS)
      for (const drop of system.drops) if (drop.state === "collected") drop.reset()
    }

    expect(onLootCollected).not.toHaveBeenCalled()
    expect(system.countAlive()).toBe(0)
    // The next real scroll drop still has index 0 (a display drop does not advance the counters).
    system.spawnNextScrollDropAt(0, 0, 1)
    const [scroll] = system.drops.filter((candidate) => candidate.alive)
    expect(scroll.dropIndex).toBe(0)
  })

  it("is taken by the end-of-round pull without a report", () => {
    const { system, onLootCollected } = createSystem()
    system.spawnDisplayMaterialAt(1000, 0, "scroll_high", 0)
    const [drop] = system.drops.filter((candidate) => candidate.alive)

    system.startVictoryPull()
    for (let frame = 0; frame < MAX_FRAMES * 20 && drop.state !== "collected"; frame++) {
      system.update(FRAME_MS)
    }

    expect(drop.state).toBe("collected")
    expect(onLootCollected).not.toHaveBeenCalled()
  })

  it("collectAllNow releases it without counting it", () => {
    const { system, onLootCollected } = createSystem()
    system.spawnDisplayMaterialAt(300, 0, "scroll_low", 0)

    system.collectAllNow()

    expect(onLootCollected).not.toHaveBeenCalled()
    expect(system.countAlive()).toBe(0)
  })

  it("collectAllNow counts the other drops once and leaves the display drop out", () => {
    const { system, onLootCollected } = createSystem()
    system.spawnNextStoneDropAt(500, 500, "stone", 3)
    system.spawnDisplayMaterialAt(0, 0, "enhancement_stone", 0)

    system.collectAllNow()

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected.mock.calls[0][0].materials).toEqual({ enhancement_stone: 1 })
    expect(system.countAlive()).toBe(0)
  })

  it("is yielded by forEachAliveSpilledMaterial and by no other iterator", () => {
    const { system } = createSystem()
    system.spawnDisplayMaterialAt(40, 50, "scroll_high", 9)

    expect(readDisplayMaterials(system)).toEqual([
      { material: "scroll_high", chestIndex: 0, stageTimeMs: 9, x: 40, y: 50 },
    ])
    const seen: string[] = []
    system.forEachAliveStoneDrop((material) => seen.push(material))
    system.forEachAliveScrollDrop(() => seen.push("scroll"))
    system.forEachAliveDrop(() => seen.push("item"))
    expect(seen).toEqual([])
  })

  it("restores a saved display material grounded, without a rest, reporting nothing on pickup", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, player, onLootCollected } = createSystem()
    system.spawnSpilledMaterialFromSave(1000, 0, "purity_stone", {
      dropKind: "display",
      dropIndex: 0,
      stageTimeMs: 7,
    })
    const [drop] = aliveDrops(system)
    expect(drop.dropKind).toBe("display")
    expect(drop.material).toBe("purity_stone")

    runFrames(system, 200)
    expect(drop.state).toBe("grounded")

    player.container.x = drop.sprite.x - 50
    player.container.y = drop.sprite.y
    system.update(FRAME_MS)
    expect(drop.state).toBe("pulled")
    for (let frame = 0; frame < MAX_FRAMES * 20 && drop.state !== "collected"; frame++) {
      system.update(FRAME_MS)
    }
    expect(onLootCollected).not.toHaveBeenCalled()
  })

  it("does nothing when the pool is full", () => {
    const { system } = createSystem()
    for (let count = 0; count < DROP_POOL_CAPACITY; count++) {
      system.spawnDebugItemAt(500 + count, 500, buildItem())
    }

    system.spawnDisplayMaterialAt(0, 0, "scroll_low", 0)

    expect(system.countAlive()).toBe(DROP_POOL_CAPACITY)
  })
})

// Feature 025 T031 (user's second play-test 2026-11-04; FR-015): a chest piece rests on the ground
// for CHEST_SPILL_REST_MS after landing, even inside the pickup radius, so it is always seen. The
// rest runs on the game time `update` is given (it stops with the run). Feature 037 keeps the rest
// for every piece (plan: "chest pieces keep today's auto-pull after the 1 s rest").
describe("GearDropSystem chest piece rest (feature 025 T031, FR-015)", () => {
  const IDENTITY = { ...CHEST_PIECE_IDENTITY, dropIndex: 2, stageTimeMs: 5 } as const
  const CONTENTS: Record<"item" | "material" | "gold", () => ChestPieceContent> = {
    item: () => gearPiece(buildItem()),
    material: () => materialPiece("enhancement_stone"),
    gold: () => ({ kind: "gold", amount: 30 }),
  }

  /** A piece that has landed with the hero standing on it (well inside the pickup radius). */
  const landedSpill = (kind: keyof typeof CONTENTS) => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const setup = createSystem()
    setup.system.spawnChestPiece(0, 0, CONTENTS[kind](), IDENTITY)
    const [drop] = aliveDrops(setup.system)
    setup.player.container.x = drop.landingX
    setup.player.container.y = drop.landingY
    setup.scene.tweens.__completeHeld()
    return { ...setup, drop }
  }

  it("pins the rest at about 1 s", () => {
    expect(CHEST_SPILL_REST_MS).toBe(1000)
  })

  for (const kind of ["item", "material", "gold"] as const) {
    it(`keeps a landed ${kind} piece grounded inside the pickup radius until the rest has passed, then pulls and reports it`, () => {
      const { system, drop, onLootCollected } = landedSpill(kind)

      system.update(CHEST_SPILL_REST_MS / 2)
      system.update(CHEST_SPILL_REST_MS / 2 - 1)
      expect(drop.state).toBe("grounded")
      expect(drop.sprite.visible).toBe(true)

      system.update(2)
      system.update(FRAME_MS)
      expect(drop.state).not.toBe("grounded")
      expect(onLootCollected).not.toHaveBeenCalled() // still on its way to the hero
      runFrames(system, 20)
      // Feature 037: every piece is claimed and reported on pickup (before, only items were).
      expect(onLootCollected).toHaveBeenCalledTimes(1)
      expect(onLootCollected.mock.calls[0][0].claims).toEqual([
        { kind: "chest", index: 2, piece: 0, stageTimeMs: 5 },
      ])
    })

    it(`counts the rest from the landing, not from the spawn (${kind})`, () => {
      vi.spyOn(Math, "random").mockReturnValue(0.5)
      const { scene, system, player } = createSystem()
      system.spawnChestPiece(0, 0, CONTENTS[kind](), IDENTITY)
      const [drop] = aliveDrops(system)
      player.container.x = drop.landingX
      player.container.y = drop.landingY

      runFrames(system, 200) // still flying: the stub tween has not completed
      expect(drop.state).toBe("spilling")
      scene.tweens.__completeHeld()
      system.update(FRAME_MS)
      expect(drop.state).toBe("grounded")
    })

    it(`is taken at once by the end-of-round pull during the rest (${kind})`, () => {
      const { system, drop } = landedSpill(kind)
      system.startVictoryPull()
      expect(drop.state).toBe("victoryPulled")
    })

    it(`is released and counted by collectAllNow during the rest (${kind})`, () => {
      const { system, drop, onLootCollected } = landedSpill(kind)
      system.collectAllNow()
      expect(drop.alive).toBe(false)
      expect(onLootCollected).toHaveBeenCalledTimes(1)
    })
  }

  it("takes a piece that lands during the end-of-round pull at once", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, player } = createSystem()
    system.spawnChestPiece(0, 0, CONTENTS.material(), IDENTITY)
    const [drop] = aliveDrops(system)
    player.container.x = drop.landingX
    player.container.y = drop.landingY
    system.startVictoryPull()
    scene.tweens.__completeHeld()
    system.update(FRAME_MS)
    expect(drop.state).toBe("victoryPulled")
  })

  it("does not rest a kill drop: it is pulled as soon as the hero is in range", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5) // visual-only scatter
    const { system, player } = createSystem({ dropChance: () => 0 })
    player.container.x = 60
    system.tryDropFromEnemy(0, 0, "grunt", 1000)
    expect(aliveDrops(system).length).toBeGreaterThan(0)
    system.update(FRAME_MS)
    for (const drop of aliveDrops(system)) expect(drop.state).toBe("pulled")
  })

  it("lets a restored display drop be picked up at once (it starts without a rest)", () => {
    const { system } = createSystem()
    system.spawnSpilledMaterialFromSave(60, 0, "enhancement_stone", {
      dropKind: "display",
      dropIndex: 0,
      stageTimeMs: 5,
    })
    system.update(FRAME_MS)
    expect(aliveDrops(system)[0].state).toBe("pulled")
  })

  it("does not take a resting piece by the magnet (hero in range of the pickup radius, away from the drop), then pulls it", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, player } = createSystem()
    system.spawnChestPiece(0, 0, CONTENTS.material(), IDENTITY)
    const [drop] = aliveDrops(system)
    player.pickupRadius = 5000
    player.container.x = 1500
    player.container.y = 0
    scene.tweens.__completeHeld()

    system.update(FRAME_MS)
    system.update(CHEST_SPILL_REST_MS / 2)
    expect(Math.hypot(drop.sprite.x - 1500, drop.sprite.y)).toBeGreaterThan(300)
    expect(drop.state).toBe("grounded")

    system.update(CHEST_SPILL_REST_MS)
    system.update(FRAME_MS)
    expect(drop.state).toBe("pulled")
  })

  it("still culls a resting piece off-screen like a grounded drop", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, view, player } = createSystem()
    system.spawnChestPiece(0, 0, CONTENTS.material(), IDENTITY)
    const [drop] = aliveDrops(system)
    player.container.x = 1500
    scene.tweens.__completeHeld()
    view.worldView.x = 1000
    view.worldView.y = 1000
    view.worldView.width = 100
    view.worldView.height = 100
    system.update(FRAME_MS)
    expect(drop.state).toBe("grounded")
    expect(drop.sprite.visible).toBe(false)
  })
})

// Feature 037 (T007; FR-006, research R7): chest pieces are saved only by their identity, through
// their own iterator, and restored grounded without a rest.
describe("GearDropSystem chest piece save and restore (feature 037)", () => {
  const readChestPieces = (system: GearDropSystem) => {
    const found: Array<{
      chestKind: string
      chestIndex: number
      piece: number
      stageTimeMs: number
      x: number
      y: number
    }> = []
    system.forEachAliveChestPiece((chestKind, chestIndex, piece, stageTimeMs, x, y) =>
      found.push({ chestKind, chestIndex, piece, stageTimeMs, x, y })
    )
    return found
  }

  it("leaves a chest gear piece out of the gear iterator, so it is never saved as a gear drop", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system } = createSystem()
    system.spawnChestPiece(0, 0, gearPiece(buildItem()), CHEST_PIECE_IDENTITY)
    system.spawnDebugItemAt(300, 0, buildItem())

    const kinds: string[] = []
    system.forEachAliveDrop((_item, _x, _y, dropKind) => kinds.push(dropKind))

    expect(kinds).toEqual(["debug"])
  })

  it("yields every uncollected chest piece with its identity, at its landing point while it flies", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system } = createSystem()
    system.spawnChestPiece(100, 100, gearPiece(buildItem()), CHEST_PIECE_IDENTITY)
    system.spawnChestPiece(
      100,
      100,
      { kind: "gold", amount: 9 },
      {
        ...CHEST_PIECE_IDENTITY,
        chestKind: "mini",
        dropIndex: 7,
        piece: 3,
        stageTimeMs: 400,
      }
    )
    system.spawnNextStoneDropAt(0, 0, "stone", 1)
    system.spawnDisplayMaterialAt(0, 0, "scroll_low", 1)
    const [first, second] = system.drops.filter((drop) => drop.alive)

    expect(readChestPieces(system)).toEqual([
      {
        chestKind: "boss",
        chestIndex: 4,
        piece: 0,
        stageTimeMs: 10,
        x: first.landingX,
        y: first.landingY,
      },
      {
        chestKind: "mini",
        chestIndex: 7,
        piece: 3,
        stageTimeMs: 400,
        x: second.landingX,
        y: second.landingY,
      },
    ])
    scene.tweens.__completeHeld()
    expect(readChestPieces(system)[0]).toMatchObject({ x: first.sprite.x, y: first.sprite.y })
  })

  it("does not yield a collected piece", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, player } = createSystem()
    system.spawnChestPiece(0, 0, { kind: "diamonds", amount: 1 }, CHEST_PIECE_IDENTITY)
    scene.tweens.__completeHeld()
    system.update(CHEST_SPILL_REST_MS + 1)
    player.container.x = 0
    system.update(FRAME_MS)
    runFrames(system, 20)

    expect(readChestPieces(system)).toEqual([])
  })

  it("restores a saved piece grounded and without a rest, then claims it on pickup", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, player, onLootCollected } = createSystem()
    system.spawnChestPieceFromSave(
      60,
      0,
      { kind: "gold", amount: 33 },
      {
        ...CHEST_PIECE_IDENTITY,
        piece: 2,
      }
    )
    const [drop] = aliveDrops(system)
    expect(drop.state).toBe("grounded")
    expect(drop.restRemainingMs).toBe(0)
    expect(drop).toMatchObject({ dropKind: "chestPiece", piece: 2, currency: "gold", amount: 33 })

    player.container.x = 0
    system.update(FRAME_MS)
    expect(drop.state).toBe("pulled")
    runFrames(system, 50)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "chest", index: 4, piece: 2, stageTimeMs: 10 }],
      items: [],
      gold: 33,
      diamonds: 0,
    })
  })
})
