import type { PassiveSkillNode } from "@/types/skills"
import type { StatBlock } from "@/types/character"
import { addStatBlocks } from "@/types/character"

/**
 * Passive Skill Tree — 11 nodes across 4 tiers.
 *
 * Canvas dimensions: 300 × 440 px (pos is the node center).
 * Tier spacing: 110px vertical.  Column spacing: 75px horizontal.
 * Columns (x centers): 37, 112, 187, 262.  Root at x=149 (center).
 *
 * Tier 0 → Tier 1 → Tier 2 → Tier 3 is the DAG depth.
 * assassin_mark has two prerequisites (battle_focus + fleet_foot).
 */
export const PASSIVE_SKILL_NODES: readonly PassiveSkillNode[] = [
  // ── Tier 0 ──────────────────────────────────────────────────────────────────
  {
    id: "vitality_1",
    name: "Vitality I",
    description: "+10 Max HP",
    effect: { hp: 10 },
    cost: 1,
    prerequisites: [],
    tier: 0,
    icon: "❤",
    pos: { x: 149, y: 40 },
  },

  // ── Tier 1 ──────────────────────────────────────────────────────────────────
  {
    id: "iron_body",
    name: "Iron Body",
    description: "+8 Defense",
    effect: { def: 8 },
    cost: 1,
    prerequisites: ["vitality_1"],
    tier: 1,
    icon: "🛡",
    pos: { x: 75, y: 150 },
  },
  {
    id: "quickstep",
    name: "Quickstep",
    description: "+20 Move Speed",
    effect: { moveSpeed: 20 },
    cost: 1,
    prerequisites: ["vitality_1"],
    tier: 1,
    icon: "💨",
    pos: { x: 225, y: 150 },
  },

  // ── Tier 2 ──────────────────────────────────────────────────────────────────
  {
    id: "vitality_2",
    name: "Vitality II",
    description: "+25 Max HP",
    effect: { hp: 25 },
    cost: 2,
    prerequisites: ["iron_body"],
    tier: 2,
    icon: "💗",
    pos: { x: 37, y: 260 },
  },
  {
    id: "battle_focus",
    name: "Battle Focus",
    description: "+15 Attack",
    effect: { atk: 15 },
    cost: 2,
    prerequisites: ["iron_body"],
    tier: 2,
    icon: "⚔",
    pos: { x: 112, y: 260 },
  },
  {
    id: "fleet_foot",
    name: "Fleet Foot",
    description: "+40 Move Speed",
    effect: { moveSpeed: 40 },
    cost: 2,
    prerequisites: ["quickstep"],
    tier: 2,
    icon: "🌪",
    pos: { x: 187, y: 260 },
  },
  {
    id: "wide_magnet",
    name: "Wide Magnet",
    description: "+30 Pickup Radius",
    effect: { pickupRadius: 30 },
    cost: 2,
    prerequisites: ["quickstep"],
    tier: 2,
    icon: "🧲",
    pos: { x: 262, y: 260 },
  },

  // ── Tier 3 ──────────────────────────────────────────────────────────────────
  {
    id: "titan_core",
    name: "Titan Core",
    description: "+50 HP, +15 Defense",
    effect: { hp: 50, def: 15 },
    cost: 3,
    prerequisites: ["vitality_2"],
    tier: 3,
    icon: "🏰",
    pos: { x: 37, y: 370 },
  },
  {
    id: "executioner",
    name: "Executioner",
    description: "+30 ATK, +0.3 Crit Dmg",
    effect: { atk: 30, critDmg: 0.3 },
    cost: 3,
    prerequisites: ["battle_focus"],
    tier: 3,
    icon: "🗡",
    pos: { x: 112, y: 370 },
  },
  {
    id: "assassin_mark",
    name: "Assassin's Mark",
    description: "+5% Crit Chance, +0.5 Crit Dmg",
    effect: { critChance: 0.05, critDmg: 0.5 },
    cost: 3,
    prerequisites: ["battle_focus", "fleet_foot"],
    tier: 3,
    icon: "🎯",
    pos: { x: 187, y: 370 },
  },
  {
    id: "war_tempo",
    name: "War Tempo",
    description: "+0.5 Atk Speed, +15 ATK",
    effect: { attackSpeed: 0.5, atk: 15 },
    cost: 3,
    prerequisites: ["fleet_foot"],
    tier: 3,
    icon: "⚡",
    pos: { x: 262, y: 370 },
  },
] as const

export const PASSIVE_NODE_MAP: Readonly<Record<string, PassiveSkillNode>> = Object.fromEntries(
  PASSIVE_SKILL_NODES.map((n) => [n.id, n])
)

export const getPassiveNode = (id: string): PassiveSkillNode | undefined => PASSIVE_NODE_MAP[id]

/** Pixel dimensions of the tree canvas (includes 20px bottom padding). */
export const TREE_CANVAS = { width: 300, height: 420 } as const

/** Sum the effect StatBlocks of all unlocked passive nodes. */
export const computePassiveBonus = (skillTree: Record<string, boolean>): StatBlock => {
  const mods: StatBlock[] = []
  for (const node of PASSIVE_SKILL_NODES) {
    if (skillTree[node.id]) {
      mods.push(node.effect)
    }
  }
  return addStatBlocks(...mods)
}
