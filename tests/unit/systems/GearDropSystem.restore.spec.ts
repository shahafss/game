import { afterEach, describe, expect, it, vi } from "vitest"
import type { GearDropIdentity } from "@/types/save"
import { createObstacleField } from "@/data/obstacleCollision.rules"
import type { ObstaclePiece } from "@/types/stageLooks"
import {
  CHEST_PIECE_IDENTITY,
  buildItem,
  createSystem,
  gearPiece,
  readPool,
} from "./helpers/gearDropSystemHarness"

afterEach(() => {
  vi.restoreAllMocks()
})

// Feature 038 T010 (US4, FR-011/FR-012; research R9): a restored drop lies exactly where it was
// saved, with no random scatter; a kill's drop still scatters.

const POINT_X = 123.5
const POINT_Y = -77.25
const REPEAT_COUNT = 5

type System = ReturnType<typeof createSystem>["system"]

const restorers: Array<[string, (system: System, identity: GearDropIdentity) => void]> = [
  ["gear", (system, identity) => system.spawnDropFromSave(POINT_X, POINT_Y, buildItem(), identity)],
  ["stone", (system, identity) => system.spawnStoneDropFromSave(POINT_X, POINT_Y, identity)],
  ["scroll", (system, identity) => system.spawnScrollDropFromSave(POINT_X, POINT_Y, identity)],
  [
    "spilled material",
    (system, identity) =>
      system.spawnSpilledMaterialFromSave(POINT_X, POINT_Y, "enhancement_stone", identity),
  ],
  [
    "chest piece",
    (system, identity) =>
      system.spawnChestPieceFromSave(POINT_X, POINT_Y, gearPiece(buildItem()), identity),
  ],
]

const identityFor = (name: string): GearDropIdentity => {
  if (name === "chest piece") return { ...CHEST_PIECE_IDENTITY }
  const dropKind = name === "stone" ? "stone" : name === "scroll" ? "scroll" : "gear"
  return { dropKind, dropIndex: 0, stageTimeMs: 10 }
}

describe("GearDropSystem restored drop positions (FR-011)", () => {
  it.each(restorers)(
    "%s: restored at exactly (x, y), repeatably, without Math.random",
    (name, restore) => {
      const randomSpy = vi.spyOn(Math, "random")
      const { system } = createSystem()
      for (let call = 0; call < REPEAT_COUNT; call++) {
        restore(system, { ...identityFor(name), dropIndex: call })
      }
      const placed = readPool(system)
      expect(placed).toHaveLength(REPEAT_COUNT)
      for (const drop of placed) {
        expect(drop.x).toBe(POINT_X)
        expect(drop.y).toBe(POINT_Y)
      }
      expect(randomSpy).not.toHaveBeenCalled()
    }
  )

  it("a kill's drop still scatters", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.9)
    const { system } = createSystem({
      dropChance: () => 0,
      stoneDrops: () => 0.99,
      scrollDrops: () => 0.99,
    })
    system.tryDropFromEnemy(POINT_X, POINT_Y, "grunt", 1000)
    const placed = readPool(system)
    expect(placed).toHaveLength(1)
    expect(placed[0].x).toBeCloseTo(POINT_X + 0.4 * 24)
    expect(placed[0].y).toBeCloseTo(POINT_Y + 0.4 * 24)
  })

  it("a point already pushed out of a rock is restored there exactly, five times (research R9)", () => {
    const rock: ObstaclePiece = {
      frame: "rock",
      weight: 1,
      shape: { offsetX: 0, offsetY: 0, halfWidth: 30, halfHeight: 20, cornerRadius: 6 },
    }
    const field = createObstacleField([{ x: 1000, y: 1000, pieceIndex: 0, flipX: false }], [rock])
    const { system } = createSystem()
    system.setObstacles(field)

    // The first drop starts inside the rock; the saved point is where the push-out put it.
    system.spawnDropFromSave(1004, 1003, buildItem(), {
      dropKind: "gear",
      dropIndex: 0,
      stageTimeMs: 0,
    })
    const pushed = { x: readPool(system)[0].x, y: readPool(system)[0].y }
    expect(pushed).not.toEqual({ x: 1004, y: 1003 })

    const { system: again } = createSystem()
    again.setObstacles(field)
    for (let call = 0; call < REPEAT_COUNT; call++) {
      again.spawnDropFromSave(pushed.x, pushed.y, buildItem(), {
        dropKind: "gear",
        dropIndex: call,
        stageTimeMs: 0,
      })
    }
    const placed = readPool(again)
    expect(placed).toHaveLength(REPEAT_COUNT)
    for (const drop of placed) {
      expect(drop.x).toBe(pushed.x)
      expect(drop.y).toBe(pushed.y)
    }
  })
})
