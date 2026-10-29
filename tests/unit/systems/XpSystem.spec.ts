import { describe, it, expect, vi } from "vitest"
import type * as Phaser from "phaser"
import { XpSystem } from "@/game/systems/XpSystem"
import type { Player } from "@/game/entities/Player"
import type { LevelUpDirector } from "@/game/systems/LevelUpDirector"
import { createPlayerStub, createSceneStub } from "../../helpers/phaserStub"

// Feature 015 T025 (research R11; FR-029, SC-006): a full gem pool never loses XP. A gem that
// finds no free slot grants its XP straight away.

const GEM_VALUE = 2
const POOL_SIZE = 3
const GEM_COUNT = 10
const FRAME_MS = 100

const makeSystem = () => {
  const director = { addXp: vi.fn() }
  const player = createPlayerStub({ container: { x: 0, y: 0 } })
  const system = new XpSystem(
    createSceneStub() as unknown as Phaser.Scene,
    player as unknown as Player,
    director as unknown as LevelUpDirector,
    POOL_SIZE
  )
  return { system, director }
}

const totalXp = (director: { addXp: ReturnType<typeof vi.fn> }): number =>
  director.addXp.mock.calls.reduce((sum, [amount]) => sum + (amount as number), 0)

describe("XpSystem with a full gem pool", () => {
  it("grants the XP of gems that find no slot straight away and keeps the pool's gems flying", () => {
    const { system, director } = makeSystem()

    for (let gem = 0; gem < GEM_COUNT; gem++) system.spawnGem(500, 0, GEM_VALUE)

    expect(totalXp(director)).toBe((GEM_COUNT - POOL_SIZE) * GEM_VALUE)
    expect(system.countAlive()).toBe(POOL_SIZE)
  })

  it("ends with the XP of every gem once the flying ones are collected (SC-006)", () => {
    const { system, director } = makeSystem()
    for (let gem = 0; gem < GEM_COUNT; gem++) system.spawnGem(500, 0, GEM_VALUE)

    for (let frame = 0; frame < 40; frame++) system.update(FRAME_MS)

    expect(system.countAlive()).toBe(0)
    expect(totalXp(director)).toBe(GEM_COUNT * GEM_VALUE)
  })
})
