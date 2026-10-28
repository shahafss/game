# Contract: Player API changes (feature 014)

Base: feature 011/012 `player-api.md`. Only changes are listed.

## Player state (`GET /player/state`, every action response)

```ts
interface HeroProgressionDto {
  xp: number
  level: number                 // from HERO_XP_TABLE
  passivePoints: number         // NEW, derived: (level - 1) - sum of ranks, >= 0
  highestClearedStage: number   // NEW, 0..50, 0 = none
}
interface PlayerStateDto {
  // passivePoints: REMOVED (points are per hero)
  heroProgression: Record<string, HeroProgressionDto>
  skillTree: Record<string, Record<string, number>>   // heroId -> nodeId -> rank (was boolean)
  inventory: Item[]   // Item.dropOptions present when the item has drop options
  // other fields unchanged
}
```

A hero with no entry has `xp 0`, `level 1`, `passivePoints 0`, `highestClearedStage 0`; the client treats a missing entry the same way.

## Action `rankUpSkillNode` (replaces `unlockSkillNode`)

Request: `{ type: "rankUpSkillNode", heroId, nodeId }`. Adds one rank to the node for that hero.

Refusals (nothing written), in order:

| Check | Status | Code |
|---|---|---|
| unknown hero or node | 400 | `INVALID_ACTION` |
| node at max rank | 409 | `NODE_MAXED` (new) |
| a sibling of the node or of an ancestor has a rank | 409 | `NODE_FORK_LOCKED` (new) |
| parent not at max rank | 409 | `NODE_LOCKED` |
| `availablePassivePoints` of that hero < 1 | 409 | `NOT_ENOUGH_POINTS` |

Success: `{ kind: "ok" }` + new state. Ledger: `skill_node`, no deltas, details `{ heroId, nodeId, rank }`. Any hero may be named, not only the selected one (unchanged).

## Action `enhanceItem` (changed)

- Refused with `ITEM_ALREADY_ENHANCED` only when the item has **stone** options. Drop options don't block it.
- The roll excludes the item's drop option kinds (`rollItemOptions(rng, excludedKinds)`); the ledger `enhanced` details keep `{ options, rolls }`.
- Response `{ kind: "enhance", options }` = the new stone options.

## Action `resetItemOptions` (changed)

- Refused with `ITEM_NOT_ENHANCED` when the item has no **stone** options, even with drop options; no stone spent.
- Clears stone options only; `dropOptions` unchanged. Ledger details `{ removed: <stone options> }`.

## Action `dismantleItem` (changed)

Ledger `dismantled` details: `options` (stone) and `dropOptions`, each only when non-empty. Refund unchanged.

## Runs

- `POST /runs/start` response: + `xpFactor` (0.1–1), the selected hero's replay factor for the stage, fixed for the run.
- `POST /runs/:id/claims`, kind `chest`: the granted item may carry `dropOptions` (server roll, R2). The item row stores them; the ledger `created` details list them.
- `POST /runs/:id/end` → `RunResultDto`:
  - `heroXp = round(heroXpForRun(stageNumber, survivedWaves, victory) × xpFactor)`
  - `passivePointsEarned = levelAfter − levelBefore` (no per-run grant any more)
  - + `xpFactor`
  - On a victory, the hero's `highestClearedStage` = max(old, stage number). Unlocks unchanged.
- Run end ledger `run_end` / `run_surrender`: gold only (no passive point delta).

## Dev tools (`DEV_TOOLS=1` only)

- Grant: `passivePoints` removed; `heroXp` (exists) is the way to give points. Item grants accept `dropOptions` (same validation as `options`: ≤ 3, distinct kinds, values in range, enhanceable slot, no kind shared with `options`).
- Reset: also clears hero progression and skill trees (as today), no passive point write-off any more.
