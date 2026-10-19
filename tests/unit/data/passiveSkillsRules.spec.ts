import { describe, expect, it } from "vitest"
// Moved from usePassiveSkillTree.ts (feature 007 T009). The expectations were written against the
// old code (its canUnlock) and kept unchanged; the adapter only builds the tree.
import { canUnlockNode } from "@/data/passiveSkills.rules"

const canUnlock = (unlockedNodeIds: string[], passivePoints: number, nodeId: string): boolean =>
  canUnlockNode(
    Object.fromEntries(unlockedNodeIds.map((unlockedId) => [unlockedId, true])),
    passivePoints,
    nodeId
  ).ok

// Balance lock (SC-006). Costs: vitality_1 1, iron_body 1, vitality_2 2, titan_core 3,
// battle_focus 2, fleet_foot 2, assassin_mark 3 (needs battle_focus and fleet_foot).
describe("passive node unlock rule", () => {
  it("allows a root node with enough points", () => {
    expect(canUnlock([], 1, "vitality_1")).toBe(true)
  })

  it("allows a node when the points equal the cost", () => {
    expect(canUnlock(["vitality_1", "iron_body"], 2, "vitality_2")).toBe(true)
  })

  it("refuses a node when points are one short", () => {
    expect(canUnlock(["vitality_1", "iron_body"], 1, "vitality_2")).toBe(false)
  })

  it("refuses a node whose prerequisite is missing, however many points there are", () => {
    expect(canUnlock([], 99, "iron_body")).toBe(false)
  })

  it("needs every prerequisite, not just one", () => {
    const tree = ["vitality_1", "iron_body", "battle_focus"]
    expect(canUnlock(tree, 99, "assassin_mark")).toBe(false)
  })

  it("allows a node once all prerequisites are unlocked", () => {
    const tree = ["vitality_1", "iron_body", "battle_focus", "quickstep", "fleet_foot"]
    expect(canUnlock(tree, 3, "assassin_mark")).toBe(true)
  })

  it("refuses a node that is already unlocked", () => {
    expect(canUnlock(["vitality_1"], 99, "vitality_1")).toBe(false)
  })

  it("refuses an unknown node", () => {
    expect(canUnlock([], 99, "not_a_node")).toBe(false)
  })
})

describe("canUnlockNode", () => {
  it("returns the cost on success", () => {
    expect(canUnlockNode({ vitality_1: true, iron_body: true }, 5, "vitality_2")).toEqual({
      ok: true,
      cost: 2,
    })
  })

  it("says why it refuses", () => {
    expect(canUnlockNode({}, 99, "not_a_node")).toEqual({ ok: false, reason: "unknown" })
    expect(canUnlockNode({ vitality_1: true }, 99, "vitality_1")).toEqual({
      ok: false,
      reason: "unlocked",
    })
    expect(canUnlockNode({}, 99, "iron_body")).toEqual({ ok: false, reason: "prerequisites" })
    expect(canUnlockNode({ vitality_1: true, iron_body: true }, 1, "vitality_2")).toEqual({
      ok: false,
      reason: "points",
    })
  })

  it("reports missing prerequisites before missing points", () => {
    expect(canUnlockNode({}, 0, "iron_body")).toEqual({ ok: false, reason: "prerequisites" })
  })

  it("treats a tree entry set to false as locked", () => {
    expect(canUnlockNode({ vitality_1: false }, 1, "vitality_1")).toEqual({ ok: true, cost: 1 })
  })

  it("does not change the tree it is given", () => {
    const tree = Object.freeze({ vitality_1: true })
    expect(() => canUnlockNode(tree, 5, "iron_body")).not.toThrow()
    expect(tree).toEqual({ vitality_1: true })
  })
})
