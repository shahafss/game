# Project Architecture & Game Vision

## Overview

This document outlines the core architecture, directory structure, and state lifecycles for the Gem Survivor project. It serves as the primary context map for understanding how the Vue 3 (TSX) UI layer interacts with the Phaser 4 game engine.

---

## 1. Directory Structure (`src/`)

```text
src/
├── assets/                          # Game assets (images, audio)
├── components/
│   ├── game/                        # In-run UI components (ephemeral)
│   │   ├── Battlefield.tsx
│   │   ├── GameCanvas.tsx
│   │   ├── HudLayer.tsx
│   │   ├── JoystickOverlay.tsx
│   │   ├── LevelUpModal.tsx         # Skill selection during runs
│   │   ├── PauseOverlay.tsx         # PAUSE STATE (lists the run's collected items)
│   │   ├── RunItemsList.tsx         # Item rows with rarity colour (pause overlay, resume-run modal)
│   │   └── RunResultModal.tsx       # End-of-run summary
│   ├── meta/                        # Lobby UI components (persistent)
│   │   ├── HomeView.tsx             # Start screen
│   │   ├── NavigationShell.tsx
│   │   ├── StageCarousel.tsx
│   │   ├── HeroSelectCarousel.tsx
│   │   ├── CharacterView.tsx        # Hero stats and inventory grid
│   │   ├── ShopView.tsx
│   │   └── EnhancementView.tsx
│   ├── icons/                       # Item/skill SVG icons
│   └── shared/                      # Reusable UI components
├── composables/                     # Vue reactive state & logic
│   ├── useGameState.ts              # Persistent meta-game state
│   ├── useGameplaySync.ts           # Applies Phaser's reports to useGameState; pushes the hero loadout
│   ├── useRunSession.ts             # Run/lobby state tracking
│   ├── useBridge.ts                 # PhaserBridge event bus wrapper
│   └── useStageManager.ts
├── game/                            # Phaser Engine Core
│   ├── PhaserBridge.ts              # Vue ↔ Phaser event/control bus
│   ├── scenes/
│   │   └── RunScene.ts              # Main gameplay loop & systems
│   ├── entities/                    # Player, enemies, bosses
│   ├── systems/                     # Combat, spawn director, loot drops
│   ├── pools/                       # Object pools (enemies, projectiles)
│   ├── input/                       # Joystick and keyboard logic
│   └── util/
├── types/                           # Strict TypeScript Definitions
│   ├── save.ts                      # SaveFileV1 (persistence schema)
│   ├── events.ts                    # BridgeEventMap
│   ├── item.ts
│   └── character.ts
├── data/                            # Static Game Data
│   ├── skills.catalog.ts
│   ├── loot.config.ts               # Pickup magnet, chest spill and victory-collect tuning
│   ├── items.catalog.ts
│   ├── itemFactory.ts               # createItem(): builds item instances (shared by both sides)
│   └── stages.config.ts
└── styles/
    └── tokens.ts                    # Design system constants
```

---

## 2. Core Files Deep Dive

### `SaveFileV1` Interface (`src/types/save.ts`)

The single source of truth for meta-game progression.

- **Currencies:** `gold`, `diamonds`, `passivePoints`
- **Items & Gear:** `inventory: Item[]`, `heroEquipment: Record<string, Partial<Record<EquipSlot, ItemId>>>`
- **Progression:** `heroProgression: Record<string, { xp, level }>` (`level` is 1-based, 1-50, and always derived from `xp` on load and on award; level tuning lives in `src/data/heroes.config.ts`), `skillTree: Record<string, Record<string, boolean>>`
- **Stage Data:** `highestWave`, `selectedStage`, `selectedDifficulty`, `unlockedStages`
- **Active run:** `activeRun?: MidRunSnapshot` (the mid-run save). It carries `heroPosition` (restored on resume, clamped to the world by `resolveResumePosition`), the uncollected `loot` (gear drops and chests still on the ground) and `collectedLoot` (the `RunLootLedger` record: items, gold and diamonds already granted this run).
- _Note:_ Uses `SAVE_VERSION = 1` with a `normalizeSave()` helper for backward compatibility.

### `BridgeEventMap` (`src/types/events.ts`)

Categorizes communication across the `PhaserBridge`:

- **`run:*` (Phaser → Vue):** State updates (`hp-changed`, `xp-changed`, `wave-changed`, `enemy-killed`), lifecycle (`started`, `paused`, `resumed`, `ended`), and logic (`levelup-offer`).
  - **`run:heartbeat`:** `{ snapshot: MidRunSnapshot }`, emitted by `RunScene.saveHeartbeatSnapshot()` on every mid-run save, carrying the snapshot that `useGameplaySync` saves with `setActiveRun()`.
  - **`run:special-cooldown`:** `{ remainingMs, cooldownMs }`, the special-skill cooldown progress emitted by `SpecialSkillSystem` (on activation, at most every 100 ms while cooling, once at 0, and once at run start). The HUD displays it; the game owns the cooldown. It is not emitted while paused or during the Mage's Void Blink hold, where the cooldown stays full. The hold lasts at most 2 s of play time (FR-020): without a tap the Mage blinks on their own and the cooldown then starts.
- **`cmd:*` (Vue → Phaser):** Player commands (`pause`, `resume`, `start-run`, `restart-run`, `end-run`, `return-to-lobby`, `select-levelup-card`).
  - **`cmd:sync-loadout`:** `HeroLoadout` (`heroId`, `stats`, `inventory`, `equipped`). `useGameplaySync` sends it on subscribe and after every state change; `PhaserBridge` caches the latest one and `RunScene` reads it through `PhaserBridge.getLoadout()` (Phaser never imports `useGameState`).
  - **`cmd:use-special-skill`:** Activates the hero's special skill (ignored unless the skill is ready: run active, no Void Blink targeting open, cooldown at 0).
  - **Dev-only commands**, registered by `RunScene.wireCommands()` only when `import.meta.env.DEV` is true, so they do not exist in production builds:
    - **`cmd:debug-grant-xp`:** `{ amount?: number }`. Grants XP through `LevelUpDirector.grantXp()` (no amount grants exactly the XP needed for the next level). Used by E2E tests to force a level-up.
    - **`cmd:debug-emit-cooldown`:** Makes `SpecialSkillSystem` emit one `run:special-cooldown` with the current state, even while paused. Used by E2E tests to read the cooldown on request. Changes no state.
  - **`run:loot-collected`:** `{ items, gold, diamonds, snapshot }`, emitted when loot is granted mid-run: a gear drop reaches the hero, a chest opens (items `[]`, plus any spilled items that did not fit in the drop pool), or the victory collector force-credits what is left. It replaces the two earlier `meta:*` loot and chest events. `snapshot` is taken after the grant, so `collectedLoot` includes it and `loot` no longer holds it. `useGameplaySync` applies the grant and stores the snapshot as the active run in one synchronous handler, so both land in the same persisted write and a reload can neither lose nor duplicate the loot.
  - **Dev-only commands (continued):** `cmd:debug-spawn-loot` (`{ kind: "gear" | "chest", dx, dy, item? }`) places a gear drop or chest relative to the hero, and `cmd:debug-trigger-victory` starts the victory collect phase at once. Both exist only when `import.meta.env.DEV` is true and are used by E2E tests.
- **`meta:*` (System):** `item-upgraded` and `item-dismantled`. Phaser only reports them; `useGameplaySync` applies them to `useGameState`.

### `PhaserBridge` (`src/game/PhaserBridge.ts`)

The Singleton event bus connecting the DOM and the Canvas.

- `getLoadout()`: Returns the latest `cmd:sync-loadout` payload (or `null` before the first one) so `RunScene` can read hero data without touching Vue state.
- `bootEngine(containerId)`: Initializes one persistent `Phaser.Game` instance. Persistent listeners (`cmd:start-run`, `cmd:return-to-lobby`) are attached here to survive scene teardowns.
- `startRun(event)`: Executes `scene.stop()` followed by `scene.start("RunScene", data)` for a clean boot.
- `endRun()`: Executes `scene.stop("RunScene")`, keeping the Game instance alive for the next run.

### `RunScene` (`src/game/scenes/RunScene.ts`)

The main gameplay environment.

- **Lifecycle:**
  1.  `init(data)`: Receives parameters (`stageId`, `difficulty`, `waveCount`).
  2.  `create()`: Builds world, systems, and pools. Sets `waitingForStart = true` if no data is provided.
  3.  `beginRun()`: Transitions from lobby to gameplay (`waitingForStart = false`).
  4.  `update(delta)`: Main loop (input → physics → combat → spawning).
  5.  `shutdown()`: Full teardown with an idempotent guard (`isActive`).
- **Loot:**
  - `RunLootLedger` (`src/game/systems/RunLootLedger.ts`, pure) records everything granted this run. `RunScene` saves it as `collectedLoot` in every heartbeat, seeds it from the snapshot on resume, and reads it in `endRun()` to build the run result (`buildRunRewards`). Ground loot (gems, drops, chests) is rebuilt on resume by `hydrateRunLoot`; the ledger is seeded from `collectedLoot` by `RunLootLedger.seed`.
  - Chests open in place: `BossDirector` opens a chest when the hero comes within the pickup radius (no collision needed). Opening grants gold and diamonds and spills its gear items around the chest (`CHEST_SPILL_*` in `loot.config.ts`).
  - Pickup magnet: `GearDropSystem` pulls every grounded drop within `player.pickupRadius` toward the hero at `LOOT_MAGNET_SPEED`; a drop that gets within `LOOT_COLLECT_RADIUS` is collected. `XpSystem` still homes every gem unconditionally.
  - `createLootCollectedHandler` builds the `run:loot-collected` emit from the ledger and a fresh snapshot.
- **Victory collect phase:** when the last wave is cleared `handleVictory()` hands over to `VictoryCollector`. It clears XP gems (no XP granted), opens every chest and pulls every gear drop to the hero, and calls `endRun(true)` once nothing is left. At `VICTORY_COLLECT_MAX_MS` it finishes any unopened chests (one `run:loot-collected` each) and force-credits all remaining drops in one `run:loot-collected`, so loot is never lost. During the phase, pause, ESC and `cmd:end-run` are ignored, and the level-up pause does not advance its timer.
- **Key State:** `runEnded` (freezes gameplay when true), `runGold` (kill gold this run, reported as `run:ended.killGold` and applied by `useGameplaySync`; also saved in the heartbeat snapshot as `collectedGold`, applied by `applySurrender` when a saved run is surrendered).

### `useGameState` (`src/composables/useGameState.ts`)

The Vue reactive store for meta-game elements.

- Handles persistence via `loadSave()` and debounced autosaves. `installSaveOnHide()` (called from `App.tsx`) flushes the pending save on `pagehide` and when the page becomes hidden, once the save has hydrated.
- Manages inventory (`addItem`, `equipItem`, `unequipSlot`) and currencies (`addCurrency`, `spendCurrency`).
- _Note:_ Uses a synchronous `localStorage` mirror for rapid hero selection re-hydration.

---

## 3. The Run Lifecycle

1.  **Lobby (`HomeView`)**: User clicks START BATTLE → `bridge.emit("cmd:start-run", { stageId, difficulty })`. START follows the stage currently viewed in the carousel and is disabled while that stage is locked (there is no separate `canStartRun`; the button reads the viewed stage's unlock state).
2.  **`PhaserBridge`**: Catches command → stops active scenes → starts `RunScene` with payload.
3.  **`RunScene` Initialization**:
    - `init()` / `create()` / `beginRun()` are executed.
    - Emits `run:started`.
    - `update()` loop takes over physics and spawning.
4.  **Game Over Condition**: Player HP reaches 0 OR final wave is cleared.
    - Calls `endRun(victory)`.
    - Pauses physics, halts spawning.
    - Emits `run:ended` with the summary payload. Phaser persists nothing: it reports through `run:ended`, `run:loot-collected` and `run:heartbeat`, and `useGameplaySync` (Vue) persists the rewards (gold, items, XP), the best wave and the mid-run snapshot.
5.  **Results (`RunResultModal`)**: Displays the `lastRunResult` that `useGameplaySync` publishes after applying `run:ended` → User clicks "Return to Camp" → emits `cmd:return-to-lobby` → PhaserBridge completely stops the scene.

---

## 4. Pause & Resume System

Managed primarily by the `PauseOverlay` component and the Bridge.

- **Pause:** UI emits `cmd:pause` → `RunScene` calls `scene.pause()` → emits `run:paused`. UI shows menu.
- **Resume of a saved run:** `cmd:start-run` carries `resumeSnapshot`; the hero is restored at the saved `heroPosition`, and loot on the ground and the `collectedLoot` record are restored from the snapshot. Live enemies are restored too: regular enemies by `RunScene.hydrateEnemies`, and bosses (saved in `enemies` with `archetypeId: "boss"`) by `BossDirector.restoreBoss`, with their saved HP, so a boss wave stays active until the boss dies.
- **Resume:** UI emits `cmd:resume` → `RunScene` calls `resetAllInputs()` and `scene.resume()` → emits `run:resumed`.
- **Restart:** UI emits `cmd:restart-run` → `RunScene` calls `restartWithData()` for a fresh scene boot (progress lost, meta-rewards kept).
- **Surrender:** UI emits `cmd:end-run` → triggers Game Over flow (`endRun(false)`).

---

## 5. Core Architecture Rules

- **Event-Driven Separation:** The Vue UI and Phaser Engine must never directly import each other's logic. All communication flows entirely through the `PhaserBridge`. `npm run lint` enforces this in both directions (`no-restricted-imports` in `eslint.config.js`), and keeps `src/data/` and `src/types/` free of Vue, Phaser and both sides.
- **State Ownership:** The Meta-game (Gold, Inventory, Unlocks) is strictly owned by Vue (`useGameState`). The Ephemeral game state (HP, Current Wave, Enemy positions) is strictly owned by Phaser.
- **Idempotency:** Scene shutdowns and UI cleanups must safely handle duplicate calls without memory leaks.
