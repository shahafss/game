# Contracts: Lobby fixes and best time per stage (035)

## C1 — `src/data/bestStageTimes.rules.ts` (new, pure, shared with the server)

```ts
bestStageTimeFor(times: BestStageTimes, stageId: string, difficulty: Difficulty): number
withBestStageTime(times: BestStageTimes, stageId: string, difficulty: Difficulty, stageTimeMs: number): BestStageTimes
```

- `bestStageTimeFor`: the stored value, or 0 when the stage or difficulty is missing.
- `withBestStageTime`: if `stageTimeMs <= 0` or `stageTimeMs <= bestStageTimeFor(...)`, returns `times` itself (same
  reference). Otherwise returns a new object where only `[stageId][difficulty]` is `stageTimeMs`; other stages and the
  other difficulty of the same stage are kept. Never mutates `times`.
- No `vue`, `phaser`, DOM or `@/api` imports (constitution I).

## C2 — Player state API

- Every response that carries `PlayerStateDto` (state load, actions, run end, admin views that reuse it) has
  `bestStageTimes: BestStageTimes` and no `bestStageTimeMs`.
- `POST` run end: after the outcome is accepted, `best_stage_times` is set to
  `withBestStageTime(state.bestStageTimes, run.stageId, run.difficulty, accepted.stageTimeMs)` in the same transaction
  as the other run-end writes, for death, surrender and victory alike. Nothing else changes in the run-end rules.
- A new account starts with `bestStageTimes: {}`.

## C3 — Stage card

- `StageCarousel` gives each `StageCard` `bestStageTimeMs = bestStageTimeFor(state.bestStageTimes, stage.id,
  selectedDifficulty)`. `StageCard` shows "Best: mm:ss" only when unlocked and the value is > 0 (unchanged).

## C4 — `src/data/statFormat.ts` (new, pure)

```ts
formatPercent(value: number): string        // 1.25 → "125%", 0.12 → "12%"
formatSignedPercent(value: number): string  // 0.25 → "+25%", -0.05 → "-5%", 0 → "+0%"
```

Rounding: `Math.round(value * 100)`. `ItemTooltip` output is unchanged. `CharacterStatsPanel`:

| Row | Total | Part (gear, Lv, ✦, ✧) |
|---|---|---|
| Atk Speed | `formatPercent` ("125%") | `formatSignedPercent` ("+25%") |
| Crit Dmg | `formatPercent` ("150%") | `formatSignedPercent` ("+25%") |
| Crit Chance | unchanged ("12%") | unchanged ("+5%") |
| Others | unchanged | unchanged |

Suffixes " Lv", "✦", "✧" and the test ids stay. `ItemCard`'s own `formatStatValue` and `ItemTooltip.formatDeltaAbs` use
the same two formatters. Skill-tree node texts (`formatPassiveEffect`): attack speed and crit damage read
`+${trimNumber(value * 100)}%` ("+5% Atk Spd", "+10% Crit Dmg"), like its crit chance part.

## C5 — `src/data/displayNames.ts` (new, pure)

```ts
itemDisplayName(baseId: string): string   // catalog displayName, else baseId
slotDisplayName(slot: EquipSlot): string  // "Weapon", "Armor", "Helmet", "Gloves", "Boots", "Amulet", "Ring"
heroDisplayName(heroId: string): string   // hero config name ("Warrior"), else heroId
```

`PaperDollView` imports the slot table instead of keeping its own copy.

## C6 — Texts

| Where | Text |
|---|---|
| Blacksmith equip banner subtitle | `${item} now in ${slot} slot.` |
| Blacksmith unequip banner subtitle | `${item} returned to inventory.` |
| Blacksmith transfer banner subtitle | `${item} moved to ${hero}.` |
| Upgrade success banner subtitle | `${item} ascended to +${level}.` |
| Shop title / line | "Coming soon" / "Cosmetics and extra inventory space will be sold here." |
| Delete-account question | "Permanently delete your account? All your progress is deleted and you start again as a new guest." |

## C7 — Account screen

- `AccountView` no longer renders, in any state: `account-guest`, `account-register`, the register form, the expired
  notice or the "not available" notice. Guest, email and unknown states render as today (the "none" state, always
  covered by the connection screen, keeps only what the remaining code renders, such as Sign in and Close).
- `AccountCredentialsForm` has no `"register"` mode.
- `AccountButton` has no cloud-off icon; `none` renders an empty label.
- `useAuth` no longer exports `register`; `src/api/auth.ts` no longer exports `register`; `"register"` leaves the busy
  kinds. Server route unchanged.
