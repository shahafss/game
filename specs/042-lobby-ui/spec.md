# Feature Specification: Lobby UI

**Feature Branch**: `042-lobby-ui`

**Created**: 2026-12-03

**Status**: Approved (2026-12-03), including the proposed defaults and the Normal-win clarification

**Input**: User description: "Feature 042 — Lobby UI. Five lobby UI changes (healing pickups are NOT part of this feature, they are feature 043): 1. Hard mode stays locked and cannot be chosen for a stage until the player has won that stage on normal mode. 2. Stage selection redesign: the lobby shows only the currently selected stage instead of the stage carousel. Tapping that stage opens a modal with a swipe-only stage carousel (no bullets, no arrow buttons), a big Select button under it, and an X close button instead of a Cancel button. 3. Hero selection cards: vertical (portrait-shaped) cards instead of horizontal ones, with the hero image much bigger, about 10 times its current size. 4. Rename the HOME tab to BATTLE and reorder the bottom tabs: BLACKSMITH | CHARACTER | BATTLE | SKILLS | SHOP. 5. Header gold and diamond counts: icon images instead of the "G" and "D" letters, and no pill around them."

## Context

Today, from the player's side:

- The lobby (the HOME tab) shows a hero carousel and, under it, a stage carousel of all 50 stages. The stage carousel
  has a row of block chips (Frontier, 1–10, 11–20, …), left/right arrow buttons (mouse only), a row of dots, and the
  stage cards themselves. Swiping to a stage selects it as soon as the swipe settles. Each stage card has a Normal and
  a Hard button.
- Hard can be chosen on any unlocked stage, even one the player has never won.
- The hero cards are wide and short: a 4.5 rem strip with the hero picture on top, then name, level, XP bar and the
  hero's special skill.
- The bottom tabs read Home | Character | Shop | Blacksmith | Skills.
- The header shows gold and diamonds as two pills, each with a letter ("G", "D") and the count.

Healing pickups were split off into feature 043 and are not part of this feature.

## Clarifications

### Session 2026-12-03

- Q: What counts as winning a stage on Normal (for the Hard lock)? → A: Completing the stage in a Normal run: the
  final boss at 15:00 is killed and "Victory! Stage Cleared" shows. A Hard victory does not count.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Hard mode opens only after a normal win (Priority: P1)

A player looks at a stage they have not yet won. The Hard button is shown locked and cannot be chosen; it tells them
to win the stage on Normal first. Once they win that stage, Hard becomes available for it.

**Why this priority**: It is the only change that affects progression and fairness; the rest is presentation.

**Independent Test**: With a fresh account, check stage 1 shows Hard locked; win stage 1 on Normal; check Hard is now
choosable on stage 1 and still locked on stage 2.

**Acceptance Scenarios**:

1. **Given** a stage the player has not won, **When** they look at its difficulty choice, **Then** Hard shows a lock
   and the hint "Win on Normal first", and tapping it changes nothing.
2. **Given** a stage the player has won, **When** they tap Hard, **Then** Hard is selected and the next run on that
   stage starts on Hard.
3. **Given** Hard is selected and the player selects a stage they have not won, **When** the selection is done,
   **Then** the difficulty switches to Normal and the lobby shows Normal.
4. **Given** a player who somehow asks the server to start a Hard run on a stage they have not won, **When** the
   request arrives, **Then** the server refuses it and no run starts.

---

### User Story 2 - Pick a stage in a stage picker (Priority: P1)

The lobby shows only the selected stage, as one card. Tapping it opens a stage picker over the lobby: the player
swipes through the stages, taps a big Select button under the carousel to make the stage in view the selected one, and
the picker closes. An X button in the corner closes the picker without changing anything.

**Why this priority**: It is the largest visible change and frees most of the lobby's room for the bigger hero cards.

**Independent Test**: In the lobby, tap the stage card, swipe to another unlocked stage, tap Select; the lobby now shows
that stage and START BATTLE starts it. Open the picker again, swipe away, tap X; the lobby still shows the same stage.

**Acceptance Scenarios**:

1. **Given** the lobby, **When** it shows, **Then** it shows only the selected stage's card (name, art, stage time,
   best time, hero XP rows, difficulty choice) and no stage carousel, dots, arrows or block chips.
2. **Given** the lobby, **When** the player taps the stage card (anywhere but the difficulty buttons), **Then** the
   stage picker opens with the selected stage in view.
3. **Given** the picker, **When** the player swipes, **Then** the carousel moves one stage per swipe; there are no dots
   and no arrow buttons; swiping alone selects nothing.
4. **Given** the picker showing an unlocked stage, **When** the player taps Select, **Then** that stage becomes the
   selected stage, the picker closes and the lobby shows it.
5. **Given** the picker showing a locked stage, **When** the player looks at Select, **Then** it is disabled and the
   card says which stage to clear to open it.
6. **Given** the picker, **When** the player taps X, **Then** the picker closes and the selected stage is unchanged.
7. **Given** the picker, **When** the player taps a block chip (Frontier, 1–10, …), **Then** the carousel jumps to that
   stage, without selecting it.

---

### User Story 3 - Big, upright hero cards (Priority: P2)

The hero carousel shows upright (portrait-shaped) cards, with the hero picture taking most of the card at about ten
times its current area, and the name, level, XP bar and special skill under the picture.

**Why this priority**: A strong visual upgrade of the lobby, but it changes no game rule.

**Independent Test**: Open the lobby on a phone-sized screen; each hero card is taller than it is wide, the hero
picture is about three times taller and wider than before, swiping and tapping still pick a hero, and START BATTLE
stays on screen.

**Acceptance Scenarios**:

1. **Given** the lobby on a 390 × 844 phone screen, **When** it shows, **Then** the centre hero card is taller than it is
   wide and its hero picture covers about ten times the area it covers today.
2. **Given** the hero carousel, **When** the player swipes or taps a side card, **Then** the hero is chosen as a tap
   chooses it today (looping carousel, centre card highlighted, equipped gear drawn on the hero). The swipe is new:
   today's carousel has only taps on the side cards (plan research R4).
3. **Given** the bigger cards, **When** the lobby shows, **Then** the hero carousel, the selected stage card and the
   START BATTLE button all fit on a 390 × 844 screen without scrolling.

---

### User Story 4 - BATTLE tab in the middle (Priority: P3)

The bottom tabs read BLACKSMITH | CHARACTER | BATTLE | SKILLS | SHOP; BATTLE is the old HOME tab, in the middle, with
the same crossed-swords icon.

**Why this priority**: A small label and order change.

**Independent Test**: Launch the game; the tab bar shows the five tabs in the new order, BATTLE is active on launch,
and each tab opens the same screen it opened before.

**Acceptance Scenarios**:

1. **Given** the lobby, **When** the tab bar shows, **Then** the tabs read, left to right, Blacksmith, Character,
   Battle, Skills, Shop.
2. **Given** a fresh launch or a return from a run, **When** the lobby shows, **Then** the Battle tab is active, as Home
   was before.

---

### User Story 5 - Currency icons in the header (Priority: P3)

The header shows a gold icon next to the gold count and a diamond icon next to the diamond count, with no pill or frame
around either.

**Why this priority**: A small visual change.

**Independent Test**: Open the lobby; the header shows the two icons and counts, no "G"/"D" letters and no pills; the
counts change when gold or diamonds change.

**Acceptance Scenarios**:

1. **Given** the lobby header, **When** it shows, **Then** gold shows as the gold icon plus the count and diamonds as
   the diamond icon plus the count, with no letter and no pill around them.
2. **Given** a count of 12,345 gold, **When** the header shows, **Then** it reads "12.3K" as today.

---

### Edge Cases

- **Last stage**: stage 50 has no next stage; winning it on Normal still opens Hard on it.
- **Wins from before this feature**: the game never recorded which difficulty a past win was on, so the list of Normal
  wins starts empty. Stages already open stay open, but Hard on each of them opens only after a new Normal win.
- **Picker while the run is on another device** (view-only lobby): the picker can open and be swiped, but Select is
  disabled, as stage selection is disabled today in that state.
- **Select refused by the server** (for example a connection error): the picker closes, the lobby keeps the previous
  stage and shows the same notice it shows today when a stage selection is refused.
- **Selected stage changes from elsewhere** (another device, a fresh state): the lobby card follows the server's
  selected stage; an open picker keeps the stage in view and does not jump.
- **Hard selected, then the player opens a won stage and a non-won stage in turn**: the difficulty follows rule 3 of
  User Story 1 only when a non-won stage is actually selected, not while it is merely in view in the picker.
- **Start tapped while the picker is open**: cannot happen; the picker covers the lobby, including START BATTLE.
- **Hero carousel on a short screen** (shorter than 844 px, for example 375 × 667): the lobby content scrolls as it does
  today and START BATTLE stays pinned below.
- **Desktop**: the picker carousel is swiped by drag or trackpad scroll; Escape also closes the picker. There are still
  no arrow buttons.

## Requirements *(mandatory)*

### Functional Requirements

**Hard mode lock**

- **FR-001**: A stage MUST count as won only when the player has a server-accepted victory on it **on Normal**: the
  final boss at 15:00 is killed and the "Victory! Stage Cleared" screen shows, in a Normal run. A death, a surrender
  or a Hard victory MUST NOT count. Hard MUST be choosable only on won stages.
- **FR-001a**: The server MUST keep, per player, which stages they have won on Normal, and add a stage to it when it
  accepts a Normal victory on that stage. The lobby reads it from the player state like the unlocked stages.
- **FR-002**: On a stage that is not won, the Hard button MUST show as locked with the hint "Win on Normal first" and
  MUST NOT change the difficulty when tapped.
- **FR-003**: When the player selects a stage that is not won while Hard is the chosen difficulty, the chosen difficulty
  MUST switch to Normal.
- **FR-004**: The server MUST refuse to start a Hard run on a stage the player has not won, so the lock cannot be
  skipped.

**Stage picker**

- **FR-005**: The lobby MUST show only the selected stage, as one stage card with its difficulty choice, in place of
  the stage carousel. The card MUST show that it can be tapped to change the stage.
- **FR-006**: Tapping the lobby's stage card (outside its difficulty buttons) MUST open the stage picker over the lobby,
  with the selected stage in view.
- **FR-007**: The picker MUST hold a carousel of all 50 stages that moves by swiping only: no dots and no arrow buttons.
  The block chips (Frontier, 1–10, 11–20, …) MUST stay above the carousel to jump far.
- **FR-008**: Swiping or jumping in the picker MUST NOT select a stage; only Select does.
- **FR-009**: Under the carousel the picker MUST show a large Select button. Tapping it MUST make the stage in view the
  selected stage and close the picker. It MUST be disabled on a locked stage and while the lobby is view-only.
- **FR-010**: The picker MUST have an X button in its top corner that closes it without changing the selection; it
  MUST NOT have a Cancel button. Escape MUST also close it.
- **FR-011**: The picker's stage cards MUST show the same stage information as today's cards (name, art, stage time,
  best time, lock hint, material-drop share, hero XP rows); the difficulty choice MUST stay on the lobby's card only.

**Hero cards**

- **FR-012**: Hero cards MUST be upright (taller than wide), with the hero picture on top taking most of the card and
  the name, level, XP bar and special skill under it.
- **FR-013**: The hero picture MUST cover about ten times the area it covers today (about three times its current
  height and width).
- **FR-014**: Hero choice by tapping a side card (looping, centre highlight, gear drawn on the hero) MUST work as it
  does today, and a horizontal swipe MUST move to the next or previous hero the same way (new; today's carousel has
  no swipe).
- **FR-015**: On a 390 × 844 screen the hero carousel, the selected stage card and START BATTLE MUST fit without
  scrolling.

**Tabs**

- **FR-016**: The HOME tab MUST be renamed BATTLE, keeping its icon and its screen.
- **FR-017**: The tabs MUST be ordered, left to right: BLACKSMITH, CHARACTER, BATTLE, SKILLS, SHOP. BATTLE MUST be the
  tab shown on launch and after a run, as HOME is today.

**Header currencies**

- **FR-018**: The header MUST show the game's gold icon before the gold count and the game's diamond icon before the
  diamond count, in place of the "G" and "D" letters.
- **FR-019**: The header MUST NOT draw a pill, frame or background around either count. The counts keep today's number
  format.

**General**

- **FR-020**: All new controls MUST be easy to hit on a phone (at least 44 × 44 pt touch targets) and MUST keep the
  game's current look (colours, fonts, panel style).
- **FR-021**: Healing pickups are out of scope (feature 043).

### Key Entities

- **Normal wins**: the stages the player has won on Normal, kept by the server per player and only ever added to (a
  Normal victory adds its stage). New saved data, starting empty; the server already records wins per stage but not
  per difficulty, so the existing records cannot tell a Normal win from a Hard one.
- **Selected stage and difficulty**: the server keeps them as today, and also keeps Hard stored only on a stage won
  on Normal (see Assumptions).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On a fresh account, Hard is choosable on 0 stages; after winning stage 1 on Normal, it is choosable on
  exactly stage 1. A death or surrender on Normal opens Hard nowhere.
- **SC-002**: A player can change the stage with at most 3 taps plus swipes (open, swipe, Select) and back out with 1
  tap (X).
- **SC-003**: On a 390 × 844 screen the whole lobby (hero carousel, stage card, START BATTLE) is visible with no
  scrolling.
- **SC-004**: The centre hero picture's area is 8 to 12 times what it is today on the same screen.
- **SC-005**: The tab bar reads BLACKSMITH | CHARACTER | BATTLE | SKILLS | SHOP, and the header shows no "G"/"D" letters
  and no pills.
- **SC-006**: Opening and closing the picker and swiping in it stays smooth on the user's iPhone (no visible stutter).

## Assumptions

- "Won on Normal" (user, 2026-12-03): the player killed the final boss at 15:00 and saw "Victory! Stage Cleared" in a
  Normal run. Only that counts; a Hard victory does not.
- The Normal-wins list starts empty for existing accounts (no backfill); the only player's data may be wiped anyway.
- "About 10 times its current size" is read as about ten times the area (about three times taller and wider). Ten times
  the height (about 720 px) cannot fit on a phone.
- The block chips stay in the picker: they are neither dots nor arrows, and without them reaching stage 40 would take
  40 swipes.
- The difficulty choice stays on the lobby's stage card; the picker only picks the stage.
- The picker closes only with X or Escape (not by tapping outside it), so a stray tap does not lose the player's place.
- The gold and diamond icons are the ones the game already uses for gold piles and diamonds on the ground and in loot.
- Tests that look for the stage carousel's dots, arrows or swipe-to-select are updated to the new picker.
- The server changes are: keep the Normal-wins list (one new player-state field), add to it on an accepted Normal
  victory, send it with the player state, and check it when a Hard run starts. To keep the stored difficulty
  consistent (plan research R3), the server also refuses choosing Hard on a stage that is not won and switches a
  stored Hard to Normal when the selected stage moves to a stage that is not won (by the player or by a victory's
  move to the next stage); existing accounts start on Normal. Nothing else on the server changes.

## Revision 1 (2026-12-03, user play-test feedback at the Phase D gate)

The user found the picker carousel not good enough. This revision replaces the items below; where it conflicts with
the text above, this section wins.

- **FR-007 (replaced)**: The picker MUST hold a carousel of all 50 stages that moves by swiping only. It MUST have no
  dots, no arrow buttons and **no block chips** (Frontier, 1–10, 11–20, …): the picker's only buttons are ✕ and
  Select.
- **FR-007a (new)**: The carousel MUST show the stage in view in the middle with part of the previous and next stage
  cards visible at the sides, smaller and dimmed, like the hero carousel; there MUST be a visible gap between cards.
- **FR-007b (new)**: A swipe MUST follow the finger (or mouse) and, on release, keep going by the swipe's speed: a slow
  drag settles on the nearest stage, a fast flick moves up to 10 stages in one swipe. Touch and mouse MUST behave the
  same way.
- **FR-007c (new)**: A mouse drag that is released outside the carousel (or outside the window) MUST end the drag and
  settle on a stage; the carousel MUST never keep following the cursor after the button is released.
- **FR-007d (new)**: On desktop, a trackpad or mouse-wheel scroll and the ← / → keys MUST also move the carousel
  (the wheel and the keys one stage per step), since there are no buttons.
- **US2 AC3 (replaced)**: **Given** the picker, **When** the player swipes, **Then** the carousel follows the swipe and
  moves one to ten stages depending on its speed; there are no dots, arrows or chips; swiping alone selects nothing.
- **US2 AC7 (removed)**: there are no block chips. Far stages are reached by fast swipes (stage 50 from stage 1 in
  about five flicks).
- **Edge case "Desktop" (replaced)**: the picker carousel moves by mouse drag (with the same fling as touch), by
  trackpad or mouse-wheel scroll, and by the ← / → keys; Escape closes the picker. There are still no buttons other
  than ✕ and Select.
- **SC-002 (unchanged)**: open, swipe(s), Select; reaching a stage 10 away takes one fast swipe.

## Revision 2 (2026-12-04, user play-test feedback at the Phase D gate)

Swiping is good on the phone, but on desktop a strong mouse swipe is still too hard: the picker's carousel is only
about 416 px wide in a 1280 px window, so most of an arm-length mouse swipe happens outside it, where the strip only
followed the mouse 1:1. The user asked that the part of the swipe outside the carousel count towards the swipe.

- **FR-007e (new)**: While a swipe is held, the part of the pointer's sideways travel that lies beyond the carousel's
  left or right edge MUST count 3 times: the strip moves 3 px per px of travel past the edge (1:1 inside it), and the
  release speed that decides the fling is measured on that same scaled travel, so a fast swipe that ends outside the
  carousel throws the strip harder. Travel back inside the carousel counts 1:1 again. It applies to every pointer type
  (touch and mouse stay the same rule); on a phone the carousel spans almost the whole screen, so phone swipes are
  practically unchanged.
- **FR-007b (amended)**: the "up to 10 stages per swipe" cap still holds.
- **SC-002 (amended)**: on desktop, one strong mouse swipe that ends outside the carousel moves about 10 stages.

## Revision 3 (2026-12-04, user play-test feedback at the Phase D gate)

The user found the Archer and Mage pictures off-centre on the hero cards (the Warrior looks fine). Measured with each
hero's weapon on: the Warrior's body sits about 3 px left of the card's middle, the Archer's about 10 px and the
Mage's about 13 px right of it (CSS px on a 390 px screen). The picture was centred on a box that covers every idle
pose and the weapon's reach, not on the hero as drawn.

- **FR-013a (new)**: Each hero card's picture MUST show the hero's body (everything but the weapon, in the still that
  is drawn) centred side to side on the card, within 1 CSS px, for every hero and every gear look; the whole figure,
  weapon included, MUST still fit inside the picture with no cropping. Height and vertical placement do not change.
