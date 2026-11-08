# Contract: Skill offers, passives, level curve, skill chests, gold limit

## Pure rules (`src/data/`, no Phaser, no Vue; Principles I and IX)

```ts
// skillOffers.rules.ts
export type RunSkillLevels = Readonly<Record<string, number>>
export const canOffer: (levels: RunSkillLevels, def: SkillDefinition) => boolean
export const rollOffer: (levels: RunSkillLevels, rng: Rng, size?: number) => readonly string[]   // card keys, length = size
export const rollChestUpgrades: (levels: RunSkillLevels, rng: Rng, count?: number) => readonly string[]
export const nextCardFor: (levels: RunSkillLevels, cardKey: string) => SkillCardView | null

// runStats.rules.ts
export const applyRunPassives: (permanent: CharacterStats, levels: RunSkillLevels) => CharacterStats
export const activeCooldownFactor: (levels: RunSkillLevels) => number

// runLevel.rules.ts
export const baseXpRequired: (level: number) => number
export const stageXpScale: (stageNumber: number, difficulty: Difficulty) => number
export const runXpRequired: (level: number, scale: number) => number

// runLimits.ts (shared with the server)
export const maxRunLevelUpsBy: (stageNumber: number, difficulty: Difficulty, stageTimeMs: number) => number
export const maxFallbackGold: (stageId: StageId, difficulty: Difficulty, stageTimeMs: number) => number
// maxKillGold now includes maxFallbackGold (before GOLD_TOLERANCE)
```

Invariants (unit-tested):

- `rollOffer` never returns an active or passive the player does not own once that kind holds 6;
  never a skill at level 5; never a level-5 active without its pair; always `size` keys; draws
  exactly one `rng()` per sampled skill.
- `rollChestUpgrades` returns only owned keys (or fallback keys), distinct skills.
- `applyRunPassives` gives the same result for any order of the same picks (SC-003).
- `runXpRequired(1, 1) = 30`, `runXpRequired(2, 1) = 45`; `stageXpScale(1, "normal") = 1`.
- `maxKillGold(stage, d, t) ≥` the old value + `maxFallbackGold` × tolerance, for every stage.

## LevelUpDirector (`src/game/systems/LevelUpDirector.ts`)

Constructor adds `xpScale: number` and `onGoldGranted: () => void` (RunScene computes the amount
with `goldForKill`, see contracts/active-skills.md); the
`WeaponRegistry` argument becomes `ActiveSkillRegistry`. Behaviour:

- `addXp` / `grantXp` / offer / pick handshake as today, with `runXpRequired(level, xpScale)`.
- Picking a card: active → `addSkill` (level 1) or `setSkillLevel`; level 5 emits
  `run:skill-mega`; passive → `player.setRunPassives(levels)`; fallback → heal or
  `onGoldGranted()`, no level change of any skill. Every pick still advances the run level by
  one.
- `getRunSkillLevels()` and `cooldownFactor` return cached values, rebuilt only when a level
  changes.
- `canOpenSkillChest: boolean`: false while `waitingForChoice` or the chest screen is open.
- `openSkillChest(): void`: called only after the caller freed the chest (C1); rolls `rollChestUpgrades`, applies each (as a pick, without a run level change),
  calls the snapshot hook, sets pause reason `skillChest` and emits `run:skill-chest-opened`. `cmd:close-skill-chest` clears the pause reason (idempotent).
- `restoreState` / constructor restore: replays `activeUpgrades` with only two filters (unknown
  keys and levels above 5 skipped; **no** slot or pair check, so `[twin_fang ×5, swift_feet]`
  restores Blade Fury), then `setRunPassives` once, then emits weapons and stats.
- `isWaitingForChoice` getter; `onCardSelected` ignores a key that is not in `pendingChoiceKeys`;
  `addXp` is ignored while the chest screen is open (as while an offer waits).
- A chest upgrade emits `run:weapons-changed` (actives) and `run:stats-changed` (passives) like a
  pick.

## SkillChestSystem (`src/game/systems/SkillChestSystem.ts`)

```ts
constructor(scene, player, director: { readonly canOpenSkillChest: boolean; openSkillChest(): void })
dropForBoss(bossIndex: 1 | 2 | 3, x: number, y: number): void   // drops only for 1 and 2
update(): void        // a chest within player.pickupRadius: if canOpenSkillChest, free it, then openSkillChest()
snapshot(): ReadonlyArray<SkillChestLootSnapshot>
restore(chests: ReadonlyArray<SkillChestLootSnapshot>): void
setObstacles(field: ObstacleField | null): void
resolveObstacles(): void   // moves ground chests out of obstacles (called from pushLootOutOfObstacles)
clear(): void
```

A chest that cannot open yet (a choice is waiting) stays on the ground and is tried again the next
update. The chest is freed **before** `openSkillChest()` runs, so the snapshot it takes never
lists the chest being opened. A victory with a chest still on the ground: `VictoryCollector` does not wait for skill
chests (they carry no server claim); they are dropped with the run.

## Server

No server source change: `server/scripts/sync-shared.mjs` copies the new `runLimits.ts`,
`runLevel.rules.ts` and the files they import. `npm run verify:server` must pass; a new case in
the server's end-cap tests pins a `killGold` within the new limit (kept) and one above (capped
with `kill_gold_over_limit`).
