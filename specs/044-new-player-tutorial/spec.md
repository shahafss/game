# Feature Specification: New Player Tutorial, Slice 1 (Lobby and First Battle)

**Feature Branch**: `044-new-player-tutorial`

**Created**: 2026-12-05

**Status**: Approved by the user 2026-12-05 (Phase A gate, no changes). Planning (2026-12-05) reworded FR-035, FR-036,
FR-045 and the "Connection lost" edge case to match how the game works today (plan research R2, R9, R12); no
player-facing behaviour changed. **Revision 1 (2026-12-06)**, after the user tried the first build: the guide's look
and placement, the CraftPix art, and the Character, Skills and Blacksmith tours (section "Revision 1" below).

**Input**: User description: "New player tutorial. A guiding creature with a text bubble explains the game. When the user
reaches the lobby for the first time the creature makes its first appearance, says a welcome and introduces itself and the
game. The text appears letter by letter; a tap/click makes the text appear at once and another tap dismisses the current
dialogue / continues to the next guidance. Then it explains everything in the Battle tab, including the hero, stats, stage
cards and selections. Then it asks to press Start Battle while everything else is disabled, so the user must play a round
before the tutorial continues."

**Design answers** (user, 2026-12-05, before this spec was written):

- The guide is a creature from a CraftPix pack the user will choose. The feature is built with a stand-in picture until
  the pack is supplied.
- Scope: "for now lets begin with lobby only. then we will expand to in battle tips."
- Skipping: a Skip button, plus a "Replay tutorial" button on the Account screen.
- The new player picks their hero during the tutorial, before the forced first battle.

## Revision 2 (2026-12-07): lit areas are brighter, with no outline

**Input** (user, 2026-12-07, play-testing Revision 1): "when we introducing the hero selection section the outline looks
bad because there is already a pulsing outline around the selected hero. I think we should remove the outline for the
sections we are showing, and instead just make the sections brighter."

Changes FR-051 (below). Everything else in Revision 1 stays.

## Revision 1 (2026-12-06): the guide's look and placement, and three more tours

**Input** (user, 2026-12-06, after trying the first build): "looks fine for the first try. few adjustments:"

1. The Skip button moves out of the bubble to a fixed spot at the bottom right or left of the screen.
2. The guide sits on the left: on a wide screen the welcome lines do not cover the stage card; the gold and diamond
   line sits under the counts, on the left; every other position moves to the left too.
3. The bubble gets a speech tail on its left side, pointing at the creature.
4. The bubble's background is bright and not see-through.
5. The outline of a lit area has rounded corners and a pulsing glow. *(Replaced by Revision 2: no outline, the lit
   area is brighter.)*
6. After the first battle, after "Welcome back", the guide asks the player to tap the Character tab and explains that
   screen: the gear slots, the inventory, equipping and unequipping, HP, attack and the stats.
7. The first time a hero levels up and gains a passive skill point, back in the lobby the guide asks the player to tap
   the Skills tab and explains the passive skills.
8. The first time the player picks up an upgrade material (any scroll or stone), the guide asks the player to tap the
   Blacksmith tab and explains how upgrading gear works.
9. The guide's art is the CraftPix "Flying Monster - 01" (a purple, bat-winged creature) from the pack the user
   supplied.

**Decisions taken with this revision** (the coordinator's defaults; the user can change any of them at the plan gate):

- **Explain only.** The Character, Skills and Blacksmith tours light and explain; they never make the player equip an
  item, spend a point or upgrade anything. Only the tab the guide asks for works while it asks; during the
  explanations every control is blocked, as in the Battle tab tour.
- **The Character tour belongs to the first tutorial.** It follows "Welcome back" in the same flow; finishing it
  finishes the tutorial, and Skip during it finishes the whole tutorial.
- **The Skills and Blacksmith tours are separate, one-time tours.** Each starts by itself, once per account, when its
  condition holds as the lobby appears (when the game opens, or back from a run) and the first tutorial is finished.
  Skip during one of them ends only that tour.
- **One tour per lobby visit.** If both are due, the Skills tour comes first and the Blacksmith tour waits for the next
  time the lobby appears.
- **Conditions are read from the account**, not from the battle: the Skills tour is due when the selected hero has at
  least one unspent passive point (changed from "any hero" by the coordinator in plan review round 2, D6: the Skills
  screen shows the selected hero's points); the Blacksmith tour is due when the inventory holds at least one upgrade material (a scroll,
  an enhancement stone or a Purity Stone). So a point or material that came from anywhere counts the same.
- **Replay restarts everything**: the first tutorial from the first welcome line, and the Skills and Blacksmith tours
  become due again (they come back on later lobby visits while their condition holds).
- **Existing accounts** get the Skills and Blacksmith tours like new ones (once each, when due). The Character tour is
  only reached through the first tutorial, so an account already marked finished does not see it unless it replays.
- **Art**: the guide flaps its wings in place in a loop (the pack's "Idle Blinking" frames). With reduced motion asked
  for, it shows one still frame. It faces right, towards the bubble.
- **Bubble colours**: a bright, solid parchment background with dark text and a gold edge, in the game's own palette.

### User Story 6 - After the first battle, the guide explains the Character screen (Priority: P1)

Back in the lobby after the first battle, the guide welcomes the player back and asks them to tap the Character tab.
Only that tab works. On the Character screen the guide lights, in turn, the gear slots, the attack and HP numbers, the
stats panel and the inventory, and explains how to equip and unequip an item. Tapping through the last line finishes
the tutorial.

**Why this priority**: the first battle usually drops gear; without this a new player does not know where it went or
how to wear it.

**Independent Test**: Finish the first battle. The guide says "Welcome back", lights the Character tab and waits; a tap
anywhere else does nothing; a tap on the Character tab opens it and the guide goes on there, lighting each part in turn;
after the last line every control works.

**Acceptance Scenarios**:

1. **Given** the first battle just ended, **When** the lobby appears, **Then** the guide says the welcome back line
   and then asks the player to tap the Character tab, with that tab lit and every other control blocked.
2. **Given** the guide asks for the Character tab, **When** the player taps it, **Then** the Character screen opens and
   the guide moves on to its first Character line without another tap.
3. **Given** a Character line lights the gear slots, the attack and HP numbers, the stats panel or the inventory,
   **Then** that part is fully visible and lit, and the guide does not cover it.
   When the lit thing is too tall to show together with the guide and Skip, only its top part is lit; that part counts as the lit thing for FR-010 and SC-012.
4. **Given** the last Character line, **When** the player taps through it, **Then** the tutorial is finished and every
   control works.
5. **Given** any line of the closing or the Character tour, **When** the player presses Skip and then Yes, **Then** the
   tutorial is finished.
6. **Given** the game is closed during the Character tour, **When** it is opened again, **Then** the closing starts
   again from "Welcome back" on the Battle tab.

### User Story 7 - The first skill point brings a Skills tour (Priority: P2)

The first time the lobby appears while the selected hero has an unspent passive point (usually right after the hero's
first level up in a battle), the guide says there is a skill point to spend and asks the player to tap the Skills tab. On the Skills screen
it explains the points, the tree, ranking a node up and the split paths, then leaves.

**Why this priority**: passive points are the main way a hero grows between battles; a player who never opens the
Skills tab wastes them.

**Independent Test**: With the first tutorial finished, give the selected hero a level (play a battle, or a DEV control). Back in
the lobby the guide asks for the Skills tab; on it, it explains the screen; after the last line every control works and
the tour never comes back by itself.

**Acceptance Scenarios**:

1. **Given** the first tutorial is finished and the selected hero has at least one unspent passive point, **When** the lobby
   appears, **Then** the Skills tour starts with the Skills tab lit and every other control blocked.
2. **Given** the player is already on the Skills tab when the tour starts, **Then** the guide skips the "tap the Skills
   tab" line.
3. **Given** the last Skills line, **When** the player taps through it, **Then** the tour is done for good and every
   control works.
4. **Given** a Skills tour line, **When** the player presses Skip and then Yes, **Then** the Skills tour is done for good
   and the first tutorial's state does not change.
5. **Given** the Skills tour is done, **When** another hero later gets a point, **Then** no guide appears.

### User Story 8 - The first upgrade material brings a Blacksmith tour (Priority: P2)

The first time the lobby appears while the inventory holds an upgrade material (a scroll, an enhancement stone or a
Purity Stone), the guide says the player found one and asks them to tap the Blacksmith tab. On the Blacksmith screen it
explains Upgrade and Enhance, picking gear for the anvil, what an upgrade costs and how it can fail, then leaves.

**Why this priority**: materials are rare loot; a player who does not know what they are for gets nothing from them.

**Independent Test**: With the first tutorial finished, pick up a scroll in a battle (or add one with a DEV control).
Back in the lobby the guide asks for the Blacksmith tab and explains it; after the last line every control works and
the tour never comes back by itself.

**Acceptance Scenarios**:

1. **Given** the first tutorial is finished and the inventory holds at least one upgrade material, **When** the lobby
   appears, **Then** the Blacksmith tour starts with the Blacksmith tab lit and every other control blocked.
2. **Given** both the Skills tour and the Blacksmith tour are due, **When** the lobby appears, **Then** only the Skills
   tour runs; the Blacksmith tour runs the next time the lobby appears.
3. **Given** the last Blacksmith line, **When** the player taps through it, **Then** the tour is done for good and every
   control works.
4. **Given** a Blacksmith tour line, **When** the player presses Skip and then Yes, **Then** the Blacksmith tour is done
   for good.

### Requirements added or changed by Revision 1

**Look and placement**

- **FR-047**: The Skip button MUST NOT be part of the bubble. While the guide is on screen it MUST sit at a fixed spot
  in the bottom right corner, just above the tab bar and inside the safe area, sized for touch. When the lit thing
  would be under that spot, Skip MUST move to the bottom left corner instead. When the lit thing is under both bottom
  corners (for example START BATTLE on a phone), Skip MUST sit just above the lit thing at the right, still inside the
  safe area. (Replaces the Skip part of FR-030; the third spot added by plan review round 1.)
- **FR-048**: The guide (creature and bubble together) MUST sit at the left side of the screen: its left edge on the
  screen's left margin, never centred.
  - On a line that lights something, the guide MUST sit directly under the lit thing when there is room and above it
    otherwise, left-aligned. On a wide screen where the space to the left of the lit thing fits the whole guide, it
    MUST sit in that space instead, level with the lit thing.
  - On the gold and diamond line it MUST sit directly under the counts, aligned with their left edge.
  - On a line that lights nothing (welcome, closing, the last line of a tour) it MUST NOT cover the stage card or
    START BATTLE: on a wide screen it sits in the free space to the left of the lobby's centre column; on a phone it
    sits in the upper part of the screen, under the counts.
  - FR-010 still holds: the guide never covers the lit thing, and all of it stays inside the safe area.
  - When the lit thing is too tall to show together with the guide and Skip, only its top part is lit; that part counts as the lit thing for FR-010 and SC-012.
  - On a small phone, on a line that lights nothing, the guide MAY overlap the gold and diamond counts so that it stays
    off the stage card and START BATTLE (nothing is lit on such a line).
- **FR-049**: The bubble MUST have a pointed speech tail on its left side, pointing at the creature, which sits to the
  bubble's left, level with the tail.
- **FR-050**: The bubble's background MUST be bright and fully opaque (nothing behind it shows through), with dark text
  and the game's gold edge. The text MUST keep at least a 4.5 to 1 contrast with the background.
- **FR-051**: *(Changed by Revision 2.)* A lit thing MUST have no outline and no glow: the lit area MUST look brighter
  than it does normally (a steady brightening, no pulse), with rounded corners, against the dimmed rest of the screen.
  A lit thing's own look (for example the selected hero's pulsing outline) MUST show unchanged inside it.

**Art** (replaces FR-041's stand-in and FR-008's "bob")

- **FR-052**: The guide MUST be the CraftPix "Flying Monster - 01" creature. It MUST flap its wings in place in a loop
  (the pack's "Idle Blinking" frames), facing right towards the bubble. With reduced motion asked for it MUST show one
  still frame. Its source and licence MUST be recorded like the game's other CraftPix art (FR-042), and its committed
  files MUST together be at most 150 KB.

**The Character tour** (changes FR-016, FR-027 and FR-028)

- **FR-053**: After the first battle the closing MUST be: the welcome back line, then a line that asks the player to
  tap the Character tab, then the Character tour. The tutorial is finished when the player taps through the last
  Character line (or skips). FR-027's "says the rest of the lobby is now open" moves to the last Character line.
- **FR-054**: On a line that asks for a tab, that tab MUST be lit and MUST be the only control that works (besides
  Skip). Tapping it MUST open that tab and move the guide to the next line by itself. The line MUST NOT show the "tap
  to continue" mark, and a tap anywhere else MUST do nothing beyond completing a line that is still appearing.
- **FR-055**: The Character tour MUST, in this order: light the gear slots; light the attack and HP numbers; light the
  stats panel; light the inventory and explain how to equip an item (tap it, then Equip); light the gear slots and
  explain how to unequip (tap a worn item, then Unequip); end with a line that lights nothing and says everything is
  open. During it every control MUST be blocked; it explains only.
- **FR-056**: The guide MAY show on the Character, Skills and Blacksmith tabs during their tours, and a line that asks
  for a tab MAY show on any tab (including Shop). It still never shows during a run. (Changes FR-016.)

**The Skills and Blacksmith tours**

- **FR-057**: The Skills tour MUST start by itself, once per account, when the lobby appears (the game opens, or the
  player is back from a run), the first tutorial is finished, nothing else is on screen (FR-015) and the selected hero
  has at least one unspent passive point (the Skills screen shows the selected hero's points).
- **FR-058**: The Skills tour MUST, in this order: say there is a skill point to spend and ask for the Skills tab (FR-054);
  light the unspent points; light the tree and explain that every node makes the hero stronger; explain ranking a node
  up; explain that the tree splits and picking one path closes the other; say each hero has their own points and tree;
  end with a line that lights nothing. Every control MUST be blocked during it; it explains only.
- **FR-059**: The Blacksmith tour MUST start by itself, once per account, when the lobby appears, the first tutorial is
  finished, nothing else is on screen and the inventory holds at least one upgrade material (a scroll of any rank, an
  enhancement stone or a Purity Stone).
- **FR-060**: The Blacksmith tour MUST, in this order: say the player found an upgrade material and ask for the
  Blacksmith tab (FR-054); light the Upgrade and Enhance switch; light the inventory and explain that tapping gear puts
  it on the anvil and that materials are under Materials; light the anvil and explain that an upgrade costs gold and
  scrolls and raises the item's level up to +15; explain that the scroll's rank must match the item's rarity and that
  higher levels are harder and can fail; explain Enhance (stones add random bonus options, a Purity Stone clears them);
  end with a line that lights nothing. Every control MUST be blocked during it; it explains only. The facts in its
  lines MUST match the game's rules when the plan is written.
- **FR-061**: At most one tour MUST run per lobby visit. When the Skills and Blacksmith tours are both due, the Skills
  tour runs and the Blacksmith tour waits for the next time the lobby appears.
- **FR-062**: When a tour starts and the player is already on the tab it asks for, the "tap the tab" line MUST be left
  out.
- **FR-063**: Skip during the Skills or the Blacksmith tour MUST ask "Skip the tutorial?" like FR-030, and Yes MUST end
  only that tour, for good.
- **FR-064**: The account MUST remember, besides the first tutorial's progress (FR-035), whether the Skills tour and the
  Blacksmith tour are done, on the server like the rest. A tour that was interrupted (the game closed, the account
  changed) is not done and starts again from its first line the next time it is due. A tour's progress is not a
  reward (FR-039).
- **FR-065**: "Replay tutorial" MUST also make the Skills and Blacksmith tours due again (not done). (Extends FR-033.)
  The DEV reset (FR-044) MUST do the same.
- **FR-066**: The Skills and Blacksmith tours MUST obey the same rules as the first tutorial for notices and dialogs
  (FR-015), the guest reminder (FR-029), letter-by-letter text, taps and keys (FR-002 to FR-012) and failed saves
  (FR-038).
- **FR-067**: The end-to-end test switch (FR-045) MUST keep all tours from showing in the existing tests.

**Success criteria added by Revision 1**

- **SC-011**: On a 1280 x 800 screen, no welcome line's guide overlaps the stage card or START BATTLE, and at every line
  the guide's left edge is within 2rem of the screen's left margin (or of the free space it sits in, FR-048).
- **SC-012**: On a 390 x 844 phone screen, at every line of the Character, Skills and Blacksmith tours the lit thing is
  fully visible and not covered by the guide, its bubble or Skip, and no line needs scrolling.
  When the lit thing is too tall to show together with the guide and Skip, only its top part is lit; that part counts as the lit thing for FR-010 and SC-012.
- **SC-013**: With the first tutorial finished, a selected hero with an unspent point brings the Skills tour on the next lobby
  appearance 10 times out of 10, and never again once it is done; the same for an upgrade material and the Blacksmith
  tour.
- **SC-014**: Skip is never covered by the bubble or the lit thing, and skipping still takes 2 taps (SC-007).

### Draft script added by Revision 1

The closing's second line is replaced; the Character, Skills and Blacksmith lines are new. Facts are checked against
the game's rules when the plan is written.

| Step | Lit | Line |
|---|---|---|
| Closing | nothing | "Welcome back! That was a real fight." (unchanged) |
| Closing | Character tab | "Let's see what you brought home. Tap the Character tab!" (waits for the tab) |
| Character | gear slots | "These are your hero's gear slots. Whatever is worn here powers up your hero." |
| Character | attack and HP | "ATK is how hard you hit. HP is how much damage you can take before you fall." |
| Character | stats panel | "Here are all your hero's stats. Gear, levels and skills all raise them." |
| Character | inventory | "Everything you find in battle lands here. Tap an item, then Equip to wear it." |
| Character | gear slots | "To take something off, tap it in its slot and choose Unequip." |
| Character | nothing | "That's all for now. Everything is open, so go win some battles!" |
| Skills | Skills tab | "You have a skill point to spend! Tap the Skills tab." (waits for the tab) |
| Skills | unspent points | "Every level-up gives your hero one point. Your unspent points show here." |
| Skills | skill tree | "Spend points on this tree. Every node makes your hero stronger in its own way." |
| Skills | skill tree | "Tap a node to see what it does, then rank it up. Deeper nodes open as you go." |
| Skills | skill tree | "The tree splits into paths. Picking one closes the others for good, so choose with care." |
| Skills | nothing | "Each hero has their own points and tree. Go spend that point!" |
| Blacksmith | Blacksmith tab | "Ooh, an upgrade material! Let's visit the Blacksmith. Tap the Blacksmith tab." (waits for the tab) |
| Blacksmith | Upgrade and Enhance switch | "The Blacksmith works in two modes: Upgrade and Enhance." |
| Blacksmith | inventory | "Tap a piece of gear to put it on the anvil. Your scrolls and stones are under Materials." |
| Blacksmith | anvil | "Upgrading costs gold and scrolls (and diamonds from +6) and raises the item's level, all the way to +15." |
| Blacksmith | anvil | "The scroll's rank must match the item's rarity. From +4 an upgrade can fail, and from +8 a fail can cost a level." |
| Blacksmith | Upgrade and Enhance switch | "Enhance uses a stone to add 1 to 3 random bonus options. A Purity Stone wipes them so you can try again." |
| Blacksmith | nothing | "Now go make your gear shine!" |

## Context

Today a new player lands in the lobby with no explanation: five tabs, a hero carousel, a stage card and a START BATTLE
button. Nothing says what the game is, which hero to choose, what the numbers on the stage card mean or what to do first.

This feature adds a **guide**: a small creature with a speech bubble that welcomes a new player, explains the Battle tab
one thing at a time, and then leaves only START BATTLE working, so the first thing a new player does is play a battle.
Back in the lobby after that battle, the guide says a short closing line and the whole lobby opens. *(Changed by
Revision 1: after "Welcome back" the guide asks for the Character tab and explains that screen; the lobby opens after
the last Character line.)*

This is the first slice of the tutorial. *(Changed by Revision 1.)* It now also holds the Character tour (the end of the
first tutorial) and two side tours, Skills and Blacksmith, that start by themselves later. In-battle tips and the Shop
tour are later features.

Terms used in this spec:

- **Guide**: the creature and its speech bubble.
- **Line**: one bubble's worth of text.
- **Step**: one part of the tutorial (for example "the stage card"), made of one or more lines.
- **Battle tab tour** (written "tour" in the slice 1 text below): the welcome and the Battle tab explanation, up to
  the START BATTLE step.
- **First tutorial**: the Battle tab tour, the START BATTLE step, the first battle and the closing (Revision 1: the
  closing ends with the Character tour).
- **Character tour** (Revision 1): the Character screen lines at the end of the closing.
- **Side tour** (Revision 1): the Skills tour or the Blacksmith tour; each is separate from the first tutorial, runs at
  most once per account by itself, and can be skipped on its own.
- **First battle**: the first run the player starts from the START BATTLE step.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The guide welcomes a new player and talks in tap-through bubbles (Priority: P1)

The first time a new player reaches the lobby, the guide appears with a speech bubble. It welcomes the player, says its
name and says in a few lines what the game is. Each line appears letter by letter. A tap while the text is still
appearing shows the whole line at once; the next tap moves on to the next line.

**Why this priority**: The guide and its bubble are the base every other part of the tutorial (and every later slice)
is built on. On its own it already gives a new player a welcome and a one-minute idea of the game.

**Independent Test**: Start the game with a brand-new account. The guide appears in the lobby, its first line types out
letter by letter, one tap completes the line, the next tap shows the next line, and after the last welcome line the
tutorial moves on.

**Acceptance Scenarios**:

1. **Given** an account that has never played and has not finished or skipped the tutorial, **When** the lobby shows for
   the first time, **Then** the guide appears with its first welcome line and the rest of the lobby is dimmed and does
   not react to taps.
2. **Given** a line is appearing letter by letter, **When** the player taps or clicks anywhere on the screen, **Then**
   the whole line shows at once and the tutorial stays on that line.
3. **Given** a line is fully shown, **When** the player taps or clicks anywhere on the screen, **Then** the bubble moves
   on to the next line, or to the next step after a step's last line.
4. **Given** a line is fully shown, **When** the player looks at the bubble, **Then** a small "tap to continue" mark
   shows that a tap moves on.
5. **Given** a line is left alone, **When** it has finished appearing, **Then** it stays on screen until the player
   taps; nothing moves on by itself.
6. **Given** a keyboard, **When** the player presses Enter or Space, **Then** it does what a tap does.
7. **Given** the player's device asks for reduced motion, **When** a line shows, **Then** the whole line shows at once
   and the guide does not bob or fly in; one tap moves on.
8. **Given** an account that has already finished a run, or has finished or skipped the tutorial, **When** the lobby
   shows, **Then** the guide does not appear.

---

### User Story 2 - The guide explains the Battle tab and the player picks a hero (Priority: P1)

After the welcome the guide explains the Battle tab one thing at a time: the gold and diamond counts, the hero
carousel, the stage card and the tab bar. The thing being explained is lit while the rest of the screen stays dimmed.
At the hero step the guide asks the player to pick a hero; the carousel works and the player moves on with a button
on the bubble.

**Why this priority**: This is the explanation the user asked for; without it the guide only says hello.

**Independent Test**: With a new account, tap through the welcome. The guide then lights the currency counts, the hero
carousel, the stage card and the tab bar in turn, with lines about each. At the hero step swipe to another hero and
press the bubble's button; that hero is the selected one afterwards.

**Acceptance Scenarios**:

1. **Given** the tour reaches a step about something on screen, **When** the step shows, **Then** that thing is lit
   (not dimmed), everything else is dimmed, and the guide and its bubble do not cover it.
2. **Given** a tour step other than the hero pick, **When** the player taps the lit thing or anything else, **Then**
   the tap only completes or moves on the line; no hero changes, no stage picker opens, no tab changes, no account
   screen opens.
3. **Given** the hero pick line, **When** it shows, **Then** the hero carousel works as usual (swipe or tap a side
   card), and the bubble shows a button (for example "Ready!") in place of the "tap to continue" mark.
4. **Given** the hero pick line, **When** the player taps outside the carousel and outside the bubble's button,
   **Then** nothing moves on (a tap can still complete a line that is still appearing).
5. **Given** the hero pick line, **When** the player presses the bubble's button, **Then** the tour moves on and the
   hero in the centre of the carousel is the hero for the first battle.
6. **Given** the tour, **When** it runs from start to end, **Then** it covers, in this order: the gold and diamond
   counts; the hero carousel (the three heroes, the level and XP bar, the special skill, then the hero pick); the stage
   card (the stage and its length, Normal and Hard, the best time, changing the stage); the tab bar.
7. **Given** a small screen where the lobby content scrolls, **When** a step lights something that is out of view,
   **Then** the lobby scrolls it into view first.

---

### User Story 3 - Only START BATTLE works until the first battle is played (Priority: P1)

After the tour the guide asks the player to press START BATTLE. The button is lit and is the only lobby control that
works; the tab bar, the account button, the hero carousel, the stage card and its difficulty buttons do nothing. The
player starts and plays a battle as usual. When that battle is over, however it ends, and the player is back in the
lobby, the guide says a short closing line, everything unlocks and the tutorial is finished.

**Why this priority**: It is the part that makes sure a new player's first action is a battle, and it closes the slice.

**Independent Test**: With a new account, go through the tour. At the last step try every other control (tabs, account
button, hero cards, stage card, difficulty): none reacts. Press START BATTLE, play and end the run. Back in the lobby
the guide speaks its closing lines; after the last tap every control works and the guide is gone. Restart the game: the
guide does not come back.

**Acceptance Scenarios**:

1. **Given** the tour's last line was tapped through, **When** the START BATTLE step shows, **Then** START BATTLE is
   lit and works, the guide's line stays on screen, and the tab bar, account button, hero carousel, stage card, stage
   picker and difficulty buttons do not react.
2. **Given** the START BATTLE step, **When** the player taps anywhere but START BATTLE or Skip, **Then** nothing
   happens beyond completing a line that is still appearing.
3. **Given** the START BATTLE step, **When** the player presses START BATTLE, **Then** the run starts as it does today,
   on the selected stage with the hero picked in the tour, and the guide is not shown during the run.
4. **Given** the first battle ended by victory, by death or by quitting, **When** the player is back in the lobby,
   **Then** the guide shows its closing lines with the lobby dimmed.
5. **Given** the closing lines, **When** the player taps through the last one, **Then** the guide leaves, every lobby
   control works, and the tutorial is finished for this account.
6. **Given** the START BATTLE step, **When** the start is refused or fails (for example no connection), **Then** the
   usual message shows, the step stays as it is and the player can try again.
7. **Given** the tutorial is finished, **When** the player starts the game again on this or any other device with the
   same account, **Then** the guide does not appear.

---

### User Story 4 - Skip the tutorial, and replay it from the Account screen (Priority: P2)

Every bubble has a small Skip button *(Changed by Revision 1, FR-047: Skip is a separate button beside the guide, not
on the bubble)*. Pressing it asks "Skip the tutorial?"; on Yes the guide leaves and everything
unlocks at once. The Account screen has a "Replay tutorial" button for a player who skipped or finished it and wants
to see it again.

**Why this priority**: A returning or impatient player must never be held by the tutorial, and a player who skipped by
accident needs a way back. The tutorial works without it, so it is P2.

**Independent Test**: With a new account, press Skip on the first bubble and confirm: the guide is gone and every
control works; restart the game and the guide stays away. Open the Account screen and press "Replay tutorial": the
guide appears again in the Battle tab with its first welcome line.

**Acceptance Scenarios**:

1. *(Changed by Revision 1, FR-047: Skip shows beside the guide, in a fixed corner, not on the bubble.)* **Given** any
   tutorial line, including the START BATTLE step and the closing lines, **When** the player looks at the bubble,
   **Then** a Skip button is on it.
2. **Given** a tutorial line, **When** the player presses Skip, **Then** a question "Skip the tutorial?" shows with
   Yes and No, and the line does not move on.
3. **Given** the skip question, **When** the player presses No, **Then** the question closes and the tutorial is where
   it was.
4. **Given** the skip question, **When** the player presses Yes, **Then** the guide leaves, every lobby control works,
   and the tutorial is finished for this account as if it had been played to the end.
5. **Given** an account whose tutorial is finished or skipped, **When** the player opens the Account screen, **Then**
   it shows a "Replay tutorial" button.
6. **Given** the Account screen, **When** the player presses "Replay tutorial", **Then** the Account screen closes,
   the Battle tab shows, and the tutorial starts from its first welcome line and runs exactly as for a new player
   (tour, hero pick, START BATTLE step, closing lines), with Skip available.

---

### User Story 5 - The tutorial survives closing the game (Priority: P2)

The account remembers how far the tutorial got. Closing the game during the tour starts the tour again next time;
closing it at the START BATTLE step or during the first battle picks up there.

**Why this priority**: Without it a player who closes the game at the wrong moment either loses the tutorial or is
shown the whole tour again after already playing.

**Independent Test**: With a new account, tap through half of the tour and reload the game: the tour starts again from
the welcome. Go through the tour to the START BATTLE step and reload: the game opens on the START BATTLE step, not the
welcome. Start the battle, reload mid-run, resume and finish the run: the closing lines show in the lobby.

**Acceptance Scenarios**:

1. **Given** the game was closed during the tour, **When** the player opens it again, **Then** the tutorial starts
   from the first welcome line.
2. **Given** the game was closed at the START BATTLE step, **When** the player opens it again, **Then** the tutorial
   opens on the START BATTLE step with only START BATTLE working.
3. **Given** the game was closed during the first battle, **When** the player opens it again, **Then** the usual
   offer to resume the run shows first and works as it does today.
4. **Given** the first battle was resumed and then ended, or the resume offer was declined (which ends that run),
   **When** the player is in the lobby, **Then** the closing lines show.
5. **Given** the game was closed during the closing lines, **When** the player opens it again, **Then** the closing
   lines show again from their first line.
6. **Given** the tutorial reached some point on one device, **When** the player signs in to the same account on
   another device, **Then** the tutorial is at the same point there.

---

### Edge Cases

- **Other blocking screens come first.** The connection-required screen, the fresh-start notice, the resume-run offer
  and the "run active on another device" dialog show before the guide; the guide waits until they are gone and never
  shows over them.
- **Connection lost during the tutorial.** The lobby behaves as it does today without a connection (it stays on
  screen and refuses actions with a message). The guide keeps talking, START BATTLE shows the usual message, and the
  tutorial's progress is saved when the connection is back.
- **The guest reminder after a first victory.** If the first battle was won by a guest, the guest reminder shows after
  the guide's closing lines are tapped through, never at the same time.
- **Fast taps.** One tap does one thing: it either completes the line or moves on. A double tap completes and moves
  on one line; it never jumps two lines.
- **Remembering progress fails.** If the game cannot save the tutorial's progress to the account (for example the
  request fails), the tutorial carries on on screen and the game tries again; in the worst case the player sees part
  of the tutorial again next time. The player is never stopped from playing because of it.
- **The player is never stuck.** Whenever lobby controls are disabled by the tutorial, either a tap moves on or START
  BATTLE and Skip work.
- **Hero change is still on its way.** At the hero pick line the bubble's button waits while a hero change is being
  saved; if the change is refused, the usual message shows and the hero shown is the one the server holds.
- **Screen size and rotation.** When the screen changes size or turns during a step, the lit area and the bubble
  follow the thing being explained.
- **Replay with progress.** A replay explains the lobby as it is for that player (their selected stage, their hero
  levels); it changes no progress, and the battle played from its START BATTLE step is a normal run with normal
  rewards.
- **Replay when the Battle tab is not showing.** The replay switches to the Battle tab before the guide appears.
- **Signing in to another account during the tutorial.** The tutorial follows the account that is signed in: its own
  progress decides whether and where the guide shows.
- **A guest who adds an email.** It is the same account; the tutorial's progress is unchanged.
- **Existing accounts.** An account that has finished at least one run before this feature ships counts as having
  finished the tutorial; it sees the guide only through "Replay tutorial".
- **Assistive technology.** A screen reader gets each line once, as a whole, not letter by letter.

## Requirements *(mandatory)*

### Functional Requirements

**The guide and its bubble**

- **FR-001**: The game MUST show a guide: a creature picture with a speech bubble next to it, with the guide's name on
  the bubble.
- **FR-002**: A line MUST appear letter by letter, at about 40 letters per second (a tuning value).
- **FR-003**: A tap or click anywhere on the screen while a line is appearing MUST show the whole line at once and
  MUST NOT move on.
- **FR-004**: A tap or click anywhere on the screen while a line is fully shown MUST move on to the next line or step,
  except on lines that wait for something else (the hero pick line waits for its button; the START BATTLE step waits
  for START BATTLE).
- **FR-005**: A fully shown line MUST show a small "tap to continue" mark, except on lines that wait for something
  else.
- **FR-006**: A line MUST stay until the player acts; the tutorial MUST NOT move on by a timer.
- **FR-007**: Enter and Space MUST do what a tap does.
- **FR-008**: *(Revision 1: FR-052 replaces the bob with the wing loop.)* With reduced motion asked for by the device, lines MUST show whole at once and the guide MUST NOT bob,
  fly in or otherwise move.
- **FR-009**: Every line MUST fit in the bubble without scrolling on a 390 x 844 phone screen. A line is at most
  140 characters.
- **FR-010**: *(Refined by Revision 1, FR-048.)* The guide and its bubble MUST NOT cover the thing being explained, and all of the bubble and its buttons
  MUST stay inside the screen's safe area.
- **FR-011**: *(Changed by Revision 1, FR-047: Skip is no longer on the bubble; it stays sized for touch.)* The bubble's
  buttons (Skip, the hero pick button, Yes and No) MUST be sized for touch.
- **FR-012**: A screen reader MUST get each line once, as a whole.

**Who sees the tutorial, and when**

- **FR-013**: The tutorial MUST start by itself the first time the lobby shows for an account that has never finished
  a run and has not finished or skipped the tutorial.
- **FR-014**: The tutorial MUST NOT start by itself for an account that has finished a run or has finished or skipped
  the tutorial.
- **FR-015**: The guide MUST wait for the connection-required screen, the fresh-start notice, the resume-run offer and
  the "run active on another device" dialog, and MUST NOT show over them.
- **FR-016**: *(Changed by Revision 1, FR-056.)* The tutorial MUST only ever show in the lobby's Battle tab. It MUST NOT show during a run.

**The tour**

- **FR-017**: The tour MUST run these steps in this order: welcome; gold and diamond counts; hero carousel (ending
  with the hero pick line); stage card; tab bar; START BATTLE.
- **FR-018**: The welcome MUST greet the player, give the guide's name and say in at most three lines what the game is.
- **FR-019**: *(Changed by Revision 1, FR-053: only the closing's first line lights nothing; its tab line and Character
  lines light their thing, and the last Character line lights nothing again.)* During the welcome and the closing lines
  the whole lobby MUST be dimmed. During every other step the
  thing being explained MUST be lit and the rest dimmed.
- **FR-020**: During the tour, lobby controls MUST NOT react to taps, except the hero carousel during the hero pick
  line and START BATTLE during the START BATTLE step.
- **FR-021**: On the hero pick line the hero carousel MUST work as it does outside the tutorial, and the bubble MUST
  show a button that moves on. That button MUST wait while a hero change is being saved.
- **FR-022**: When a step lights something outside the visible part of a scrolling lobby, the lobby MUST scroll it into
  view.
- **FR-023**: The lit area and the bubble MUST follow the thing being explained when the screen changes size or turns.

**The first battle**

- **FR-024**: During the START BATTLE step, START BATTLE MUST work as it does today, and the tab bar, the account
  button, the hero carousel, the stage card, the stage picker and the difficulty buttons MUST NOT react. The step's
  line and its Skip button MUST stay on screen.
- **FR-025**: The run started from the START BATTLE step MUST be a normal run in every way (stage, hero, rewards,
  pause, quit, resume). This slice shows nothing of the tutorial inside the run.
- **FR-026**: The first battle is over when that run ends in any way: victory, death, quitting, or declining to resume
  it. Being back in the lobby after that MUST show the closing lines.
- **FR-027**: *(Changed by Revision 1, FR-053.)* The closing MUST be at most two lines: it welcomes the player back, in words that fit a win and a loss
  alike, and says the rest of the lobby is now open.
- **FR-028**: *(Changed by Revision 1, FR-053: the last Character line finishes the tutorial.)* Tapping through the last closing line MUST finish the tutorial: the guide leaves and every lobby control
  works.
- **FR-029**: The one-time guest reminder MUST NOT show while the guide is on screen; it shows after the closing lines.

**Skip and replay**

- **FR-030**: *(Changed by Revision 1, FR-047: Skip moves out of the bubble.)* Every bubble MUST have a Skip button. Pressing it MUST ask "Skip the tutorial?" with Yes and No, and the
  tutorial MUST NOT move while the question is open.
- **FR-031**: *(Changed by Revision 1, FR-063: during a side tour, Yes ends only that tour.)* Yes MUST finish the
  tutorial at once: the guide leaves and every lobby control works. No MUST close the
  question and change nothing.
- **FR-032**: The Account screen MUST show a "Replay tutorial" button when the account's tutorial is finished or
  skipped.
- **FR-033**: *(Extended by Revision 1, FR-065.)* "Replay tutorial" MUST close the Account screen, show the Battle tab and start the tutorial from the
  first welcome line, running exactly as for a new player, with Skip available. It MUST NOT change any progress.

**Progress**

- **FR-034**: The account MUST remember the tutorial's progress, so it is the same on every device signed in to that
  account. The device alone MUST NOT decide whether the tutorial shows.
- **FR-035**: The remembered points are: not started; tour done (the START BATTLE step was reached); first battle
  started; finished (played to the end, or skipped). The first battle is over once it was started and the account has
  no run in progress.
- **FR-036**: Opening the game with the progress at "not started" MUST start the tutorial from the first welcome line;
  at "tour done" MUST open the START BATTLE step; with the first battle over MUST show the closing lines; at
  "finished" MUST show no guide. While the first battle is still in progress no guide shows (the resume offer does).
- **FR-037**: An account that finished at least one run before this feature ships MUST count as "finished".
- **FR-038**: If saving the progress fails, the tutorial MUST carry on on screen and the save MUST be tried again. A
  failed save MUST NOT block the player.
- **FR-039**: The tutorial's progress is not a reward and MUST NOT grant or change currencies, items, XP or unlocks.

**Content and art**

- **FR-040**: All of the guide's lines, the guide's name and the button labels MUST live in one data file, in English,
  so they can be edited without touching the tutorial's behaviour. The default name is "Pip". The first script is the
  draft in the section "Draft script" below.
- **FR-041**: *(Changed by Revision 1, FR-052: the CraftPix art replaces the stand-in.)* The guide's picture MUST be replaceable by swapping the picture file, with no change to the tutorial's
  behaviour. The feature ships with a stand-in picture until the user supplies the CraftPix art. One picture is
  enough; more poses are not part of this slice.
- **FR-042**: The guide's art, once supplied, MUST be recorded with its source and licence like the game's other
  bought art, and its committed file MUST be at most 150 KB.

**Performance and development**

- **FR-043**: *(Changed by Revision 1, FR-051 and FR-052: the bob is replaced by the wing loop; the lit area's glow
  pulses.)* The guide's motion (fly in, bob), the dimming and the lit area MUST animate with GPU-friendly transforms
  and opacity only, and the letter-by-letter text MUST NOT make the lobby stutter on a phone.
- **FR-044**: A DEV-only control MUST reset the signed-in account's tutorial to "not started". It MUST NOT exist in a
  production build.
- **FR-045**: The existing end-to-end tests MUST keep passing: the test setup MUST be able to keep the tutorial from
  showing (a DEV-only switch on the device, absent from a production build), and tests of the tutorial itself opt in
  to seeing it.
- **FR-046**: `docs/vision.md` MUST get a short entry on the tutorial (the guide, this slice, the planned later
  slices).

### Key Entities

- **Tutorial progress**: one value per account: not started, tour done, first battle started, or finished. Owned by the
  server like the rest of the account's state; it carries no reward. *(Changed by Revision 1, FR-064: plus which side
  tours, Skills and Blacksmith, are done.)*
- **Tutorial script**: the ordered steps. Each step has its lines, the thing on screen it lights (or none), and what
  works during it (nothing, the hero carousel, or START BATTLE). *(Changed by Revision 1: what works can also be the one
  tab a line asks for, and every line names the tab it shows on.)*
- **Guide**: a name and a picture. *(Changed by Revision 1, FR-052: the picture is an animated strip of frames.)*

## Draft script

The first version of the lines, for the user to edit. Facts in the lines (stage length, how Hard opens) are checked
against the game's rules when the plan is written.

| Step | Lit | Line |
|---|---|---|
| Welcome | nothing | "Hey there, hero! Welcome to Gem Survivor!" |
| Welcome | nothing | "I'm Pip. Let me show you around. It only takes a minute." |
| Welcome | nothing | "Out there, monsters swarm in. Survive, grab what they drop, and come back stronger." |
| Currencies | gold and diamond counts | "Up here is your treasure: gold and diamonds. You win both in battle and spend them on your gear." |
| Heroes | hero carousel | "These are your three heroes: the Warrior, the Archer and the Mage. Each one fights in its own way." |
| Heroes | hero carousel | "Every hero has its own level. Battles give XP, the bar fills, and the hero grows stronger." |
| Heroes | hero carousel | "The line with the lightning bolt is the hero's special skill. You'll see it in battle." |
| Heroes (pick) | hero carousel | "Now swipe and choose who fights first. You can switch between battles any time." Button: "Ready!" |
| Stage | stage card | "This is your stage. Survive the clock and beat its bosses to open the next stage." |
| Stage | stage card | "Normal comes first. Win it and Hard opens, with tougher monsters. Your best time shows here too." |
| Stage | stage card | "Later you can tap the card to go back to any stage you've opened." |
| Tabs | tab bar | "Down here are the Blacksmith, your Character, Skills and the Shop. We'll visit them later." |
| Start battle | START BATTLE | "Enough talk! Press START BATTLE and show me what you've got!" |
| Closing | nothing | "Welcome back! That was a real fight." |
| Closing | nothing | ~~"Everything is open now. Look around, and try on any gear you found in Character."~~ (replaced by Revision 1) |

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A new player who reads every line reaches the START BATTLE step in under 2 minutes from the guide's
  first appearance; a player who taps as fast as possible reaches it in under 20 seconds and in at most 30 taps.
- **SC-002**: With a brand-new account, the guide appears on the first lobby view 10 times out of 10; with an account
  whose tutorial is finished, it appears 0 times out of 10.
- **SC-003**: During the START BATTLE step, none of the lobby's other controls (5 tabs, account button, hero cards,
  stage card, 2 difficulty buttons) reacts to a tap; START BATTLE and Skip always do.
- **SC-004**: At no point of the tutorial is the player left with no working control: at every line either a tap moves
  on, or a visible button does.
- **SC-005**: On a 390 x 844 phone screen, at every step the lit thing is fully visible and not covered by the guide or
  its bubble, and no line needs scrolling.
- **SC-006**: Closing and reopening the game at any point of the tutorial brings the player back to the point this
  spec names (welcome, START BATTLE step, or closing lines) 100% of the time, on the same or another device.
- **SC-007**: Skipping takes 2 taps (Skip, Yes) from any line and leaves every lobby control working.
- **SC-008**: The lobby stays smooth while lines appear: no visible stutter on the user's iPhone during the tour.
- **SC-009**: *(Changed by Revision 1, FR-052: the bought art is in; it is a strip of animation frames.)* Swapping the
  stand-in for the bought art takes replacing the picture file and its source record, and nothing else. After Revision
  1, swapping the creature takes replacing the strip and its source record, plus the frame count, frame size and loop
  time in the guide's settings when those change.
- **SC-010**: All existing unit and end-to-end tests pass with the feature in place.

## Assumptions

- **Scope**: lobby only. In-battle tips and the Shop tour are later features (Revision 1 brought the Character, Skills
  and Blacksmith tours into this feature). Nothing in this slice pauses, changes or decorates a run.
- **No reward** for finishing the tutorial in this slice.
- **English only**, like the rest of the game. No sound or voice for the guide in this slice.
- **One picture** of the guide; *(Superseded by Revision 1, FR-052.)* it faces the bubble. Expressions and animation frames can come with the bought art in
  a later change.
- **Stand-in art**: *(Superseded by Revision 1, FR-052.)* the feature can be finished, tested and merged with the stand-in. The user chooses the CraftPix
  pack whenever they like; cutting the chosen art into the game is a small follow-up, not part of this feature's
  acceptance unless the pack is supplied before the play-test.
- **"Pip"** is a working name; the user may rename the guide at any time by editing the data file.
- **A replay is the whole tutorial again**, including the START BATTLE step with the other controls disabled. Skip is
  the way out for a player who only wanted to reread the tour.
- **Any ended run counts** as the first battle, however short.
- **Tour progress inside the tour is not remembered** line by line: a tour that was interrupted starts again from the
  welcome. It is short (SC-001), and this keeps the remembered progress to four points.
- **The sole player's data may be wiped** (project rule until beta), so no care is taken for old accounts beyond
  FR-037.
- **New accounts start on stage 1, Normal**; the tour explains the stage card as it shows for the selected stage,
  whatever it is.
- **Keyboard**: only Enter and Space are added. Escape does nothing new.
- **Dependencies**: the lobby of feature 042 (hero carousel, single stage card, tab bar), the Account screen of
  feature 006, and server-owned player state (feature 007, constitution Principle II) for the remembered progress.
