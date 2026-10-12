# Feature Specification: Phaser → Vue Boundary Cleanup

**Feature Branch**: `004-bridge-cleanup`

**Created**: 2026-10-12

**Status**: Draft

**Input**: User description: "Clean up the Phaser → Vue boundary (Constitution Principle I legacy debt), as a prerequisite for M16 cloud sync where every persistent write needs one path. Goal: no code under src/game/ imports from src/composables/ or src/components/. Today RunScene imports useGameState and directly reads persistent state (snapshot() for hero stats/equipment at run start and at line ~1103, a subscribe for gear changes during a run) and writes it (setActiveRun/clearActiveRun for run resume, grantLoot on meta:loot-granted, and at run end addHeroXp, addCurrency, recordHighestWave). LootSystem and GearDropSystem import the pure helper createItem from useGameState; SkillTreeSystem imports the pure helper computePassiveBonus from useCharacterStats. Phaser should instead receive the data it needs through bridge events/payloads declared in BridgeEventMap, and announce outcomes through run:*/meta:* events that a Vue-side handler applies to persistent state. Pure helpers move to a shared pure module (e.g. src/data/ or a shared util) importable by both sides. Player-visible behavior must not change: run rewards, hero XP and level-ups (including RunResultModal's "Level up!" display, which currently relies on RunScene calling addHeroXp before emitting run:ended), loot granting, highest-wave records, run resume/surrender (ResumeRunModal awards XP on surrender), and mid-run gear changes all keep working exactly as before, and existing saves stay compatible. Remove the legacy-debt list from Constitution I once it is cleared (SpecialSkillSystem already has no import). Add a guard (lint rule or test) that fails if src/game/ imports Vue-side code again. Existing 320 unit tests and 20 E2E tests are the safety net."

## Context

This is an internal refactor. Its "users" are the player (who must notice no change) and the
developer (who needs one write path for persistent progress before cloud sync, M16).

Today the gameplay engine reads and writes the player's persistent progress (currency, hero XP,
highest wave, inventory, the saved mid-run snapshot) directly, bypassing the bridge. The
inventory of crossings found on 2026-10-12:

| # | Where | Crossing | Direction |
|---|-------|----------|-----------|
| 1 | Run scene, scene creation | Reads hero stats, selected hero, inventory and equipped gear to build the player | read |
| 2 | Run scene, while in lobby / during run | Subscribes to persistent state to refresh player stats (lobby only) and appearance (always) | read |
| 3 | Run scene, `meta:loot-granted` | Grants chest and ground-drop loot (items, gold, diamonds) to persistent state | write |
| 4 | Run scene, heartbeat | Saves the mid-run snapshot (also emitted as `run:heartbeat`) | write |
| 5 | Run scene, run end | Clears the mid-run snapshot | write |
| 6 | Run scene, run end | Records highest wave, adds kill gold, adds hero XP (before emitting `run:ended`) | write |
| 7 | Loot and gear-drop systems | Use the item factory that lives in the Vue state module | pure helper |
| 8 | Skill-tree system | Uses the passive-bonus calculation that lives in the Vue stats module | pure helper |

The hero XP formula (50 per wave survived, +500 on victory) is written once in the run scene
and again, without the victory bonus, in the resume dialog's surrender path.

## Clarifications

### Session 2026-10-12

- Q: Should this feature also add a Prettier check to lint/CI and fix the existing drift? → A: No; formatting enforcement is out of scope and left to a later feature.
- Q: The Phaser canvas is hidden in the lobby (the visible lobby preview is the Vue paper doll, untouched here). How is US3 stated? → A: In terms of the in-run hero: after equipping or switching hero in the lobby, the next run's hero has the matching stats and gear look.
- Q: Can gear change during a run? → A: No; gear is changed only on the lobby's Character/Blacksmith pages. During a run the hero data is only re-sent because other saved progress changes (mid-run save, loot), and those re-sends must not reset run bonuses.
- Q: Should the resume dialog's Surrender writes also move into the single run-outcome module? → A: Yes; every run-outcome write lives in one module (prerequisite for cloud sync).
- Q: Should the import guard also cover the shared modules? → A: Yes; `src/data/` and `src/types/` must not import Vue, Phaser, or either side's code, enforced by the same guard.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Run outcomes are saved exactly as before (Priority: P1)

A player finishes a run (victory, defeat, or ending it from the pause menu). They get the same
gold, diamonds, items, hero XP and highest-wave record as before, the result screen shows the
same numbers and the same "Level up!" indication, and the saved mid-run snapshot is cleared.
The difference is invisible: the engine now only announces the outcome, and the meta-game
side applies it to persistent progress.

**Why this priority**: run-end writes are the largest and most valuable set of direct writes,
and they carry the hidden ordering dependency behind "Level up!".

**Independent Test**: play a run to defeat and another to victory; compare the lobby gold,
hero level/XP, highest wave and inventory before and after with the values the result screen
shows; reload the page and confirm they persisted and that no resume prompt appears.

**Acceptance Scenarios**:

1. **Given** a hero one wave short of a level-up, **When** the run ends, **Then** the result screen shows "Level up!" and the lobby shows the new level, as before.
2. **Given** a run that collected kill gold and opened a boss chest, **When** the run ends, **Then** the persistent gold rises by exactly the kill gold plus the chest gold, each counted once.
3. **Given** a run reaching a wave above the stored record, **When** the run ends, **Then** the highest-wave record equals that wave; below the record, it is unchanged.
4. **Given** a run ends, **When** the page is reloaded, **Then** no resume prompt appears.

---

### User Story 2 - Loot and mid-run saves keep their timing (Priority: P1)

During a run, opening a boss chest or picking up a gear drop adds the loot to the player's
inventory and currency at the same moment it does today, and the periodic mid-run save keeps
happening, so closing the tab mid-run and coming back still offers the resume prompt with the
loot already kept.

**Why this priority**: these writes happen mid-run; moving them must not lose loot or the
resume snapshot when the tab is closed abruptly.

**Independent Test**: open a boss chest, close the tab before the run ends, reopen: the
chest's items and currency are in the inventory and the resume prompt appears.

**Acceptance Scenarios**:

1. **Given** a run in progress, **When** a boss chest opens, **Then** its items, gold and diamonds are in persistent progress before the run ends.
2. **Given** a run in progress past the first save interval, **When** the tab is closed and reopened, **Then** the resume prompt appears with the last saved wave.
3. **Given** the player resumes a saved run, **When** they play on and the run ends, **Then** the outcome is applied once, as in Story 1.
4. **Given** the resume prompt, **When** the player surrenders, **Then** they receive the saved gold and the same hero XP as today, and the saved run is cleared.

---

### User Story 3 - The engine receives hero and gear data through the bridge (Priority: P2)

The player's hero, stats and equipped gear reach the engine through declared bridge messages
instead of the engine reading persistent state. After the player equips gear or selects another
hero in the lobby, the next run's hero has the matching stats and gear look. Gear can only be
changed in the lobby, but the hero data is re-sent during a run whenever saved progress changes
(the periodic mid-run save, loot grants); those re-sends must not reset run bonuses such as
level-up cards. (The lobby's visible hero preview is the meta-game paper doll, which this feature
does not change.)

**Why this priority**: removes the remaining read crossings; lower than P1 because reads cannot
corrupt saves.

**Independent Test**: in the lobby, equip a different weapon and armor and switch heroes,
then start a run: the in-run hero shows that gear and its stats match the hero sheet.

**Acceptance Scenarios**:

1. **Given** the lobby, **When** the player equips or unequips gear and then starts a run, **Then** the in-run hero's appearance and stats reflect that gear.
2. **Given** the lobby, **When** the player selects another hero, **Then** the next run starts with that hero's stats and appearance.
3. **Given** a cold page load straight into the lobby, **When** the player starts a run without changing anything, **Then** the in-run hero is the selected hero with its saved gear and stats.
4. **Given** a run in progress with a level-up card already applied, **When** the hero data is re-sent (e.g. after a mid-run save or a loot grant), **Then** the run bonuses already earned are kept.

---

### User Story 4 - The boundary stays clean (Priority: P2)

A developer who adds an import from gameplay code to meta-game state or UI code (or the
reverse, other than the bridge) gets a failing check before the change can merge.

**Why this priority**: without a guard the debt returns; it costs little once the crossings
are gone.

**Independent Test**: temporarily add a forbidden import in a gameplay file; the standard
verification fails and names the file; remove it and verification passes.

**Acceptance Scenarios**:

1. **Given** a gameplay file importing meta-game state or UI code, **When** verification runs, **Then** it fails and names the offending file.
2. **Given** a meta-game file importing a gameplay scene or system (not the bridge), **When** verification runs, **Then** it fails.
3. **Given** a shared data or type module importing the UI framework, the game engine, or either side's code, **When** verification runs, **Then** it fails.
4. **Given** the cleaned codebase, **When** verification runs, **Then** it passes.

---

### Edge Cases

- The run ends while the meta-game side is not listening for outcomes (e.g. during teardown or a fast restart): the outcome must still be applied exactly once, never zero times, never twice.
- Restart from the pause menu: the abandoned run's outcome is applied the same way it is today (no extra rewards, no lost rewards).
- A heartbeat arriving after the run has ended must not re-create the cleared mid-run snapshot.
- Loot granted in the same frame the run ends is counted once.
- An old save (made before this feature) loads with all progress intact and, if it has a mid-run snapshot, can still be resumed or surrendered.
- Hero XP at the level cap behaves as today (feature 003 rules).
- The debug XP command keeps working.

## Requirements *(mandatory)*

### Functional Requirements

**Boundary**

- **FR-001**: No gameplay-engine code may import meta-game state modules or UI components. Code shared by both sides must live in shared pure modules with no dependency on either side (no UI framework, no game engine, no meta-game or engine code).
- **FR-002**: The item factory and the passive-bonus calculation must move to shared pure modules, with identical results for identical inputs (apart from the generated item id); both sides use the shared versions and the old Vue-side exports either re-export them or are removed.
- **FR-003**: Every new or changed message between the two sides must be declared in the bridge event map with a typed payload, following the existing naming rule (`cmd:*` from meta-game to engine, `run:*`/`meta:*` from engine to meta-game).

**Writes: one path**

- **FR-004**: All writes to persistent progress caused by gameplay (loot grants, kill gold, hero XP, highest wave, mid-run snapshot save and clear, and the run-end passive points and stage unlocks that the result screen applies today) must be performed by the meta-game side in response to bridge messages from the engine. The engine must not write persistent progress.
- **FR-005**: The run-end message must carry everything the meta-game side needs to apply the outcome (at least: waves survived, victory, the hero XP earned, and the kill gold not already granted mid-run), so that no value is recomputed from engine internals on the meta-game side.
- **FR-006**: The outcome must be applied before any UI that displays its consequences reads them, so that the result screen's "Level up!" indication and the lobby values are correct without relying on handler registration order or on the engine performing the write.
- **FR-007**: The run outcome must be applied exactly once per ended run, including a resumed run. A restart from the pause menu ends no run and applies no outcome, as today.
- **FR-008**: Mid-run loot grants and mid-run snapshot saves must be persisted at the same moments as today (on chest open / drop pickup, and on each heartbeat), not deferred to run end.
- **FR-009**: The hero XP formula must be defined once and used by both the run-end path and the surrender path. Surrender from the resume dialog applies its outcome through the same meta-game module as run outcomes (the dialog does not write persistent state itself) and keeps today's result (saved gold, wave × 50 XP, no victory bonus, no highest-wave update, saved run cleared).

**Reads**

- **FR-010**: The engine must receive the selected hero, its stats, and the inventory and equipped gear it needs through bridge messages, both at startup in the lobby and whenever they change.
- **FR-011**: Gear can only be changed in the lobby (no inventory access during a run). Re-sent hero data must update the player's stats only while waiting for a run to start (not during an active or resumed run, where re-sends come from mid-run saves and loot grants); appearance updates apply at any time — the same rules as today.

**Guard and governance**

- **FR-012**: The project's standard verification (lint/build/unit tests, run locally and in CI) must fail when gameplay code imports meta-game state or UI code, when meta-game/UI code imports gameplay code other than the bridge, or when a shared pure module imports the UI framework, the game engine, or either side's code.
- **FR-013**: Once the crossings are gone, the constitution's Principle I "Legacy debt" list must be removed (with a version bump and sync-impact note per the constitution's amendment rules), and project docs that describe the old direct writes (code comments, CLAUDE.md if affected) updated.
- **FR-014**: Formatting enforcement (a Prettier check in lint/CI) is out of scope for this feature; it is left to a later feature.

**Compatibility**

- **FR-015**: The save format must not change in a way that breaks existing saves; no save-schema version bump is expected. If one turns out to be needed, it must come with a migration and test.
- **FR-016**: All existing unit and end-to-end tests must keep passing; tests that exercised the old direct writes are updated to exercise the new path, not deleted without replacement.

### Key Entities

- **Run outcome**: what the engine announces when a run ends — waves survived, victory, stage, hero XP earned, kill gold, and the reward summary already shown on the result screen.
- **Loot grant**: items, gold and diamonds from a chest or gear drop, announced mid-run.
- **Mid-run snapshot**: the existing resumable run state, announced on each heartbeat and cleared at run end.
- **Hero loadout**: selected hero, its stats, inventory and equipped gear, sent from the meta-game side to the engine.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Zero imports from gameplay code to meta-game state or UI code, and zero imports from meta-game/UI code to gameplay code other than the bridge, confirmed by the automated guard.
- **SC-002**: 100% of persistent-progress writes caused by gameplay go through one meta-game-side path that reacts to bridge messages (verifiable by searching for persistent-write calls in gameplay code: none).
- **SC-003**: For the same play-through, gold, diamonds, inventory, hero level/XP, highest wave and resume behavior are identical before and after the change (covered by automated tests for each value, plus the existing hero-leveling end-to-end test).
- **SC-004**: All existing unit tests (320) and end-to-end tests (20) pass, plus new tests for the run-outcome applier, the loot/heartbeat path, and the guard.
- **SC-005**: Saves created before this feature load and resume with no loss of progress.

## Assumptions

- The guard is part of the existing verification commands (lint or unit tests) so it runs locally and in the CI merge gate without new CI jobs.
- The meta-game-side outcome handler is long-lived (registered once for the app's lifetime, not tied to a modal being mounted), so outcomes are not lost when no result screen is shown.
- The engine continues to compute run results (XP earned, kill gold); only applying them to persistent progress moves.
- The engine's own run state (current XP bar, waves, enemies) is unaffected; Principle II's ownership split stays as is.
- `SpecialSkillSystem` already has no forbidden import (removed in feature 001); it only needs to leave the constitution's debt list.
- No new player-facing features, balance changes, or UI changes are in scope.
