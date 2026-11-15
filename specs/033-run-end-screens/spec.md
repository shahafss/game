# Feature Specification: Run end and run screens

**Feature Branch**: `033-run-end-screens`

**Created**: 2026-11-14

**Status**: Approved (2026-11-14), revised 2026-11-15 (surrender = death)

**Input** (original; its surrender and "no server change" parts are superseded by the 2026-11-15 revision): User description: "Feature 033 'Run end and run screens'. Align the browser game with Unity rewrite decisions #4, #5 and #14 (docs/unity-rewrite/inventory/00-index.md 'Decide before the rewrite'; docs/unity-rewrite/architecture.md §6.4, §4.6 input, §4.7 run screens). (1) Decision #4: both Surrender buttons report `surrender` to the server, so a pause-menu Surrender no longer counts as a death and never updates the best time. (2) Decision #5: the result screen's badge and title come from the server's outcome, so a run the server turned into a death no longer shows 'Victory'; while the result is saving the badge is neutral. (3) Decision #14: the joystick works only during an unpaused run; keyboard and joystick input combine; run screens close whenever the run ends for any reason. Each change gets an entry in docs/unity-rewrite/inventory/12-changes-since-inventory.md. No server change."

## Context

The Unity rewrite plan decided how a run ends and how the run screens behave (inventory decisions #4, #5 and #14), and
the user asked for the browser game to behave the same, so the two versions match when they are compared. This is the
second of eight alignment features (032 to 039). Feature 032 gave the pause menu's Surrender a confirmation question
("Surrender this run?") and deliberately left what it reports to the server unchanged; this feature changes that.

Today, from the player's side:

- **Two Surrender buttons, two meanings.** Surrender in the pause menu is recorded as a death: it can raise the best
  time. Surrender in the Resume dialog (shown after a reload) is recorded as a surrender: it never does (inventory
  01 O1, 09 #4).
- **A "Victory" the server did not accept.** When the server refuses a victory (for example the stage clock had not run
  out, or not all three bosses were killed), it records the run as a death, but the result screen still says
  "★ VICTORY! — Stage Cleared", with only the small line "This run couldn't be fully verified." (06 #1).
- **A joystick in the lobby.** Touches in the lobby that don't start on a button drive an invisible joystick (06 #3).
- **Keyboard beats joystick.** A held key replaces the joystick's direction on its axis instead of adding to it, and
  with Left and Right both held, Right wins (06 #4).
- **Run screens that outlive their run.** When a run is torn down without the normal end (Restart that ends the old run
  but cannot start a new one, a run ended on another device, an account switch), the pause menu or the level-up screen
  can stay on top of the lobby (06 #2).

**Revised 2026-11-15 (user): a surrender counts exactly like a death.** Both buttons already send the same end request
to the server. From now on the server treats a surrender the same way as a death: the run keeps the items and gold
picked up, earns the hero XP of the time survived, records the best time, and leaves the same kind of entry in the
account's history. Only a victory unlocks a stage. The one difference left is the label: the result screen says
"🏳 SURRENDERED" instead of "☠ RUN ENDED".

## Clarifications

### Session 2026-11-15

- Q: How should a surrender differ from a death? → A: not at all (user): the same rewards, the best time is updated, the
  items picked up are kept, the same end request and the same history entry. Only the result screen's badge differs.

### Session 2026-11-14

- Q: What should the result screen's badge and title say for a surrender? → A: a white-flag badge "🏳 SURRENDERED"
  with the title "Battle Report" (victory and death keep today's texts).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Surrender means the same everywhere (Priority: P1)

A player gives up a run, either from the pause menu or from the Resume dialog after a reload. Both are a surrender: the
run's items, gold and XP are kept and the best time is updated, exactly as for a death; only the result says it was a
surrender.

**Why this priority**: today the two buttons are recorded differently (one as a death, one as a surrender with fewer
rewards), so the same choice gives different results depending on where the player pressed it.

**Independent Test**: start a run, play past the account's best time, pause, Surrender, confirm; check the result screen
and the best time. Repeat through a reload and the Resume dialog's Surrender.

**Acceptance Scenarios**:

1. **Given** a run in progress, **When** the player pauses, presses Surrender and confirms, **Then** the run is
   recorded as a surrender, and the result screen shows it as a surrender (see FR-004).
2. **Given** a run that has lasted longer than the account's best time, **When** the player surrenders it (either
   button), **Then** the best time rises to the run's time, as it would for a death.
3. **Given** a surrendered run (either button), **When** its result is saved, **Then** the loot claimed during the run,
   the kill gold and the hero XP for the time survived are kept, exactly as a death would keep them.
4. **Given** a reload during a run, **When** the player presses the Resume dialog's Surrender, **Then** it behaves as it
   does today (recorded as a surrender, back to the lobby).
5. **Given** the pause menu's "Surrender this run?" question, **When** the player cancels, **Then** nothing is reported
   and the pause menu is back, as in 032.

---

### User Story 2 - The result screen tells the truth (Priority: P1)

At the end of a run the result screen's badge and title show what the server recorded, not what the game on the device
believed.

**Why this priority**: a "Victory" for a run that did not unlock the next stage is misleading, and it is a visible
difference from the Unity game.

**Independent Test**: end runs as a real victory, a death, a pause-menu surrender, and a victory the server refuses
(produced in a test by rewriting the end response); check the badge and title of each, both while saving and after.

**Acceptance Scenarios**:

1. **Given** a run ends, **When** the result screen appears and the server has not answered yet, **Then** the badge is a
   neutral "Saving" badge (neither victory nor defeat) together with today's "Saving your results…" line.
2. **Given** the server records a victory, **When** the result is shown, **Then** the badge reads "★ VICTORY!" and the
   title "Stage Cleared", as today.
3. **Given** the server records a death, **When** the result is shown, **Then** the badge reads "☠ RUN ENDED" and the
   title "Battle Report", as today.
4. **Given** the game on the device believed it won but the server records a death, **When** the result is shown,
   **Then** the badge and title are those of a death, and the "This run couldn't be fully verified." line is shown as
   today.
5. **Given** the server records a surrender, **When** the result is shown, **Then** the badge and title are those of a
   surrender (FR-004).
6. **Given** the result can't be saved in time (today's "results deferred" path), **When** the game returns to the
   lobby, **Then** nothing about it changes.

---

### User Story 3 - Controls and run screens belong to the run (Priority: P2)

The joystick only exists while the player is actually playing; keys and joystick work together; and whenever a run
ends, every screen that belonged to it closes.

**Why this priority**: these are rare or invisible today (no harm in the lobby, few players mix keyboard and touch, the
stuck screens need a failure), but the Unity game is built this way and parity checks compare them.

**Independent Test**: touch and drag in the lobby; play with keys and the joystick together; force a Restart that cannot
start a new run, and a run ended on another device, while the pause menu or a level-up offer is open.

**Acceptance Scenarios**:

1. **Given** the lobby (any tab), **When** the player touches and drags anywhere, **Then** no joystick appears and no
   movement input is produced.
2. **Given** a run that is paused (pause menu, level-up offer, skill chest, connection lost), **When** the player
   touches the screen outside the screen's buttons, **Then** no joystick appears and the hero does not move when the
   run continues unless a key or a new touch is held then.
3. **Given** a run in progress, **When** the player holds the joystick to the up-right and presses Left, **Then** the
   hero moves in the direction of the two inputs added together, never faster than full speed.
4. **Given** a run in progress, **When** the player holds Left and Right together, **Then** the two cancel and the hero
   does not move sideways (today Right wins).
5. **Given** a run with the pause menu open (with or without the Surrender question), **When** the run ends without the
   player's choice (Restart ends the old run but can't start a new one; the run was ended on another device; the player
   switches account), **Then** the pause menu closes and the player is in the lobby, with the notice the game already
   shows for that case.
6. **Given** a level-up offer or a skill chest is open, **When** the run ends for any reason, **Then** that screen
   closes.
7. **Given** the "connection lost" screen is shown during a run, **When** the run ends for any reason, **Then** that
   screen closes too.

### Edge Cases

- The pause-menu Surrender is confirmed while the connection is down: the run ends as today (saving, then the deferred
  path if the server can't be reached in time); when the report is finally sent later, it says surrender.
- A pause-menu Surrender after a run that had a death or victory report pending is not possible: the pause menu only
  exists while the run is live.
- A surrender at 0 seconds with no gold: the server treats it like a death at 0 seconds (no history entry, as for such a
  death). The player sees the normal result screen.
- The result screen was showing the neutral "Saving" badge when the server answers: the badge changes in place to the
  server's outcome; the screen does not close and reopen.
- A repeated end report (the first answer was lost and the report is sent again) returns the stored result: the screen
  shows the outcome stored on the server.
- A victory refused by the server after the victory celebration (chests opening, loot pulled in) played on the device:
  the celebration is not changed; only the result screen shows a death.
- A finger already on the joystick when the run pauses: the joystick resets as today; a new touch while paused does
  not start one.
- A key held through a pause: on resume the key counts again only as long as it is held, as today.
- Joystick pushed half-way plus a key: the sum can be faster than the half push but never faster than full speed.
- The run ends while the Surrender question is open (the run was ended elsewhere): the question closes with the pause
  menu; nothing is reported for it.

## Requirements *(mandatory)*

### Functional Requirements

**Surrender (decision #4)**

- **FR-001**: The pause menu's Surrender, once confirmed, MUST report the run's end to the server as a surrender, the
  same outcome the Resume dialog's Surrender reports (inventory 01 O1, 09 #4).
- **FR-002**: The server MUST treat a surrender exactly like a death with the same time, kills and gold: the items
  claimed during the run are kept, the kill gold and the hero XP for the time survived are granted, the best time is
  updated, and the account's history gets the same entry a death gets (so a surrender counts as progress whenever a
  death would). Neither unlocks a stage. The server still stores and returns the outcome `surrender`, so the result
  screen can label it (FR-004). Both buttons keep using the one existing end request.
- **FR-003**: The pause-menu Surrender's player flow stays as 032 left it (question, confirm, result screen with no
  death animation); only the outcome changes. The Resume dialog's Surrender is unchanged.

**Result screen (decision #5)**

- **FR-004**: The result screen's badge and title MUST come from the outcome the server returns, one per outcome:
  - victory: "★ VICTORY!" and "Stage Cleared" (as today);
  - death: "☠ RUN ENDED" and "Battle Report" (as today);
  - surrender: a white-flag badge "🏳 SURRENDERED" and the title "Battle Report" (new).
- **FR-005**: Until the server answers, the result screen MUST show a neutral "Saving" badge that is neither victory nor
  defeat, with today's "Saving your results…" line (architecture §6.4). When the answer arrives, the screen MUST switch
  in place to the outcome's badge and title.
- **FR-006**: The rest of the result screen (time survived as the server accepted it, kills counted by the game, XP,
  level up, loot, the "couldn't be fully verified" line, newly unlocked stages, Continue) MUST stay as it is. The death
  animation delay before the screen appears stays tied to how the run ended on the device (a death waits for the fall;
  a victory or surrender doesn't).

**Controls (decision #14)**

- **FR-007**: The joystick MUST respond only while a run is in progress and not paused. Touches in the lobby, on the
  result screen, or while the run is paused for any reason MUST NOT show the joystick or produce movement (06 #3).
- **FR-008**: Keyboard and joystick movement MUST be added together and limited to full speed (length 1). Keys give a
  full step in their direction; opposite keys held together cancel; a partly pushed joystick still gives a slower hero,
  as today (06 #4).

**Run screens (decision #14)**

- **FR-009**: Whenever a run ends, for any reason (death, victory, surrender, Restart that ends the old run but can't
  start a new one, ended on another device, account switch, session ended), every screen that belongs to the run MUST
  close: the pause menu (with its Surrender question), the level-up offer, the skill chest screen and the "connection
  lost" screen (06 #2). The result screen is not a run screen: it opens at the end as today.
- **FR-010**: Closing those screens MUST NOT hide the explanation the game already gives for the end: the lobby notices
  for a failed restart and for a run ended elsewhere stay as they are.

**Records**

- **FR-011**: The feature MUST add an entry for 033 to `docs/unity-rewrite/inventory/12-changes-since-inventory.md`
  listing each change with the inventory area and oddity it affects (01 O1, 06 #1–#4, 09 #4, and the server's
  surrender rule), and whether the rules pack changed. The Unity decision record for #4 (`00-index.md` decision 4 and
  `architecture.md`'s decision table and server-work note) is updated to say a surrender counts like a death. The 032 entry's line "The outcome is unchanged until feature 033" is then outdated and is updated to
  point to the 033 entry.
- **FR-012**: Nothing else changes: no server change other than FR-002, no change to the saved run data's shape, no change to texts,
  timings or layouts other than those listed above.

### Key Entities

- **Run outcome**: how a run ended as the server recorded it: victory, death or surrender. It decides the result
  screen's badge and title. On the server, death and surrender are handled the same; only a victory unlocks stages.
- **Run screens**: the screens that exist only inside a run: pause menu (with the Surrender question), level-up offer,
  skill chest screen, "connection lost" screen.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In 100% of runs ended through either Surrender button, the server records the outcome "surrender", and the
  account's best time, gold, XP, items and history change exactly as for a death with the same time, kills and gold.
- **SC-002**: In 100% of runs whose victory the server refuses, the result screen shows the death badge and title,
  never "Victory" or "Stage Cleared".
- **SC-003**: Before the server answers, the result screen never shows a victory or defeat badge.
- **SC-004**: In the lobby, touches and drags produce zero joystick appearances and zero movement inputs.
- **SC-005**: With a key and the joystick held together, the hero moves in the direction of their sum, at no more than
  full speed; with opposite keys held, it doesn't move on that axis.
- **SC-006**: In each of the four forced end paths (failed restart, ended elsewhere, account switch, session ended), no
  run screen remains visible once the player is in the lobby.
- **SC-007**: The changes file has a 033 entry covering 01 O1, 06 #1, #2, #3, #4, 08 (the server's surrender rule) and
  09 #4.

## Assumptions

- The server already returns the run's outcome with the result, and both buttons already use the one end request. The
  only server work is FR-002 (today a surrender skips the best time and writes a different history entry). Items
  claimed during a run are already kept on any end.
- A refused victory can't be produced with a dev run: dev runs skip the server's end caps. Tests produce it by
  rewriting the end response's outcome (plan research R6).
- The neutral "Saving" badge reuses the result screen's badge look in a neutral colour; its exact styling is a plan
  decision.
- "Session ended" (the server ended the session during a run) counts as a run end for FR-009 when the game leaves the
  run; while the game only pauses the run for it, the pause stays as today.
- The joystick's look and its size, travel and dead zone stay as they are; only when it can be used changes.
- The player is the only player; saved local data may be wiped if a test needs it. No saved data changes shape.
- The Unity architecture (§4.6, §4.7, §6.4) is the reference for the exact behaviour; where it says more than the
  inventory decision (neutral Saving badge, input summed and clamped, the list of run screens), this spec follows it.
