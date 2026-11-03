import { describe, expect, it } from "vitest"
// feature 014: ranked tree with exclusive forks (replaces the boolean 11-node tree tests).
import {
  PASSIVE_SKILL_NODES,
  PASSIVE_NODE_MAP,
  getPassiveNode,
} from "@/data/passiveSkills.config"
import {
  availablePassivePoints,
  canRankUpNode,
  computePassiveBonus,
  isForkLocked,
  spentPoints,
} from "@/data/passiveSkills.rules"

const childrenOf = (nodeId: string | null) =>
  PASSIVE_SKILL_NODES.filter((node) => node.parent === nodeId)

const collectPaths = (nodeId: string): number[] => {
  const node = PASSIVE_NODE_MAP[nodeId]
  const children = childrenOf(nodeId)
  if (children.length === 0) return [node.maxRank]
  return children.flatMap((child) => collectPaths(child.id).map((sum) => sum + node.maxRank))
}

describe("passive tree config invariants", () => {
  it("has exactly one root and 28 nodes with unique ids", () => {
    expect(childrenOf(null)).toHaveLength(1)
    expect(PASSIVE_SKILL_NODES).toHaveLength(28)
    expect(new Set(PASSIVE_SKILL_NODES.map((node) => node.id)).size).toBe(28)
  })

  it("gives every node an existing parent and no cycles", () => {
    for (const node of PASSIVE_SKILL_NODES) {
      if (node.parent !== null) expect(getPassiveNode(node.parent)).toBeDefined()
      const seen = new Set<string>()
      let current: string | null = node.id
      while (current !== null) {
        expect(seen.has(current)).toBe(false)
        seen.add(current)
        current = PASSIVE_NODE_MAP[current].parent
      }
    }
  })

  it("keeps max ranks between 1 and 10", () => {
    for (const node of PASSIVE_SKILL_NODES) {
      expect(node.maxRank).toBeGreaterThanOrEqual(1)
      expect(node.maxRank).toBeLessThanOrEqual(10)
    }
  })

  it("has 6 root-to-leaf paths that each sum to exactly 49 ranks", () => {
    const root = childrenOf(null)[0]
    const sums = collectPaths(root.id)
    expect(sums).toHaveLength(6)
    for (const sum of sums) expect(sum).toBe(49)
  })

  it("has 3 branches under the root and 2 specializations under each trunk end", () => {
    const root = childrenOf(null)[0]
    expect(childrenOf(root.id).map((node) => node.branch)).toEqual(["Might", "Guard", "Swiftness"])
    expect(childrenOf("ferocity").map((node) => node.branch)).toEqual(["Berserker", "Assassin"])
    expect(childrenOf("endurance").map((node) => node.branch)).toEqual(["Juggernaut", "Warden"])
    expect(childrenOf("tempo").map((node) => node.branch)).toEqual(["Ranger", "Scavenger"])
  })
})

describe("points", () => {
  it("spentPoints sums the ranks", () => {
    expect(spentPoints({})).toBe(0)
    expect(spentPoints({ vitality: 4, strength: 2 })).toBe(6)
  })

  it("derives available points from the level, never negative", () => {
    expect(availablePassivePoints(1, {})).toBe(0)
    expect(availablePassivePoints(50, {})).toBe(49)
    expect(availablePassivePoints(6, { vitality: 4 })).toBe(1)
    expect(availablePassivePoints(2, { vitality: 4 })).toBe(0)
  })
})

describe("canRankUpNode", () => {
  it("allows the root with a point", () => {
    expect(canRankUpNode({}, 1, "vitality")).toEqual({ ok: true })
  })

  it("refuses in order: unknown, maxed, fork_locked, prerequisites, points", () => {
    expect(canRankUpNode({}, 9, "nope")).toEqual({ ok: false, reason: "unknown" })
    expect(canRankUpNode({ vitality: 4 }, 9, "vitality")).toEqual({ ok: false, reason: "maxed" })
    expect(canRankUpNode({ vitality: 4, strength: 1 }, 9, "toughness")).toEqual({
      ok: false,
      reason: "fork_locked",
    })
    expect(canRankUpNode({ vitality: 3 }, 9, "strength")).toEqual({
      ok: false,
      reason: "prerequisites",
    })
    expect(canRankUpNode({ vitality: 4 }, 0, "strength")).toEqual({ ok: false, reason: "points" })
  })

  it("reports fork_locked before prerequisites for a deep node on a locked side", () => {
    const ranks = { vitality: 4, strength: 1, precision: 0 }
    // Toughness' sibling Strength has a rank, so Iron Skin (child of Toughness) is fork-locked.
    expect(canRankUpNode(ranks, 9, "iron_skin")).toEqual({ ok: false, reason: "fork_locked" })
  })

  it("locks a specialization through its ancestors (Colossus after one rank of Fury)", () => {
    const ranks = { vitality: 4, strength: 5, precision: 5, ferocity: 5, fury: 1 }
    expect(canRankUpNode(ranks, 9, "deadeye")).toEqual({ ok: false, reason: "fork_locked" })
    // Colossus' ancestor Toughness is fork-locked (Strength has ranks), although its parent
    // Endurance is not at max rank.
    expect(canRankUpNode(ranks, 9, "colossus")).toEqual({ ok: false, reason: "fork_locked" })
  })

  it("allows another rank of a node while its parent is at max rank", () => {
    expect(canRankUpNode({ vitality: 4, strength: 2 }, 3, "strength")).toEqual({ ok: true })
  })

  it("does not change the ranks it is given", () => {
    const ranks = Object.freeze({ vitality: 4 })
    expect(() => canRankUpNode(ranks, 5, "strength")).not.toThrow()
    expect(ranks).toEqual({ vitality: 4 })
  })
})

describe("isForkLocked", () => {
  it("is false on an empty tree and for the root", () => {
    expect(isForkLocked({}, "strength")).toBe(false)
    expect(isForkLocked({ strength: 1 }, "vitality")).toBe(false)
  })

  it("is false for the node that was chosen", () => {
    expect(isForkLocked({ vitality: 4, strength: 1 }, "strength")).toBe(false)
  })

  it("locks the other sides of every fork above the node", () => {
    expect(isForkLocked({ vitality: 4, strength: 1 }, "quickstep")).toBe(true)
    expect(isForkLocked({ vitality: 4, strength: 1 }, "fleet_foot")).toBe(true)
  })
})

describe("computePassiveBonus", () => {
  it("sums effectPerRank times rank", () => {
    expect(computePassiveBonus({ strength: 3 })).toEqual({ atk: 6 })
    expect(computePassiveBonus({ vitality: 4, toughness: 5 })).toEqual({ hp: 60 })
  })

  it("is empty for an empty tree and ignores rank 0", () => {
    expect(computePassiveBonus({})).toEqual({})
    expect(computePassiveBonus({ strength: 0 })).toEqual({})
  })
})
