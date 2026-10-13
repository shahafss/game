# Contract: Bridge events, save shape and UI props

**Feature**: 005-run-loot-fixes | **Date**: 2026-10-12

All bridge events are declared in `BridgeEventMap` (`src/types/events.ts`) — Constitution I.

## Bridge events

### Added: `run:loot-collected` (Phaser → Vue)

```ts
"run:loot-collected": {
  items: Item[]        // items granted by this collection ([] for a chest opening)
  gold: number         // >= 0
  diamonds: number     // >= 0
  snapshot: MidRunSnapshot  // taken AFTER the scene applied this collection
}
```

Emitted by: `RunScene`'s single loot handler, called back by `GearDropSystem` when a drop reaches
the hero (one item), by `BossDirector` when a chest finishes opening (gold/diamonds, `items: []`),
and by the `VictoryCollector` force-credit (all remaining items at once). The handler records the
collection in `RunLootLedger`, then builds the snapshot, then emits; the drop/chest pools and any
spilled drops are already updated when the callback fires.

Handled by: `useGameplaySync` — in one synchronous handler, `grantLoot(items, gold, diamonds)`
then `setActiveRun(snapshot)`; `setActiveRun` is skipped when `state.activeRun === null` (run
already ended or surrendered — never resurrect it).

Invariants:
- I1. After the handler returns, the inventory/currency change and `activeRun` are in the same
  pending save (one persisted write).
- I2. `snapshot.collectedLoot` already includes this collection; `snapshot.loot` no longer
  contains the collected drop or opened chest, and contains every spilled item of that chest that
  fit in the drop pool (at its landing point). Spilled items that did not fit are in `items` of
  the same event instead (granted at once).
- I3. Never emitted before `run:started` or after `run:ended` for the same run.

### Changed: `run:ended` (Phaser → Vue)

Shape unchanged. `rewards.items`, `rewards.currency.gold` and `rewards.currency.diamonds` are now
whole-run values from `RunLootLedger` (including amounts recorded before a reload):
`items = ledger.items`, `gold = ledger.gold + killGold`, `diamonds = ledger.diamonds`.
`killGold` is unchanged. Still display-only apart from `killGold` and `xp`.

### Removed

- `meta:loot-granted` — replaced by `run:loot-collected`.
- `meta:chest-opened` — had no emitter or listener.

### Added (dev builds only, registered under `import.meta.env.DEV`)

```ts
"cmd:debug-spawn-loot": { kind: "gear" | "chest"; dx: number; dy: number; item?: Item }
"cmd:debug-trigger-victory": Record<string, never>
```

`cmd:debug-spawn-loot` spawns a gear drop (the given `item`, or a random common one) or a closed
chest at the hero position plus `(dx, dy)`. `cmd:debug-trigger-victory` releases every enemy and
boss, then runs the same path as `SpawnDirector`'s `onVictory`.
Both are ignored while waiting for start, after the run ended, or while paused.

### Unchanged but relied on

- `run:heartbeat { snapshot }` — snapshots now include chests and `collectedLoot`.
- `cmd:pause` — ignored during the victory-collect phase.

## Phaser system signatures (pinned so tests can be written first)

```ts
// src/types/save.ts — the payload of every loot report is the ledger's shape
export type LootCollectedCallback = (loot: RunLootSnapshot) => void

// src/game/systems/GearDropSystem.ts
export interface LootMagnetTarget {
  readonly container: { readonly x: number; readonly y: number }
  readonly pickupRadius: number
}
export interface GearDropSystemOptions {
  player: LootMagnetTarget
  worldMin: number
  worldMax: number
  onLootCollected: LootCollectedCallback
}
new GearDropSystem(scene: Phaser.Scene, options: GearDropSystemOptions)
  update(deltaMs: number): void
  spawnDropAt(x: number, y: number, item: Item): void           // no scatter (dev hook, tests)
  spawnDropFromSave(x: number, y: number, item: Item): void
  tryDropFromEnemy(x: number, y: number, isElite: boolean): void
  spawnSpilled(x: number, y: number, item: Item): boolean        // false: pool full, not spawned
  startVictoryPull(): void
  collectAllNow(): void
  forEachAliveDrop(cb: (item: Item, x: number, y: number) => void): void
  countAlive(): number                                           // spilling + grounded + pulled
  releaseAll(): void

// src/game/systems/BossDirector.ts
export interface BossDirectorOptions {
  onLootCollected: LootCollectedCallback
  spawnSpilled: (x: number, y: number, item: Item) => boolean
}
new BossDirector(scene: Phaser.Scene, player: Player, options: BossDirectorOptions)
  update(deltaMs: number): void                                  // + chest proximity check
  openAllChests(): void
  completeOpeningNow(): void                                     // victory cap: finish every alive chest now
  releaseBosses(): void                                          // dev hook only (cmd:debug-trigger-victory)
  forEachAliveChest(cb: (x: number, y: number) => void): void    // includes opening chests
  countAliveChests(): number
  spawnChest(x: number, y: number): void

// src/game/util/createLootCollectedHandler.ts
createLootCollectedHandler(deps: {
  ledger: Pick<RunLootLedger, "recordItem" | "recordCurrency">
  isRunLive: () => boolean
  buildSnapshot: () => MidRunSnapshot
  emit: (payload: BridgeEventMap["run:loot-collected"]) => void
}): LootCollectedCallback
```

Until T021 adds the magnet, `GearDropSystemOptions` holds only `onLootCollected` (T007 creates the
options object; T021 adds `player`, `worldMin`, `worldMax`).

## Save shape (`src/types/save.ts`)

```ts
export interface RunLootSnapshot {
  items: ReadonlyArray<Item>
  gold: number
  diamonds: number
}

export interface MidRunSnapshot {
  // ...existing fields...
  /** Whole-run record of loot granted mid-run. Missing in pre-005 saves (normalized). */
  collectedLoot?: RunLootSnapshot
}
```

`normalizeSave` guarantees `activeRun.collectedLoot` is present after load
(`{ items: [], gold: 0, diamonds: 0 }` when missing). No `SAVE_VERSION` change.

## Persistence

`useGameState` exports `installSaveOnHide(target?: Window): () => void` (FR-025, research R12):
on `pagehide`, and on `visibilitychange` with `document.visibilityState === "hidden"`, it calls
`flushSave()` once per event (not awaited); before hydration it does nothing. The returned
disposer removes both listeners. Installed by `App.tsx`.

## UI component contracts

### `StageCarousel` (changed)

```ts
props: {
  /** Called on mount and whenever the visible card changes, for locked and unlocked stages. */
  onViewedStageChange?: (stageId: StageId) => void
}
```

### `HomeView` (changed)

- START enabled ⇔ `viewedStageId !== null && isStageUnlocked(viewedStageId)`.
- `handleStartBattle` re-checks that condition and emits `cmd:start-run` with
  `stageId: viewedStageId`.
- Stable test ids: `start-battle` (existing), stage cards keep `data-card-index`.

### `RunItemsList` (new, `src/components/game/RunItemsList.tsx`)

```ts
props: {
  items: readonly Item[]
  emptyText: string
}
```

Renders one row per item with name, rarity label and rarity colour (`data-testid="run-items-list"`, rows
`data-testid="run-item"` with `data-item-id` = the item's `id`; scrolls within a rem `maxHeight`), or `emptyText` when the list is empty. Used by `PauseOverlay` (section
"Items Collected") and `ResumeRunModal`.
