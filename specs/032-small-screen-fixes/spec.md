# Feature Specification: Small screen fixes

**Feature Branch**: `032-small-screen-fixes`

**Created**: 2026-11-12

**Status**: Approved (2026-11-12)

**Input**: User description: "Small screen fixes (feature 032): the ten approved UI decisions of the Unity rewrite (docs/unity-rewrite/architecture.md section 6.4, work item S10) brought into the browser game, plus the Blacksmith page made usable on a phone. Client only, no server change. After the feature, record it in docs/unity-rewrite/inventory/12-changes-since-inventory.md."

## Context

The Unity rewrite plan fixed a list of small UI quirks recorded in the inventory (areas 06 in-run UI and 07 meta UI).
The user approved them for both versions so the two games behave the same. This feature applies them to the browser
game, together with a mobile layout bug the user reported on 2026-11-12. It is the first of eight alignment features
(032 to 039). One row of section 6.4 is kept as it is on purpose: the result screen has no button while results are
saving.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Use the Blacksmith on a phone (Priority: P1)

A player opens the Blacksmith tab on a phone held upright. Today the inventory area is a thin strip under or above a
tall anvil, so items can't be seen or tapped and the tab is unusable. After the fix the player can see their items at a
normal size, tap one to put it on the anvil, and reach the anvil's buttons, all without zooming.

**Why this priority**: it is the only item that blocks a whole part of the game (upgrading and enhancing gear) on the
platform the game is built for first.

**Independent Test**: open the Blacksmith tab at phone size (375 × 812 and 390 × 844 points, portrait) with at least 20
items, tap an item, upgrade it, switch to Enhance, enhance it.

**Acceptance Scenarios**:

1. **Given** a phone in portrait and 20 or more items, **When** the player opens the Blacksmith tab, **Then** the item
   tiles are shown at the same size as on the Character tab's inventory, at least two full rows are visible, and the
   rest can be reached by scrolling.
2. **Given** the Blacksmith tab on a phone, **When** the player taps an item, **Then** it is selected for the anvil and
   the anvil, with its action button, can be reached on the same screen (by scrolling if needed) without zooming.
3. **Given** the Blacksmith tab on a phone, **When** the player switches between Upgrade and Enhance, **Then** both
   modes are usable in the same way.
4. **Given** a desktop or tablet-wide window, **When** the player opens the Blacksmith tab, **Then** the layout is as
   usable as today (inventory and anvil side by side).

---

### User Story 2 - Run screens that behave clearly (Priority: P2)

During a run, the player sees the special skill's cooldown and the "Mega" flash when a skill reaches its maximum level,
and uses the pause menu and the Resume dialog.

**Why this priority**: these are things the player sees every run; each fix is small and visible.

**Independent Test**: play a run; use the special skill; reach a Mega through a skill chest; pause and press Restart and
Surrender; reload during a run and use the Resume dialog.

**Acceptance Scenarios**:

1. **Given** the special skill was just used, **When** its cooldown runs, **Then** the dark part of the cooldown circle
   starts at the top (12 o'clock) and shrinks clockwise back to the top as the cooldown ends.
2. **Given** a skill reaches its maximum level through a skill chest, **When** the chest screen closes, **Then** the
   Mega flash plays in full, in front of the game, after the chest screen is gone.
3. **Given** a skill reaches its maximum level through a normal level-up card, **When** the card is picked, **Then** the
   Mega flash plays as it does today.
4. **Given** the pause menu, **When** the player presses Restart, **Then** the button shows that it is working and
   further taps do nothing until the request finishes (success or error).
5. **Given** the Resume dialog, **When** the player presses any of its buttons, **Then** that button shows that it is
   working and none of the dialog's buttons can be pressed again until the request finishes.
6. **Given** the pause menu, **When** the player presses Surrender, **Then** a confirmation asks once ("Surrender this
   run?" or similar) with a confirm and a cancel choice; confirm ends the run, cancel returns to the pause menu with the
   run unchanged.

---

### User Story 3 - Lobby and Blacksmith details that are correct (Priority: P3)

The player browses stages, reads material tooltips, picks gear for slots and uses the anvils.

**Why this priority**: cosmetic and informational fixes; none blocks play.

**Independent Test**: browse the stage carousel and the jump bar; open a scroll's tooltip while a different stage is
shown; open the slot picker for an amulet and a ring; open a max-level item on the anvil; trigger a refused upgrade and
a "please wait" during a pending action.

**Acceptance Scenarios**:

1. **Given** the Blacksmith tab, **When** it is shown, **Then** exactly one gold and diamond bar is visible.
2. **Given** the stage carousel shows the frontier stage (the highest unlocked stage), **When** the jump bar is
   visible, **Then** its Frontier chip is shown as active; on any other stage it is shown as inactive.
3. **Given** the stage carousel shows stage A while stage B is the selected stage, **When** the player opens an upgrade
   scroll's tooltip, **Then** the rank odds and the stage named in the line are those of stage A (the shown stage).
4. **Given** amulets and rings with upgrade levels, **When** the player opens the slot picker, **Then** their rows show
   the same level glow as the same items on the inventory tiles and paper-doll slots.
5. **Given** an item at the maximum upgrade level (+15) on the upgrade anvil, **When** the anvil is shown, **Then** it
   reads "Max level" where it showed "Success: 0%", and no upgrade can be attempted.
6. **Given** an upgrade or enhancement is refused by the game or the server, or the player acts while an earlier
   action is still pending, **When** that happens, **Then** the matching notice text (the refusal or "please wait") is
   shown to the player on the Blacksmith tab, the same way notices are shown elsewhere in the lobby, and it goes away
   as notices do today.

### Edge Cases

- A phone in landscape, or a very short window: the Blacksmith tab stays usable (items and anvil reachable by
  scrolling), even if less comfortable than portrait.
- An empty inventory on the Blacksmith tab at phone size: the empty-inventory text is visible and the anvil shows its
  empty state; nothing overlaps.
- A Mega reached through a skill chest that holds several cards, or two Megas in one chest: each Mega flash still plays
  after the chest screen closes, one after another, none hidden.
- The run ends (death, victory, leaving) while the chest screen is open: a pending Mega flash is dropped, not shown in
  the lobby.
- Restart fails (network error): the busy state ends, the error shows as today, and Restart can be pressed again.
- The Surrender confirmation is open and the run ends some other way (for example the run is ended on another device):
  the confirmation closes with the pause menu.
- The frontier is stage 1 (a new player): the Frontier chip is active while stage 1 is shown.
- The shown stage is locked: the scroll tooltip shows the odds of the shown stage anyway (odds don't depend on unlock).
- An upgrade anvil for an item one step below max still shows the real success chance; only the max level reads "Max
  level".

## Requirements *(mandatory)*

### Functional Requirements

**Blacksmith on a phone (user report, 2026-11-12)**

- **FR-001**: On a phone-sized screen in portrait, the Blacksmith tab MUST show the inventory tiles at the same size
  as the Character tab's inventory, with at least two full rows visible, and MUST keep every item reachable by
  scrolling.
- **FR-002**: On a phone-sized screen, the player MUST be able to select any item by touch and reach the anvil and its
  action button without zooming, in both Upgrade and Enhance modes.
- **FR-003**: On wide screens (desktop, tablet in landscape), the Blacksmith tab MUST stay at least as usable as today.

**In-run screens (inventory 06)**

- **FR-004**: The special skill's cooldown circle MUST start at 12 o'clock and run clockwise (06 #6).
- **FR-005**: A Mega flash for a skill reached through a skill chest MUST play after the chest screen closes, fully
  visible; Megas reached through level-up cards keep today's behaviour (06 #7).
- **FR-006**: Restart in the pause menu MUST show a busy state while its request runs and MUST ignore further taps until
  it finishes (06 #16).
- **FR-007**: Every button of the Resume dialog MUST show a busy state while its request runs, and no button of the
  dialog may start a second request until it finishes (07 #19).
- **FR-008**: Surrender in the pause menu MUST ask for confirmation once before ending the run (06 #16). What Surrender
  reports to the server is unchanged here (that is feature 033).

**Lobby and Blacksmith (inventory 07)**

- **FR-009**: The Blacksmith tab MUST show one currency bar (07 #6). The Shop's own currency display is out of scope.
- **FR-010**: The jump bar's Frontier chip MUST be shown as active when the stage carousel shows the frontier stage
  (07 #16).
- **FR-011**: An upgrade scroll's tooltip MUST give the rank odds of the stage shown in the stage carousel, not the
  selected stage (07 #17).
- **FR-012**: The slot picker MUST show the level glow on amulet and ring rows exactly as the inventory and paper-doll
  tiles do (07 #10).
- **FR-013**: The upgrade anvil MUST read "Max level" instead of a success chance for an item at the maximum level
  (07 #13).
- **FR-014**: The upgrade and enhancement notices (refusals and "please wait") MUST be shown to the player (07 #8).

**Records**

- **FR-015**: The feature MUST add an entry to `docs/unity-rewrite/inventory/12-changes-since-inventory.md` (created if
  missing) listing each change and the inventory area and oddity number it affects, so the Unity parity checks don't
  report these as differences.
- **FR-016**: Nothing else on these screens may change: texts, layouts on wide screens, sounds and timings stay as they
  are, apart from the items above.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On a 375 × 812 and a 390 × 844 portrait phone screen, a player can select an item and complete one
  upgrade and one enhancement on the Blacksmith tab without zooming, on the first try.
- **SC-002**: On those screens at least two full rows of inventory tiles are visible at once on the Blacksmith tab, at
  the same tile size as the Character tab.
- **SC-003**: In a run where a Mega is reached through a skill chest, the Mega flash is fully visible for its whole
  length.
- **SC-004**: Tapping Restart or a Resume dialog button five times quickly sends exactly one request.
- **SC-005**: A Surrender from the pause menu always takes two deliberate taps (Surrender, then confirm).
- **SC-006**: All ten listed oddities (06 #6, #7, #16; 07 #6, #8, #10, #13, #16, #17, #19) are recorded as changed
  in the changes file.

## Assumptions

- "Phone-sized" means a portrait viewport up to the current single-column breakpoint (54rem wide); the reference
  devices are 375 × 812 and 390 × 844 points (iPhone size).
- The fix for the Blacksmith layout may let the whole tab scroll, or give the inventory a fixed share of the height;
  the plan chooses, as long as FR-001 and FR-002 hold.
- The Surrender confirmation reuses the game's existing confirmation dialog style; its wording is chosen in the plan.
- The busy state is the game's existing button busy look (disabled and a working indicator), as on other buttons.
- "The shown stage" is the stage currently in the Home tab's stage carousel, which can differ from the selected one.
- The Mega flash keeps its current look and length; only when it plays changes.
- No server change and no change to saved data.
- Data may be wiped (sole player), but nothing in this feature touches saved data.
