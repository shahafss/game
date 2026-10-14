# Contract: Bridge Events (changes in this feature)

Every event below MUST be declared in `BridgeEventMap` (`src/types/events.ts`) and travel only
through `PhaserBridge` (Constitution Principle I).

## `run:heartbeat` (Phaser → Vue): existing type, now emitted

```ts
"run:heartbeat": { snapshot: MidRunSnapshot }
```

- **Emitted by**: `RunScene.saveHeartbeatSnapshot()`, immediately after the snapshot is handed
  to `useGameState().setActiveRun()`.
- **When**: once at `beginRun()`, every 3000 ms of scene time while the run is active, and
  whenever a level-up is triggered. Never while `waitingForStart` or after `runEnded`.
- **Payload**: the exact `MidRunSnapshot` object that was saved.
- **Consumers**: Cypress (`cy.waitForHeartbeat`). No production UI consumer is required.

## `cmd:debug-grant-xp` (Vue/test → Phaser): new, dev builds only

```ts
"cmd:debug-grant-xp": { amount?: number }
```

- **Listener**: registered by `RunScene.wireCommands()` only when
  `import.meta.env.DEV` (Constitution Principle VI); the listener does not exist in
  production builds (the string must not appear in `dist/`).
- **Behaviour**: ignored while the scene is waiting for start, the run has ended, or the scene
  is paused. Otherwise it calls `LevelUpDirector.grantXp(amount)`:
  - `amount` omitted → grant exactly the XP missing for the next level, so the normal level-up
    flow runs (`run:levelup-offer` is emitted by the director and the scene pauses).
  - `amount` given (finite and > 0) → identical to collecting that much XP. Non-finite (`NaN`,
    `±Infinity`), zero and negative amounts are ignored.
  - Ignored while a level-up choice is pending.
- **Emitters**: Cypress helpers only. No production UI emits it.

## `run:special-cooldown` (Phaser → Vue): new

```ts
"run:special-cooldown": { remainingMs: number; cooldownMs: number }
```

- **Emitted by**: `SpecialSkillSystem`.
- **When**:
  1. On a successful activation (`remainingMs === cooldownMs`).
  2. While cooling, whenever at least 100 ms of cooldown has elapsed since the previous emit.
  3. Exactly once when `remainingMs` reaches 0.
  4. Once from `RunScene.beginRun()` after `run:started`, with `remainingMs: 0`.
  5. On request via `cmd:debug-emit-cooldown` (dev builds only), at any time including while
     paused.
- **Mage hold**: while Void Blink targeting is open the cooldown is held at full
  (`remainingMs === cooldownMs`), so no progress events are emitted. Progress resumes after the
  blink fires. Targeting lasts at most 2000 ms of play time (FR-020). If the player picks no destination, the blink fires automatically,
  so the hold is never longer than that (plus any time the game spends paused).
- **Never emitted by the update loop** while the scene is paused or after the run ended, because
  that loop is not running then. Only rule 5 can emit while paused.
- **Invariants**: `0 <= remainingMs <= cooldownMs`, `cooldownMs > 0`.
- **Consumer**: `HudLayer` renders `ratio = 1 - remainingMs / cooldownMs` and
  `ceil(remainingMs / 1000)` seconds. It keeps no timer of its own.

## `cmd:use-special-skill` (Vue → Phaser): unchanged type, new semantics

```ts
"cmd:use-special-skill": Record<string, never>
```

- Now rejected by the game while the cooldown is active or held, while the Mage's Void Blink
  targeting mode is open, and after the run has ended (`SpecialSkillSystem.disable()` is called
  from `RunScene.endRun()`), regardless of who emits it. A rejected request changes no state and
  emits nothing.

## `cmd:restart-run` (Vue → Phaser): unchanged type, fixed behaviour

- The restarted run receives `equippedWeapon` equal to the restarting run's current weapon. A
  bare-handed run carries `weaponType: "none"`, which is passed through unchanged. The key is
  omitted only when the run had no weapon payload at all (`currentWeaponInfo === null`).

## `cmd:debug-emit-cooldown` (test → Phaser): new, dev builds only

```ts
"cmd:debug-emit-cooldown": Record<string, never>
```

- **Listener**: registered by `RunScene.wireCommands()` only when
  `import.meta.env.DEV`, inside the same guard as
  `cmd:debug-grant-xp`. It must not appear in `dist/`.
- **Behaviour**: calls `SpecialSkillSystem.emitCooldownNow()`, which emits one
  `run:special-cooldown` with the current state. It works while paused and during a level-up
  offer, and is ignored while waiting for start. Changes no state.
- **Emitters**: Cypress only (`cypress/e2e/special-cooldown.cy.ts`).
