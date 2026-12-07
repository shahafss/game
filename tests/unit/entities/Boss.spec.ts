import { describe, expect, it } from "vitest"
import type * as Phaser from "phaser"
import { Boss } from "@/game/entities/Boss"
import { createSceneStub } from "../../helpers/phaserStub"

// Feature 028 T034 (data-model section 5 Revision 1): Golden Ward's per-spark hit times on a boss.
describe("Boss.wardHitMs (feature 028)", () => {
  it("holds 5 slots, all -Infinity after spawn, also when the pooled boss was hit before", () => {
    const boss = new Boss(createSceneStub() as unknown as Phaser.Scene)
    expect(boss.wardHitMs).toBeInstanceOf(Float64Array)
    expect(boss.wardHitMs).toHaveLength(6)

    boss.wardHitMs[0] = 1_000
    boss.wardHitMs[3] = 2_000
    boss.spawn({ x: 0, y: 0, hp: 100, damage: 1, moveSpeed: 10, xpValue: 1, goldValue: 1 })

    expect(Array.from(boss.wardHitMs)).toEqual(Array(6).fill(Number.NEGATIVE_INFINITY))
  })
})

// Feature 040 Revision 3 T031 (research R23 "Spawn count"): a locked volley arrow stores its boss
// and the boss's spawnCount; the pooled boss counts every spawn, so a reused slot is never chased.
describe("Boss.spawnCount (feature 040 Revision 3)", () => {
  it("is 0 before the first spawn and rises by 1 per spawn(); a reset keeps it", () => {
    const boss = new Boss(createSceneStub() as unknown as Phaser.Scene)
    const options = { x: 0, y: 0, hp: 100, damage: 1, moveSpeed: 10, xpValue: 1, goldValue: 1 }
    expect(boss.spawnCount).toBe(0)

    boss.spawn(options)
    expect(boss.spawnCount).toBe(1)
    boss.reset()
    expect(boss.spawnCount).toBe(1)
    boss.spawn(options)
    expect(boss.spawnCount).toBe(2)
  })
})
