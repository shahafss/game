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
