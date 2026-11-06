import { vi } from "vitest"
import { GearDropSystem } from "@/game/systems/GearDropSystem"
import { createSceneStub } from "../../../helpers/phaserStub"
import { nanoid } from "nanoid"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import { ITEM_CATALOG } from "@/data/items.catalog"
import type { Item } from "@/types/item"
import type * as Phaser from "phaser"
import type { Rng } from "@/data/rng"
import type { Difficulty } from "@/types/stages"
import { materialDropScales } from "@/data/materialDrops.rules"
import type { MaterialDropScales } from "@/types/material"
import { TEST_RUN_SEED, makeTestRng } from "../../../helpers/runRandomFixture"

export const SPILL_IDENTITY = { dropKind: "chestSpill", dropIndex: 4, stageTimeMs: 10 } as const
export const WORLD_MIN = -2000
export const WORLD_MAX = 2000
export const FRAME_MS = 16
export const MAX_FRAMES = 200
export const DROP_POOL_CAPACITY = 60

export interface MutablePlayer {
  container: { x: number; y: number }
  pickupRadius: number
}

export const buildItem = (): Item =>
  createItem({ id: toItemId(nanoid(10)), baseId: Object.keys(ITEM_CATALOG)[0], rarity: "common" })

export interface SystemOptions {
  /** Replaces the drop-chance stream; a scripted sequence of draws. */
  dropChance?: Rng
  /** Replaces the stone stream (feature 011): the stone draw, then the Purity draw, per kill. */
  stoneDrops?: Rng
  /** Replaces the scroll stream (feature 012): one draw per non-boss kill, after the stone draws. */
  scrollDrops?: Rng
  stageNumber?: number
  /** The run's difficulty (feature 013): hard has its own gear chance. Default "normal". */
  difficulty?: Difficulty
  /** The run's material factor (feature 012); builds the default scales. Default 1. */
  materialFactor?: number
  scales?: MaterialDropScales
  initialDropIndices?: {
    nextGearDropIndex: number
    nextStoneDropIndex?: number
    nextPurityDropIndex?: number
    nextScrollDropIndex?: number
  }
}

/** The scales of a normal stage-1 run at the given factor, built the way the wiring builds them. */
export const scalesAt = (factor: number): MaterialDropScales =>
  materialDropScales(1, "normal", factor)

export const createSystem = (systemOptions: SystemOptions = {}) => {
  const scene = createSceneStub({ holdTweens: true })
  // The camera view (feature 025, T017): wide enough that no test drop is culled by default.
  const view = { worldView: { x: -3000, y: -3000, width: 6000, height: 6000 } }
  const player: MutablePlayer = { container: { x: 0, y: 0 }, pickupRadius: 80 }
  const onLootCollected = vi.fn()
  const system = new GearDropSystem(scene as unknown as Phaser.Scene, {
    player,
    worldMin: WORLD_MIN,
    worldMax: WORLD_MAX,
    view,
    onLootCollected,
    runSeed: TEST_RUN_SEED,
    dropChance: systemOptions.dropChance ?? makeTestRng("dropChance"),
    stoneDrops: systemOptions.stoneDrops ?? makeTestRng("stoneDrops"),
    scrollDrops: systemOptions.scrollDrops ?? makeTestRng("scrollDrops"),
    stageNumber: systemOptions.stageNumber ?? 1,
    difficulty: systemOptions.difficulty ?? "normal",
    materialDropScales: systemOptions.scales ?? scalesAt(systemOptions.materialFactor ?? 1),
    initialDropIndices: systemOptions.initialDropIndices,
  })
  return { scene, player, onLootCollected, system, view }
}

export const readDrops = (system: GearDropSystem): Array<{ item: Item; x: number; y: number }> => {
  const found: Array<{ item: Item; x: number; y: number }> = []
  system.forEachAliveDrop((item, x, y) => found.push({ item, x, y }))
  return found
}

export const readDropIdentities = (system: GearDropSystem) => {
  const found: Array<{ dropKind: string; dropIndex: number; stageTimeMs: number }> = []
  system.forEachAliveDrop((_item, _x, _y, dropKind, dropIndex, stageTimeMs) =>
    found.push({ dropKind, dropIndex, stageTimeMs })
  )
  return found
}

export const runFrames = (system: GearDropSystem, frames: number): void => {
  for (let frame = 0; frame < frames; frame++) system.update(FRAME_MS)
}
