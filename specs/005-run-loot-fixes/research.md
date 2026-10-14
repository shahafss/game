# Research: Run Loot & Stage Flow Fixes

**Feature**: 005-run-loot-fixes | **Date**: 2026-10-12

Each entry records a design decision, why it was chosen, and what else was considered. Code
references are to the state of `dev` after feature 004.

## R1 — Reload-safe loot grants (FR-018, SC-006)

**Finding.** Loot is granted mid-run through `meta:loot-granted` (`GearDropSystem.collectDrop`,
`BossDirector.openChest`), which `useGameplaySync` applies with `grantLoot()`. The run itself is
saved separately by `run:heartbeat` every 3 s (`setActiveRun()`). A reload between a grant and the
next heartbeat leaves the reward in the inventory while the saved run still has the drop/chest on
the ground. On resume it can be collected again (duplicate), and the run's record of it is lost.

`useGameState` persists through one deep watcher and a debounced saver (`createDebouncedSaver`,
250 ms) that serializes the **whole** state in one write. Two mutations made in the same
synchronous tick are therefore always written together.

**Decision.** Replace `meta:loot-granted` with one event, `run:loot-collected`, that carries the
reward **and** a fresh `MidRunSnapshot` taken after the scene has applied the collection (drop
released / chest released and its items spilled / ledger updated). The `useGameplaySync` handler
calls `grantLoot(...)` and then `setActiveRun(snapshot)` synchronously, so both land in the same
persisted write. A reload before that write loses both (the drop or chest is still on the ground
in the saved run and nothing was granted); after it, both are in effect.

**Alternatives considered.**
- Keep `meta:loot-granted` and emit an extra `run:heartbeat` right after it. Works only by
  relying on two emits staying in one tick; easy to break by a later refactor, and the contract
  does not express the coupling. Rejected.
- Flush the save synchronously on every grant. Persistence is async (Capacitor Preferences);
  ordering two async writes is harder than writing once. Rejected.

## R2 — One run-loot ledger (FR-014a, FR-019, FR-020)

**Finding.** The run's collected loot is split between `BossDirector.runLoot` (chest items, gold,
diamonds) and `GearDropSystem.runLoot` (drop items). Neither is saved, so after a resume the
result screen only shows loot from after the reload (deferred issue 5, now in scope).

**Decision.** A small pure class `RunLootLedger` (`src/game/systems/RunLootLedger.ts`, no Phaser
import) owned by `RunScene`. `GearDropSystem`, `BossDirector` and `VictoryCollector` do not touch
it or the bridge: they report each collection through an `onLootCollected({ items, gold,
diamonds })` callback given by `RunScene`, whose single handler records it in the ledger, builds
the snapshot and emits `run:loot-collected` (R1). The ledger holds
`items`, `gold`, `diamonds` for the whole run, is seeded from `MidRunSnapshot.collectedLoot` on
resume, and is written into every snapshot. A pure helper `buildRunRewards(ledger, killGold, heroXp)` (`src/game/util/buildRunRewards.ts`)
builds `run:ended.rewards` from it for `endRun()`. Both per-system
`runLoot` fields and their `totalRunLoot` getters are removed.

With chest spill (R5), chest items are recorded when the spilled item is **picked up** (as a gear
drop), while the chest's gold and diamonds are recorded when the chest opens.

**Alternatives considered.** Keep two ledgers and save both. Two sources of truth for one list;
rejected.

## R3 — Collected-items list on the pause and resume screens (FR-011–FR-014)

**Decision.** Both screens read `gameState.state.activeRun?.collectedLoot.items`. Because of R1,
`activeRun` is rewritten in the same tick as every grant, so it is always current while the run is
live, and it is exactly what the resume screen needs after a reload. No new bridge event and no
Vue-side accumulator are needed. A new run's first heartbeat (`beginRun()` →
`saveHeartbeatSnapshot()`) writes an empty ledger, so earlier runs never leak in (FR-012); a run
that ended has `activeRun` cleared by `applyRunOutcome`.

The list is rendered by one shared component, `RunItemsList` (`src/components/game/RunItemsList.tsx`),
used by `PauseOverlay` and `ResumeRunModal`. Skills lists stay as they are (FR-014): the pause
screen rebuilds them from `run:levelup-applied` / `run:skills-restored`, the resume screen from
`activeRun.activeUpgrades`. Both gain regression tests.

**Alternatives considered.** A Vue-side list fed by bridge events (like the skills list). Needs
its own reset/restore logic and would duplicate state the save already holds. Rejected.

## R4 — Pickup magnet for gear drops (FR-021, FR-022, FR-023)

**Finding.** `Player.pickupRadius` exists (base 80 from `src/types/character.ts`, raised by the
"wide_magnet" passive and stat bonuses), is shown in the stats panel, but no gameplay code reads
it. Gear drops and chests are collected by arcade-physics overlap with the player body only.

**Decision.** `GearDropSystem.update(deltaMs)` runs an allocation-free loop like
`XpSystem.update`: a grounded drop whose squared distance to the player is within
`player.pickupRadius²` switches to "pulled", its bob tween is killed, and it moves toward the
player at `LOOT_MAGNET_SPEED` each frame. On reaching `LOOT_COLLECT_RADIUS` it is collected:
recorded in the ledger, removed from the snapshot set, `run:loot-collected` emitted, then a short
cosmetic flash plays before the pool release. The radius is read every frame, so stat changes
apply immediately (FR-022). The player↔gear-drop and player↔chest physics overlaps are removed;
`GearDrop` and `Chest` become plain sprites (no arcade bodies or groups), since nothing else uses
them (Principle VI).

Tuning constants live in a new `src/data/loot.config.ts` (Principle VI): magnet speed (320 px/s,
same as XP), collect radius (18 px, same as XP), spill distance range, spill duration, victory
pull speed and victory time cap.

**Alternatives considered.** A physics circle overlap sized to the radius. Needs resizing on stat
changes and gives no "pulled" state for the animation. Rejected.

## R5 — Chests open by proximity and spill their items (FR-021a, FR-021b)

**Decision.** `BossDirector.update` checks closed chests against `player.pickupRadius²`; in range,
the chest plays its existing open tween in place. On completion: roll `rollChestLoot(wave, true)`,
record gold/diamonds in the ledger, ask `GearDropSystem.spawnSpilled(x, y, item)` for each item,
release the chest, and report the collection (`items: []`, the chest's gold/diamonds) so a
`run:loot-collected` with a snapshot that contains the spilled drops and not the chest is emitted.

**Full drop pool (plan review C1).** The gear-drop pool holds 60 drops and `acquire()` returns
`null` when full; victory can open up to 10 chests with 2–3 items each. `spawnSpilled` therefore
returns `boolean`; every item that could not be spawned is put in the chest's reported `items`,
so it is granted, recorded in the ledger and saved at once instead of being lost.

`spawnSpilled` picks a random angle and a distance in `[SPILL_MIN, SPILL_MAX]` px (clamped to the
world bounds), stores it as the drop's landing point, and tweens the drop there over
`SPILL_DURATION_MS`. While spilling, the drop is not pullable and the snapshot iterator reports its
**landing** point, so a reload mid-flight restores it where it would have landed. On landing it is
a normal grounded drop and the next frame's radius check decides whether it is pulled (FR-021b).

**Chest in the snapshot (FR-001, FR-003).** A chest is released only in the open-tween callback,
in the same tick that grants its rewards. So "alive" means "rewards not yet granted"; the snapshot
iterator records every alive chest, including one whose open tween is playing (the current
`isOpen` filter is dropped). `hydrateLoot` gains the `"chest"` branch using the existing
`BossDirector.spawnChest`. A chest restored mid-open is closed again and reopens when the hero is
in range.

## R6 — Victory auto-collect (FR-005–FR-010c, SC-002, SC-003a)

**Finding.** `SpawnDirector.fireVictory()` calls `onVictory`, wired to `endRun(true)`, which
pauses physics and emits `run:ended` immediately. Victory fires only after the last wave is fully
cleared (no enemies, no bosses) and the 3 s break has elapsed.

**Decision.** A focused system, `VictoryCollector` (`src/game/systems/VictoryCollector.ts`), owns
the phase between victory and `endRun(true)`. `onVictory` now calls `victoryCollector.begin()`:

1. Mark the run as collecting: `spawner.stop()`, `specialSkills.disable()` and its blink torn
   down (an active Mage Void Blink would otherwise keep `timeScale` at 0.2 and slow the pull,
   plan review W8); `cmd:pause` and ESC are ignored; enemy/boss contact damage is skipped; and
   `update()` skips enemies, projectiles, basic attack, combat, special skills, XP and spawner and
   drives only the player, gear drops, chests and the collector with the **unscaled** `delta`.
   In a real victory there is nothing left to fight; skipping the combat systems makes FR-010c
   hold by construction, also for the dev trigger (plan review W1).
2. Release every XP gem without granting XP (FR-010) — hero XP is wave-based.
3. Open every alive chest at once (R5 spill), and switch all gear drops — present and spilled —
   to "victory pull": pulled regardless of radius, at a speed of
   `max(LOOT_MAGNET_SPEED, distance / VICTORY_PULL_TARGET_MS)` so far drops still arrive in time.
4. Each arrival is credited through the normal collect path (R1/R2).
5. Each frame, when no chest and no drop is alive, call `endRun(true)`.
6. A scene-clock cap `VICTORY_COLLECT_MAX_MS` (2 500 ms) credits anything still in flight in one
   `run:loot-collected` and calls `endRun(true)`, keeping the result screen within 3 s
   (FR-010b). Scene-clock time stops while a level-up offer pauses the scene, so an offer that
   was triggered in the victory frame is answered first and then collection continues.

`endRun()` reads the ledger, so the result screen includes everything collected (FR-007).
Death and surrender do not go through the collector (FR-009).

**Reload during victory collect.** Heartbeats and `run:loot-collected` snapshots keep being saved
during the phase, so every reward is either still on the ground in the save or already granted
and in the ledger. Resuming such a save restores the last wave with no enemies: the
`SpawnDirector` restore path ("waiting" → break → `fireVictory`) re-fires victory after the break,
and the collector finishes the job. No snapshot flag is needed.

**Alternatives considered.** Credit all ground loot instantly at victory without animation — the
user asked for the magnet animation. A fixed-duration tween per drop — would not reuse the collect
path. Both rejected.

## R7 — Locked stage guard (FR-015–FR-017, SC-004)

**Finding.** `StageCarousel` keeps the visible card index in a local ref and calls
`stageManager.selectStage()` only for unlocked cards. `HomeView` enables START from
`canStartRun = isStageUnlocked(selectedStage)`, which stays true while a locked card is shown, and
starts `selectedStage` (the last unlocked stage, not the one on screen).

**Decision.** `HomeView` owns a `viewedStageId` ref. `StageCarousel` gets an
`onViewedStageChange(stageId)` prop and calls it on mount and whenever the visible card changes
(locked or not). START is enabled only when `viewedStageId` is set and unlocked (reactive on
`unlockedStages`), and `handleStartBattle` re-checks it and starts `viewedStageId`. The persisted
`selectedStage` behaviour is unchanged.

**Alternatives considered.** Module-level "viewed stage" state in `useStageManager`. Adds global
UI state for a parent/child concern. Rejected.

## R8 — Save compatibility (Constitution II, FR-004, FR-014b, SC-005)

**Decision.** `MidRunSnapshot` gains `collectedLoot?: RunLootSnapshot` (`{ items, gold,
diamonds }`). `normalizeSave` defaults it to `{ items: [], gold: 0, diamonds: 0 }`; the existing
`"chest"` member of `LootSnapshot` is unchanged and older saves simply have none. No
`SAVE_VERSION` bump. Round-trip tests cover: old save without the field, save with chests and
collected loot, and chest entries in `hydrateLoot`.

## R9 — Bridge cleanup (Principle VI)

`meta:loot-granted` is replaced by `run:loot-collected` and removed. `meta:chest-opened` has no
emitter or listener today and is removed. The `useGameplaySync` tests that emit
`meta:loot-granted` are rewritten for the new event (reason: the event was replaced).

## R10 — Test hooks for E2E (Constitution III)

Cypress needs chests and drops near the hero, and a fast victory, without playing whole stages.
Following the `cmd:debug-grant-xp` pattern, two dev-only commands are registered under
`import.meta.env.DEV`: `cmd:debug-spawn-loot` (`kind: "gear" | "chest"`, offset from the hero) and
`cmd:debug-trigger-victory` (calls the same path as `onVictory`). Both are ignored while waiting
for start, after the run ended, or while paused. `cmd:debug-spawn-loot` takes an optional `item`
so E2E specs can match items by `id` instead of counting (natural 1 % enemy drops would break
counts). `cmd:debug-trigger-victory` first releases every enemy and boss, so the dev path reaches
the same state as a real victory.

## R12 — Save when the page is hidden or closed (FR-025)

**Finding.** Saves are debounced by 250 ms and nothing flushes them on unload, so a reload inside
that window drops the latest grant (consistently: neither reward nor pickup).

**Decision.** `useGameState` gets `installSaveOnHide(target: Window = window): () => void`, which
listens to `pagehide` and to `visibilitychange` (when `document.visibilityState === "hidden"`;
also fires when a Capacitor app goes to the background) and calls `flushSave()` without awaiting.
`flushSave()` awaits the pending debounced write (if any) and then writes; with the Capacitor
Preferences proxy already loaded, every step is a microtask, and microtasks queued by the event
handler run before the page unloads. `App.tsx` installs it next to
`installGameplaySync()` and disposes it in `onUnmounted`. No-op before hydration (the save must not
overwrite a not-yet-loaded save with defaults; reuse the existing `isReady` guard). The reload E2E
in US3 proves the behaviour in a real browser.

**Alternatives considered.** A synchronous `localStorage` write on hide — duplicates
`usePersistence` and couples to the Preferences key prefix. Rejected.

## R13 — Restore the hero position on resume (FR-026)

**Finding.** `MidRunSnapshot.heroPosition` is written by `buildHeartbeatSnapshot` but never read;
`RunScene.create()` builds the player at (0, 0). With the pickup magnet, a resume would grab or open
any loot near the centre.

**Decision.** A pure helper `resolveResumePosition(saved, worldMin, worldMax)`
(`src/game/util/resolveResumePosition.ts`) returns the saved point clamped to the world bounds, or
(0, 0) when it is missing or not finite. `beginRun()` moves the player container there on resume,
before hydrating loot and before the first heartbeat (the camera follows the container).

## R11 — Testability of RunScene glue (Constitution III, plan review C2)

`RunScene` has no unit harness. Logic that would otherwise live only there is moved into small
tested units: the loot handler (`createLootCollectedHandler`, records → snapshot → emit, and the
"run not live → do nothing" guard), `buildRunRewards`, `hydrateRunLoot`, `VictoryCollector`. The
remaining wiring (constructor arguments, update order, pause/ESC/damage guards) is covered by each
story's Cypress spec, which is written and seen failing **before** the wiring task.

`useGameplaySync` adds a Vue-side guard: on `run:loot-collected` the loot is always granted, but
`setActiveRun(snapshot)` is skipped when `state.activeRun === null` (the run already ended or was
surrendered), so a late event can never resurrect a finished run.

## Known gap, out of scope

`RunScene.hydrateEnemies` skips bosses, so a boss alive at reload is lost (and with it its future
chest). Not part of the approved spec; recorded for a future feature.

(The hero-position gap found in review is now in scope: R13, FR-026.)
