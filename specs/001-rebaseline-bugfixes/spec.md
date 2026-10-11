# Feature Specification: Re-baseline and Bug-Fix Pass

**Feature Branch**: `001-rebaseline-bugfixes`

**Created**: 2026-10-10

**Status**: Approved (amended 2026-10-11: FR-020; FR-020 window shortened to 2 s on 2026-10-11)

**Input**: User description: "Re-baseline and bug-fix pass for Gem Survivor after a 5-month pause, so the project is green and its known gameplay bugs are fixed before new features. Scope: (1) quality gate green; (2) end-to-end happy path able to pass, with observable heartbeat saves and a dev/test-only real level-up trigger; (3) restart keeps the equipped weapon; (4) special-skill cooldown enforced by the game, frozen while paused, mirrored by the HUD; (5) debug-only UI hidden from players; (6) rebalance in-run skill card values. Out of scope: boss/chest resume, removing Phaser→composable imports, Shop, M15 hero leveling, cloud sync, mobile packaging, git housekeeping."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Trustworthy quality gate (Priority: P1)

As the developer returning to the project, I can run the project's checks (lint, type-check and build, unit tests, end-to-end happy path) and have them all pass, so that any future failure means I broke something rather than that the suite was already red.

**Why this priority**: Every later feature depends on a green baseline. Today lint fails and the end-to-end happy path cannot pass by design, so the safety net is not trustworthy.

**Independent Test**: Run the full verification command and the end-to-end suite on a clean checkout; all pass with no edits to unrelated code.

**Acceptance Scenarios**:

1. **Given** a clean checkout, **When** the developer runs lint, build and unit tests, **Then** all three finish with zero errors.
2. **Given** a running development build, **When** the end-to-end happy path runs (boot → start run → kill → level-up → save → reload → resume), **Then** every step passes without fixed time waits.
3. **Given** a run in progress, **When** the game saves its mid-run snapshot, **Then** an automated test can observe that the save happened and inspect its contents.
4. **Given** a development or test build, **When** a test requests a level-up, **Then** the game raises its own level-up offer, the player's pick is applied, and the picked skill appears in the next saved snapshot.
5. **Given** a production build, **When** anything requests the test-only level-up, **Then** nothing happens and the trigger is not reachable.

---

### User Story 2 - Restart keeps my weapon (Priority: P1)

As a player who pauses a run and chooses Restart, I start the new attempt with the same weapon I had equipped, not with bare fists.

**Why this priority**: It silently ruins the run and makes the Restart button feel broken.

**Independent Test**: Equip a bow, start a run, pause, restart, and confirm the hero still fires arrows.

**Acceptance Scenarios**:

1. **Given** a hero with a weapon equipped and a run in progress, **When** the player pauses and chooses Restart, **Then** the new run uses the same weapon type and attack behaviour as before.
2. **Given** a hero with no weapon equipped, **When** the player restarts, **Then** the new run uses the bare-fist attack, as a fresh run would.
3. **Given** a resumed run (continued after a reload), **When** the player restarts it, **Then** the new run uses the weapon that the resumed run was using.

---

### User Story 3 - Special skill cooldown is fair and accurate (Priority: P2)

As a player, my hero's special skill can only be used once per cooldown, the cooldown stops while the game is paused or a level-up choice is on screen, and the skill button shows exactly how much cooldown is left.

**Why this priority**: The cooldown can currently be bypassed by anything that sends the command, and it keeps running during pauses, so it is both exploitable and misleading.

**Independent Test**: Use the skill, pause for longer than the cooldown, resume, and confirm the button still shows the remaining time and the skill cannot fire until it elapses in play time.

**Acceptance Scenarios**:

1. **Given** the special skill was just used, **When** another use is requested before the cooldown ends, **Then** the skill does not fire.
2. **Given** the skill is cooling down, **When** the game is paused or a level-up offer is open for any length of time, **Then** the remaining cooldown does not decrease until play resumes.
3. **Given** the skill is cooling down, **When** the player looks at the skill button, **Then** it shows the remaining fraction reported by the game, and becomes ready at the same moment the game allows the next use.
4. **Given** a new or restarted run, **When** it starts, **Then** the special skill is ready immediately.
5. **Given** the Mage opens Void Blink targeting, **When** targeting is open, **Then** the button shows the full cooldown (not ready) and the countdown starts only when the blink fires.
6. **Given** the Mage opens Void Blink targeting, **When** the player does not pick a destination within 2 seconds of play, **Then** the Mage blinks automatically to a random spot inside the visible view at least 200 px away from where they stand, the blast lands there, and the cooldown starts.
7. **Given** Void Blink targeting is open, **When** the player looks at the hero, **Then** the aura ring around the hero shrinks as the 2-second targeting window runs out.

---

### User Story 4 - Players never see developer tools (Priority: P2)

As a player of a released build, I never see buttons that grant free items, diamonds or gold, or developer stat panels.

**Why this priority**: These controls break the economy and look unfinished, but they only matter once the game is shipped.

**Independent Test**: Build for production and confirm the Blacksmith has no grant buttons and the in-run HUD has no developer stats panel; in a development build both are still available.

**Acceptance Scenarios**:

1. **Given** a production build, **When** the player opens the Blacksmith, **Then** no grant-item, grant-diamonds or grant-gold controls are present.
2. **Given** a production build, **When** the player is in a run, **Then** no developer stats panel or toggle is present.
3. **Given** a development build, **When** the developer opens those screens, **Then** the developer controls are present and work as before.

---

### User Story 5 - Level-up choices feel balanced (Priority: P3)

As a player picking skill cards during a run, each stat card gives a meaningful but proportionate boost, so no single pick trivialises the run.

**Why this priority**: Gameplay quality matters, but it does not block development and can be tuned again later.

**Independent Test**: Inspect the stat-card values and their descriptions, and play a run picking the same card three times; the hero is noticeably stronger but not invulnerable or one-shotting every enemy.

**Acceptance Scenarios**:

1. **Given** any stat-boost card, **When** it is picked up to its maximum level, **Then** the total bonus equals the FR-016 table value for that card.
2. **Given** any stat-boost card, **When** its text is shown on the level-up screen, **Then** the numbers in the description match the bonus actually applied.

---

### Edge Cases

- Restart requested while a level-up offer is open: not reachable, because the pause menu cannot open while an offer is on screen (the game is already paused for the choice). No behaviour is required.
- Restart when the saved loadout differs from the run's weapon (for example, a resumed run whose weapon came from the save): the weapon the run is currently using is the reference, not the lobby loadout.
- Special skill requested during the Mage's targeting mode, or while the hero is dead or the run has ended: no second activation, no cooldown change.
- Saved run resumed after a reload: the special skill starts ready (cooldown is not persisted).
- Game paused (pause menu or level-up offer) while Void Blink targeting is open: the 2-second targeting window freezes and continues when play resumes.
- Hero near the edge of the world, or a view too small to fit a spot 200 px away: the automatic blink still lands at a random spot inside the visible view and the world bounds, even if it is closer than 200 px.
- HUD elements (top bar, skill and pause buttons) are not excluded: the automatic blink may land under them.
- Test-only level-up requested while an offer is already open, while paused, or before a run starts: ignored without errors.
- Rebalanced cards in an existing saved mid-run snapshot: resuming applies the new values for the picked cards, and the save still loads.

## Requirements *(mandatory)*

### Functional Requirements

**Quality gate**

- **FR-001**: The lint check MUST pass with zero errors on a clean checkout.
- **FR-002**: The type-check and production build MUST pass with zero errors.
- **FR-003**: The full unit-test suite MUST pass, and existing tests MUST NOT be removed, skipped or weakened to achieve this.
- **FR-004**: The end-to-end happy path MUST be able to pass end to end, and every wait in it MUST be on an observable game signal or element, not a fixed delay.

**Observable saves and test hooks**

- **FR-005**: Each time the game writes the mid-run snapshot, it MUST also announce that a save happened, including the snapshot that was saved, through the existing UI↔game event channel.
- **FR-006**: In development and automated-test builds, the game MUST offer a way to grant the hero enough experience to trigger a level-up through the game's normal level-up flow (offer raised by the game, pick applied by the game).
- **FR-007**: The test-only level-up trigger MUST NOT be reachable in production builds.
- **FR-008**: End-to-end test helpers MUST use skill card identifiers that exist in the current skill catalog.

**Restart**

- **FR-009**: Restarting a run MUST start the new run with the same weapon the previous run was using, including runs that were resumed from a save.

**Special skill cooldown**

- **FR-010**: The game MUST reject a special-skill activation while the skill is on cooldown, regardless of where the request comes from.
- **FR-011**: The special-skill cooldown MUST advance only during active play; it MUST NOT advance while the game is paused, a level-up offer is open, or the run has ended. For the Mage's Void Blink, the cooldown is consumed when targeting opens, held at full while targeting is open, and starts counting down when the blink fires.
- **FR-012**: The game MUST report the special skill's cooldown state (ready, or remaining fraction) to the HUD, and the HUD MUST display that state rather than keeping its own timer.
- **FR-013**: Every new, restarted or resumed run MUST begin with the special skill ready.
- **FR-019**: In development and automated-test builds, the game MUST offer a way for automated tests to request the current special-skill cooldown state at any time, including while paused. It MUST NOT be reachable in production builds.
- **FR-020**: Void Blink targeting MUST last at most 2 seconds of play time (real time while the game runs; frozen while it is paused). If the player has not picked a destination by then, the Mage MUST blink to a random spot inside the visible view, at least 200 px from the hero's position (or, when no such spot can be found inside the view and world bounds, any random spot inside them, even if it is closer than 200 px), and the blast and cooldown proceed exactly as for a chosen destination. While targeting is open, the aura ring around the hero MUST shrink steadily over the whole window, from full size to 25% of its size at the moment of the automatic blink.

**Developer-only UI**

- **FR-014**: The Blacksmith's grant-item, grant-diamonds and grant-gold controls MUST appear only in development builds.
- **FR-015**: The in-run developer stats panel and its toggle MUST appear only in development builds.

**Skill card balance**

- **FR-016**: Stat-boost cards MUST use these values (base stats: ATK 10, max HP 100, defense 0, move speed 220, attack speed 1.0, crit chance 5%, crit damage 1.5×). The rule behind them: about 20–30% of the base stat per pick and at most +100% of the base stat at maximum level, with crit chance as a stated exception because its 5% base is too small to scale from.

| Card | Max level | Per pick | Total at max level |
| --- | --- | --- | --- |
| Sharper Strikes | 3 | +3 ATK | +9 ATK |
| Swift Feet | 3 | +45 move speed | +135 move speed |
| Iron Skin | 3 | +25 max HP, +2 defense | +75 max HP, +6 defense |
| Rapid Fire | 1 | ×1.25 attack speed | ×1.25 attack speed |
| Critical Eye | 3 | +5 percentage points crit chance | +15 points (exception) |
| Deadly Strikes | 3 | +0.4× crit damage | +1.2× crit damage |
| Prismatic Surge | 1 | +5 ATK, +50 max HP | +5 ATK, +50 max HP |

- **FR-017**: Each card's displayed description MUST state the per-pick and cumulative bonus that is actually applied.
- **FR-018**: Resuming a saved run that includes previously picked cards MUST still load, and MUST apply the current (rebalanced) card values.

### Key Entities

- **Mid-run snapshot**: the saved state of a run in progress (wave, hero HP/XP/level, picked skills, enemies, loot, weapon). Its shape does not change in this feature; only its save becomes observable.
- **Special-skill cooldown state**: per run, whether the skill is ready or the remaining fraction of its cooldown. Owned by the game, displayed by the HUD, not persisted.
- **Stat-boost skill card**: an in-run upgrade with a per-pick bonus, a maximum level, and per-level descriptions.
- **Equipped weapon of a run**: the weapon type and attack parameters a run was started (or resumed) with; carried into a restart.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On a clean checkout, 100% of the verification checks (lint, build, unit tests) pass, and the end-to-end suite passes 3 runs out of 3.
- **SC-002**: The end-to-end happy path completes in under 60 seconds and contains zero fixed time waits for game logic.
- **SC-003**: In 10 out of 10 restarts with each weapon type equipped, the restarted run uses that weapon.
- **SC-004**: Repeated special-skill requests during cooldown produce 0 extra activations, and after a pause of any length the remaining cooldown is unchanged (within one frame).
- **SC-005**: A production build exposes 0 developer grant controls, 0 developer stat panels, 0 test-only level-up triggers, and 0 test-only cooldown hooks.
- **SC-006**: Every stat-boost card applies exactly the FR-016 table values, and 100% of card descriptions match the applied values.
- **SC-007**: Void Blink targeting never stays open longer than 2 seconds of play time (within one frame), and every automatic blink lands at least 200 px from the hero whenever the visible view allows it.

## Clarifications

### Session 2026-10-10

- Q: When should the Mage's Void Blink cooldown run? → A: Hold, then count. The cooldown is consumed when targeting opens and stays full until the blink fires, then counts down; the HUD and the game always agree (FR-011, acceptance scenario US3-5).
- Q: How is FR-011 (freeze while paused) verified? → A: Automated, through a dev/test-only hook that reports the current cooldown state on request (FR-019), so an end-to-end test can compare the state before and after a pause.
- Q: What balance target should stat-boost cards follow (FR-016)? → A: Moderate — each pick adds about 20–30% of the base stat, and a full stack adds at most +100%. Crit chance is an exception (+5 points per pick) because its 5% base is too small to scale from. Exact values are fixed in the FR-016 table.

### Session 2026-10-11

- Q: (From the user's manual testing) Void Blink targeting can stay open forever, so the player can keep the world in slow motion and reposition freely. What should happen? → A: Targeting gets a time limit; if no destination is picked in time, the Mage blinks automatically to a random spot in the visible view that is not too close to the hero (FR-020, US3-6, US3-7).
- Q: How long is the targeting window? → A: 2 seconds (first set to 3 seconds; shortened to 2 seconds after the user's manual testing on 2026-10-11, because the user found 3 seconds too long).
- Q: Real time or slowed game time? → A: Real time while the game runs; it freezes while the game is paused.
- Q: Minimum distance of the random spot? → A: At least 200 px, always inside the visible view.
- Q: Should the player see the time left? → A: Yes, the aura ring around the Mage shrinks as time runs out.
- Q: Should the landing spot avoid screen areas covered by the HUD? → A: No, the whole visible view is fine.
- Q: When no spot 200 px away can be found (hero at the world edge, tiny window), where should the Mage land? → A: At a random spot inside the view and world bounds, ignoring the 200 px rule.
- Q: How should the ring shrink? → A: Steadily over the full targeting window (2 seconds), from full size to 25% at the moment of the automatic blink (no pause in the shrink).

## Assumptions

- "Development builds" and "automated-test builds" are the existing dev server and test modes; "production" is the normal production build.
- The special-skill cooldown stays 5 seconds for all three heroes; only where it is enforced changes.
- The cooldown is not saved in mid-run snapshots; a resumed run starts with the skill ready.
- Weapon-skill cards (Twin Fang, Arcane Orb, Shuriken) are not rebalanced in this feature; only stat-boost cards are.
- The mid-run snapshot format is unchanged, so existing saves remain compatible without a migration.
- Installing the end-to-end test runner binary locally is an environment step, not part of this feature.
