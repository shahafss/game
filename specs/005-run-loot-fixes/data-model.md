# Data Model: Run Loot & Stage Flow Fixes

**Feature**: 005-run-loot-fixes | **Date**: 2026-10-12

## Persisted (save file, `src/types/save.ts`)

### MidRunSnapshot (changed)

| Field | Type | Change | Notes |
|---|---|---|---|
| `loot` | `ReadonlyArray<LootSnapshot>` | semantics extended | Now also holds `ChestLootSnapshot` entries (one per alive chest, including one whose open tween is playing). Spilling gear drops are stored at their landing point. |
| `collectedLoot` | `RunLootSnapshot` (optional in the type) | **new** | Whole-run record of loot granted mid-run. Defaulted by `normalizeSave`. |

All other fields are unchanged. `collectedGold` keeps meaning "kill gold so far".

### RunLootSnapshot (new)

```text
RunLootSnapshot {
  items: ReadonlyArray<Item>  // every item picked up this run, in pickup order (full Item objects)
  gold: number       // gold from chests this run (>= 0)
  diamonds: number   // diamonds from chests this run (>= 0)
}
```

Validation / normalization: a missing or malformed `collectedLoot` becomes
`{ items: [], gold: 0, diamonds: 0 }`; a missing `items` array becomes `[]`; non-finite or
negative numbers become `0`.

### LootSnapshot (unchanged types)

`XpLootSnapshot | GearLootSnapshot | ChestLootSnapshot` — `ChestLootSnapshot { type: "chest", x, y }`
is now written and read.

## Runtime (Phaser, not persisted)

### RunLootLedger (new, `src/game/systems/RunLootLedger.ts`)

Pure class, no Phaser import.

| Member | Purpose |
|---|---|
| `seed(snapshot?: RunLootSnapshot)` | Resume: start from the saved record. Fresh run: empty. |
| `recordItem(item)` | A gear drop (enemy or spilled) was picked up. |
| `recordCurrency(gold, diamonds)` | A chest opened. |
| `toSnapshot(): RunLootSnapshot` | Copy for the heartbeat / `run:loot-collected` snapshot. |
| `items`, `gold`, `diamonds` (read-only) | Read by `endRun()` for `run:ended.rewards`. |

### GearDrop state (changed, `src/game/entities/GearDrop.ts`)

```text
spawn ──► grounded ──(hero within pickupRadius)──► pulled ──(within collect radius)──► collected ──► released
  │                                                   ▲
  └─spawnSpilled─► spilling ──(tween ends)──► grounded┘
victory: grounded / spilling-landed ──► victoryPulled ──► collected
```

| State | In snapshot? | Position saved | Pullable |
|---|---|---|---|
| spilling | yes | landing point | no |
| grounded | yes | current | by radius |
| pulled / victoryPulled | yes | current | — |
| collected (flash playing) | no | — | — |

The drop becomes a plain sprite (no arcade body).

### Chest state (changed, `src/game/entities/Chest.ts`)

```text
spawn ──► closed ──(hero within pickupRadius, or victory)──► opening ──(tween ends: roll, credit, spill)──► released
```

| State | In snapshot? | Restored as |
|---|---|---|
| closed | yes | closed |
| opening | yes | closed (reopens when in range) |
| released | no | — |

The chest stays in place (never pulled) and becomes a plain sprite (no arcade body).

### VictoryCollector phase (new, `src/game/systems/VictoryCollector.ts`)

```text
idle ──begin()──► collecting ──(no chests, no drops alive)──► done → endRun(true)
                       └──(VICTORY_COLLECT_MAX_MS on the scene clock)──► force-credit → done
```

While collecting: pause/ESC ignored, contact damage skipped, special skill disabled, XP gems
cleared without XP, heartbeats continue.

## UI state (Vue)

| Owner | State | Source |
|---|---|---|
| `HomeView` | `viewedStageId: StageId \| null` (new) | `StageCarousel` `onViewedStageChange` |
| `PauseOverlay` | collected items (new, computed) | `gameState.state.activeRun?.collectedLoot.items` |
| `ResumeRunModal` | collected items (new, computed) | same |
| `RunResultModal` | items / gold / diamonds | unchanged source (`run:ended.rewards`), now whole-run values |

## Tuning (`src/data/loot.config.ts`, new)

| Constant | Default | Meaning |
|---|---|---|
| `LOOT_MAGNET_SPEED` | 320 px/s | Pull speed (same as XP gems) |
| `LOOT_COLLECT_RADIUS` | 18 px | Arrival distance (same as XP gems) |
| `CHEST_SPILL_MIN_DISTANCE` / `CHEST_SPILL_MAX_DISTANCE` | 40 / 80 px | Spill landing distance from the chest |
| `CHEST_SPILL_DURATION_MS` | 350 ms | Spill flight time |
| `VICTORY_PULL_TARGET_MS` | 900 ms | Target arrival time for the victory pull |
| `VICTORY_COLLECT_MAX_MS` | 2 500 ms | Hard cap before force-credit |

The pickup radius itself is `Player.pickupRadius` (base 80, unchanged).
