# Feature Specification: Run Loot & Stage Flow Fixes

**Feature Branch**: `005-run-loot-fixes`

**Created**: 2026-10-12

**Status**: Approved (2026-10-12)

**Input**: User description: "Fix run loot and stage flow issues found while testing feature 004. (1) Uncollected chests vanish on reload. (2) A stage victory ends the run before the player can collect chests or drops still on the ground; on victory all remaining loot must be auto-collected and credited. (3) The pause modal and the resume modal do not show the items collected so far this run. (4) The player can start a battle on a locked stage. Out of scope: the surrender result screen showing no items picked up after a resume/reload (deferred)." Clarified 2026-10-12: the collected-items list is saved with the run and also feeds the result screens (pulls issue 5 into scope); victory auto-collect magnetizes loot to the hero like XP orbs; the pause/resume screens keep showing level-up skills; the hero's saved position is restored on resume; loot granted mid-run must never be lost from, or duplicated by, a reload, and the result screen totals (items, gold, diamonds) must cover the whole run; gear drops within the hero's pickup radius are magnetized to the hero; a drop still flying to the hero when the hero dies or the player surrenders is not granted; the game saves immediately when the page is hidden or closed; the victory time limit counts play time only; chests are not pulled: a chest opens in place when the hero is within the pickup radius, its items spill out around it, and spilled items that land within the pickup radius are pulled to the hero and picked up.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Chests on the ground survive a reload (Priority: P1)

A player kills a boss, which drops a treasure chest. Before walking to it, the app is closed or the page reloads. When the player resumes the run, the chest is still on the ground at the same spot and can be opened as normal.

**Why this priority**: Losing a boss chest is silent loss of the run's most valuable reward. Save integrity is the project's top rule.

**Independent Test**: Start a run, kill a boss, leave the chest unopened, wait for the run to be saved, reload, resume, and confirm the chest is there and opens with normal rewards.

**Acceptance Scenarios**:

1. **Given** an unopened chest is on the ground and the run has been saved since it appeared, **When** the player reloads and resumes the run, **Then** the chest is on the ground at its saved position and can be opened.
2. **Given** a resumed run with a restored chest, **When** the hero comes within the pickup radius, **Then** it opens and grants rewards exactly as a chest that was never saved would.
3. **Given** a chest was already opened before the save, **When** the player resumes, **Then** no chest is restored for it (no duplicate rewards).
4. **Given** a save created before this feature (with no chests recorded), **When** the player resumes, **Then** the run resumes normally with no errors.

---

### User Story 2 - Victory collects everything left on the ground (Priority: P1)

A player clears the final wave of a stage. Some gear drops and an unopened boss chest are still lying on the ground. When victory triggers, every unopened chest opens where it stands and spills its items, and then all gear on the ground (including the spilled items) is pulled ("magnetized") to the hero, the same way XP orbs fly to the hero, and is collected automatically. Once the last piece arrives, the victory result screen appears and includes it.

**Why this priority**: The run currently throws away rewards the player earned, at the moment that should feel most rewarding.

**Independent Test**: Win a stage while leaving at least one gear drop and one chest on the ground; watch the chest open and all the gear fly to the hero, then confirm the items and chest rewards appear in the victory result and in the inventory/currency afterwards.

**Acceptance Scenarios**:

1. **Given** uncollected gear drops are on the ground, **When** the stage is won, **Then** every one of those items is added to the player's inventory and listed in the victory result.
2. **Given** one or more unopened chests are on the ground, **When** the stage is won, **Then** each chest opens in place, its rewards are rolled exactly once, its items spill out and are pulled to the hero, and its items, gold and diamonds are credited and listed in the victory result.
3. **Given** a chest or gear drop was in the middle of being opened/picked up when victory triggered, **When** the run ends, **Then** its rewards are credited exactly once (neither lost nor doubled).
4. **Given** loot is on the ground, **When** the stage is won, **Then** each piece visibly moves to the hero (like XP orbs) before it is collected, and the victory result screen appears only after all of it has been collected.
5. **Given** the stage is won, **When** auto-collection is running, **Then** no enemies spawn or attack, the hero cannot be harmed, and no level-up offer appears.
6. **Given** loot is on the ground, **When** the player dies or surrenders (not a victory), **Then** behavior is unchanged: uncollected ground loot is not granted.

---

### User Story 3 - See the items and skills collected this run, including across a reload (Priority: P2)

A player pauses mid-run and wants to see what they've picked up so far. The pause screen shows the items collected this run and the level-up skills acquired this run (e.g. "Iron Skin", "Swift Feet", "Arcane Orb"). Likewise, when the player returns to the game and is offered to resume an interrupted run, the resume screen shows both. The run remembers its collected items across a reload, so when the run ends (victory, defeat or surrender) the result screen lists every item collected in the run, including those picked up before the reload.

**Why this priority**: Quality-of-life visibility; nothing is lost without it, but it helps the player decide whether to push on or surrender.

**Independent Test**: Pick up a gear drop, open a chest and take a level-up skill; pause and confirm both items and the skill are listed; reload and confirm the resume screen lists them; resume, pick up one more item, surrender, and confirm the result screen lists all three items.

**Acceptance Scenarios**:

1. **Given** the player has collected items this run, **When** they pause, **Then** the pause screen lists every collected item with its name and rarity.
2. **Given** the player has collected no items this run, **When** they pause, **Then** the pause screen shows a clear empty-state message.
3. **Given** a new run starts after a previous run, **When** the player pauses, **Then** only items from the current run are listed.
4. **Given** an interrupted run is waiting to be resumed, **When** the resume screen appears, **Then** it lists the items collected in that run before the interruption.
5. **Given** a run was resumed after a reload, **When** the player pauses, **Then** the pause screen lists the items collected both before and after the reload.
6. **Given** the player has acquired level-up skills this run, **When** they pause or see the resume screen, **Then** those skills are listed on that screen.
7. **Given** a run was resumed after a reload, **When** it ends by victory, defeat or surrender, **Then** the result screen lists every item collected in the run, before and after the reload, each exactly once.

---

### User Story 4 - A locked stage cannot be started (Priority: P1)

On the home screen the player swipes the stage carousel onto a stage they haven't unlocked yet. The start-battle button is disabled while that locked stage is shown, so the player cannot start any run from it. Swiping back to an unlocked stage re-enables the button and starts the stage that is shown.

**Why this priority**: It breaks stage progression: the player can start a run that doesn't match the stage on screen.

**Independent Test**: With only stage 1 unlocked, swipe to stage 2, confirm the start button is disabled and tapping it does nothing; swipe back to stage 1 and confirm it starts stage 1.

**Acceptance Scenarios**:

1. **Given** the carousel shows a locked stage, **When** the player looks at the start button, **Then** it is visibly disabled.
2. **Given** the carousel shows a locked stage, **When** the player taps the start button, **Then** no run starts.
3. **Given** the player swipes from a locked stage back to an unlocked one, **When** they tap start, **Then** the run starts on the stage that is shown.
4. **Given** any unlocked stage is shown, **When** the player taps start, **Then** the run that starts is always the stage shown on screen.

---

### User Story 5 - Nearby loot is pulled to the hero (Priority: P2)

A player walks close to a gear drop but not exactly onto it. Once it is within the hero's pickup radius, it flies to the hero (like XP orbs do) and is picked up, so the player doesn't have to line up precisely with it.

Chests are not pulled. When the hero comes within the pickup radius of a chest, the chest opens where it stands and its items fly out of it in random directions, landing on the ground within a small radius of the chest. Spilled items that land within the hero's pickup radius are pulled to the hero and picked up; the others stay on the ground as normal gear drops until the hero comes within range.

**Why this priority**: Makes picking up loot less fiddly on a touch screen; not a correctness bug.

**Independent Test**: Drop gear near the hero, walk to within the pickup radius without touching it, and confirm it flies to the hero and is collected; stay outside the radius and confirm it stays put. Approach a chest, confirm it opens without moving when in range, its items scatter around it, and the ones within range fly to the hero.

**Acceptance Scenarios**:

1. **Given** a gear drop is on the ground, **When** the hero comes within the pickup radius, **Then** the drop moves to the hero with an animation and is collected on arrival.
2. **Given** an unopened chest is on the ground, **When** the hero comes within the pickup radius, **Then** the chest stays in place and opens, its rewards are rolled once, and its items fly out and land at random spots within a small radius around the chest.
2a. **Given** a chest has spilled its items, **When** a spilled item lands within the hero's pickup radius, **Then** it is pulled to the hero and picked up; **When** it lands outside the radius, **Then** it stays on the ground as a normal gear drop.
3. **Given** loot is outside the pickup radius, **When** the hero stays out of range, **Then** the loot stays where it is.
4. **Given** the hero's Pickup Radius stat has been increased, **When** loot is checked against the radius, **Then** the larger radius is used.

---

### Edge Cases

- A chest is mid-open (animation playing, rewards not yet granted) when the run is saved and the page reloads: the chest must be restored as unopened, so its rewards are not lost.
- Many chests on the ground at once (several bosses killed): all are saved and restored.
- Victory triggers while the pause screen or a level-up offer is open: auto-collection still happens once and the result is correct. A level-up offer already triggered in the frame victory fires (by XP collected just before) is shown and answered first; no new offer can appear once auto-collection has started.
- The app is closed or reloads during the victory auto-collect animation: no rewards are lost or doubled (the loot not yet credited is either still on the ground in the saved run or already credited and in the collected list, never both).
- Loot is far off-screen at victory: it still reaches the hero within the collect-animation time limit.
- Loot is picked up (gear drop or chest) and the page reloads a moment later: the reward is in the player's inventory/currency, it is in the run's collected list, and the drop or chest is gone from the ground. A reload can never lose the record of granted loot or bring granted loot back to be collected a second time.
- XP gems left on the ground at victory: they carry no reward outside the run (hero XP is based on waves survived), so they are cleared without triggering a level-up offer.
- The stage list changes while a locked card is shown (e.g. a stage unlocks): the start button reflects the shown card's current lock state.
- Resuming a save from before this feature: no chest data and no collected-items data; resume works and the lists start empty.

## Requirements *(mandatory)*

### Functional Requirements

**Chest persistence (Story 1)**

- **FR-001**: The mid-run save MUST record every unopened chest on the ground with its position, including a chest whose open animation has started but whose rewards have not yet been granted.
- **FR-002**: Resuming a run MUST restore every recorded chest at its saved position, openable with normal reward behavior.
- **FR-003**: A chest whose rewards were already granted MUST NOT be recorded or restored.
- **FR-004**: Saves without chest data (older saves) MUST continue to load and resume without loss of any other data.
- **FR-026**: Resuming a run MUST place the hero at the saved position (kept inside the map bounds), so restored loot and chests are where the player left them relative to the hero (clarified 2026-10-12). A missing or invalid saved position falls back to the map centre.

**Victory auto-collect (Story 2)**

- **FR-005**: When a stage is won, the system MUST collect all uncollected gear drops on the ground and credit their items to the player.
- **FR-006**: When a stage is won, the system MUST open every unopened chest on the ground in place, rolling its rewards exactly once; its items spill out and are auto-collected with the rest of the gear, and its gold and diamonds are credited.
- **FR-007**: Loot collected by victory auto-collect MUST appear in the victory result screen's rewards, together with loot collected during the run.
- **FR-008**: Loot in the middle of being collected when victory triggers MUST be credited exactly once.
- **FR-009**: Auto-collect MUST happen only on victory; death and surrender keep the current behavior.
- **FR-010**: XP gems on the ground at victory MUST NOT trigger level-up offers.
- **FR-010a**: Victory auto-collect MUST visibly move every gear drop on the ground (including items spilled from chests) to the hero, in the same magnetized style as XP orbs, regardless of distance, and credit each one on arrival.
- **FR-010b**: The victory result screen MUST appear only after all auto-collected loot has been credited, and no later than 3 seconds of play time after victory triggers (time spent on a level-up offer that was already open does not count; clarified 2026-10-12).
- **FR-010c**: During victory auto-collect, no enemies spawn or act, the hero takes no damage, and the run cannot end a second time.

**Collected items visibility (Story 3)**

- **FR-011**: The pause screen MUST list the items collected so far in the current run (gear drops and chest items, including those collected before a reload), showing at least each item's name and rarity, plus an empty state when there are none.
- **FR-012**: The collected-items list MUST reset when a new run starts and MUST NOT show items from earlier runs.
- **FR-013**: The mid-run save MUST record the items collected so far in the run, and the resume screen MUST list them.
- **FR-014**: The pause and resume screens MUST keep listing the level-up skills acquired this run (e.g. "Iron Skin", "Swift Feet", "Arcane Orb"), including after a reload.
- **FR-014a**: The run result screen (victory, defeat, surrender) MUST list every item collected in the run, including items collected before a reload, each exactly once.
- **FR-014b**: Saves without a collected-items list (older saves) MUST load with an empty list.

**Reload safety and whole-run totals**

- **FR-025**: When the page is hidden or closed (tab switch, app sent to background, reload, close), any pending save MUST be written immediately, so a reload right after a pickup keeps it (clarified 2026-10-12).

- **FR-018**: Whenever loot is granted mid-run (gear drop picked up, chest opened), the change MUST be saved together with the run's saved state, so that after any reload either all of it is in effect or none is: for a gear drop, the item in the inventory, its entry in the run's collected record, and its removal from the ground; for a chest, the chest's removal, its gold and diamonds credited, and its spilled items saved on the ground as gear drops.
- **FR-019**: The mid-run save MUST record the gold and diamonds collected from loot so far in the run (in addition to the kill gold it already records).
- **FR-020**: The run result screen MUST show the whole run's items, gold and diamonds, including amounts collected before any reload, each counted exactly once.

**Pickup magnet (Story 5)**

- **FR-021**: Gear drops that come within the hero's pickup radius MUST be pulled to the hero with an animation in the same style as XP orbs, and collected on arrival.
- **FR-021a**: Chests MUST NOT be pulled. An unopened chest MUST open in place when the hero comes within the pickup radius, roll its rewards once, credit its gold and diamonds, and spill its items, which fly out in random directions and land within a small radius around the chest as gear drops.
- **FR-021b**: Spilled items that land within the hero's pickup radius MUST then be pulled and picked up per FR-021; the others stay on the ground as normal gear drops.
- **FR-022**: The pickup radius MUST be the hero's existing "Pickup Radius" stat, so upgrades to that stat enlarge it. The base value stays 80 (clarified 2026-10-12, Q2 = A); it can be retuned after manual testing.
- **FR-023**: Loot outside the pickup radius MUST stay where it is until the hero comes within range (or until victory auto-collect).
- **FR-024**: A piece of loot being pulled MUST be granted exactly once when it reaches the hero, also if the run is paused or saved while it is moving. If the run ends by death or surrender while it is moving, it is not granted, like loot still on the ground (FR-009; clarified 2026-10-12).

**Locked stage guard (Story 4)**

- **FR-015**: The start-battle control MUST be disabled whenever the stage shown in the carousel is locked.
- **FR-016**: Starting a run MUST be impossible while a locked stage is shown, by any input.
- **FR-017**: A run started from the home screen MUST always use the stage currently shown in the carousel.

### Key Entities

- **Mid-run save**: the saved state of an interrupted run. Gains unopened chests on the ground (position) and the list of items collected so far this run.
- **Collected item (this run)**: an item picked up during the current run, from a gear drop or spilled from a chest. Already added to the player's inventory when collected; the list is for display.
- **Ground loot**: XP gems, gear drops and chests lying uncollected in the run.
- **Stage card**: a stage in the home carousel, either locked or unlocked; the shown card decides which stage a run starts on.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of unopened chests present at the last save are present after reload and resume.
- **SC-002**: In a won stage, 100% of gear and chest rewards left on the ground at victory appear in the player's inventory/currency and in the victory result; none is credited twice.
- **SC-003**: The pause screen, resume screen and run result screen list 100% of the items collected in the run (as of the last save, across reloads), and none from earlier runs.
- **SC-003a**: After victory, all ground loot reaches the hero and the result screen appears within 3 seconds of play time.
- **SC-006**: Reloading at any moment during a run never loses a granted reward from the run's record and never lets the same drop or chest be collected twice.
- **SC-007**: 100% of gear drops that enter the hero's pickup radius are collected, and 100% of chests that enter it are opened, without the hero touching them.
- **SC-004**: 0 runs can be started while a locked stage is shown; every run started from the home screen matches the shown stage.
- **SC-005**: Saves created before this feature resume without errors and without loss of any previously saved data.

## Out of Scope

- Bosses alive at reload are not restored (existing gap; a future feature).

## Assumptions

- Items collected during a run are already added to the player's inventory at pickup (current behavior); the new lists are display only and never grant anything a second time.
- Auto-collection on victory starts immediately and uses a magnetized pull to the hero like XP orbs; the 3-second cap on the result screen delay (raised from 2 s to leave time for chests to spill) is a default chosen for this spec.
- A chest's gold and diamonds are credited when it opens (as today); only its items spill out as pickups.
- An item spilled from a chest counts as "collected this run" when it is picked up, not when the chest opens.
- The pause and resume screens list items and level-up skills; gold and diamonds keep their existing display (the resume screen already shows run gold).
- Stage unlock rules themselves are unchanged; only the start guard is fixed.
- Surrendering from the resume screen (without resuming) keeps its current behavior: it shows no result screen. FR-014a applies wherever a result screen is shown (victory, defeat, surrender from the pause screen).
- In scope (clarified): the result screen's item list after a resume or reload (originally deferred issue 5) is fixed by the saved collected-items list.
- In scope (clarified): the result screen's gold and diamond totals cover the whole run, including amounts collected before a reload.
- The hero already has a "Pickup Radius" stat (shown in the stats panel and raised by the "wide magnet" passive) that gameplay does not use today; it becomes the radius for the pickup magnet. XP orbs keep their current always-on pull.
