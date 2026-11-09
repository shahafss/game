# Feature Specification: Level-Up Card Look

**Feature Branch**: `030-levelup-card-look`

**Created**: 2026-11-08

**Status**: Approved (2026-11-08); Revision 1 (2026-11-09, from the user's T019 play-test) approved 2026-11-09 (picks: dark bronze plates, circling glint border, full word "Mega" badge); Revision 2 (2026-11-09, second play-test round: floating tooltip with 1 s auto-close, full-width name banner) as fix tasks; Revision 3 (2026-11-09, third round: tooltip under the tapped icon's row, fade-out on dismiss, no selected border) as fix tasks. Accepted by the user 2026-11-09 (T019 + T029 passed).

**Input**: User description: "Redesign the look of the in-run level-up cards (visuals and layout only). Design direction A, 'Plaque cards', picked by the user from three animated phone mockups: a title plate, an always-visible build strip (6 active and 6 passive slots), and 3 tall portrait cards side by side, each with a parchment name plate, the real skill icon in a rarity-coloured frame, a short level text and 5 diamond level pips. Includes the New tag, the pairing socket, the 'Mega needs …' lock line, the gold Mega card, the stone fallback card, the boss skill chest screen and the entry and pick animations. Inspired by Survivor.io's skill choice screen, but in the game's own stone, iron, parchment and gold style, and it must not look generic or AI-generated."

## Background

Feature 028 (in-run skills rework) changed what the level-up cards must show: 6 active skills, each paired with a passive; every skill levels 1 to 5; an active's level 5 is a Mega form with its own name (Blade Fury, Meteor Strike, Storm Star, Venom Bloom, Typhoon, Divine Halo) and needs its paired passive; 6 active and 6 passive slots; Recovery (heal) and Gold Purse fallback cards; and a boss skill chest that applies 3 upgrades at once. 028 only adapted the old cards to this data (5 pips, Mega names). The old cards show a plain coloured circle where the skill icon should be, use gradient pills, glows and emoji badges, and do not show the player's current build.

The user rejected an earlier mockup (row cards, a colour per card type, a build strip) mainly because it looked AI-generated and used rows. They then picked direction A from three new mockups based on their Survivor.io and Archero screenshots.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Pick a skill from clear, readable cards (Priority: P1)

When the hero levels up mid-run, the run pauses and the player sees a "Level up" title plate, their current build, and up to 3 tall cards side by side. On each card they can tell at a glance what the skill is (its real icon and name), whether it is new or an upgrade, which level it reaches, and what that level does. They tap anywhere on a card to take it, see a short pick animation, and the run resumes.

**Why this priority**: The level-up pick happens dozens of times per run. It is the core of this feature and delivers value on its own, even without the Mega, fallback or chest polish.

**Independent Test**: Start a run, reach a level-up with a mix of a new active, an active upgrade and a passive upgrade, and check that every card shows its icon, name, level text and pips, and that tapping a card applies it and resumes the run.

**Acceptance Scenarios**:

1. **Given** a level-up offer of 3 cards, **When** the cards appear, **Then** they stand side by side as tall portrait cards (never stacked rows) under a "Level up" title plate and a build strip, with a short "Choose Your Power" hint below.
2. **Given** a card for a skill the player does not own, **When** it is shown, **Then** it carries a small red "New" tag on its top corner, and its first level pip blinks.
3. **Given** a card that takes Fireball from level 3 to 4, **When** it is shown, **Then** its header reads "Fireball" (no level suffix), pips 1 to 3 are filled, pip 4 blinks and pip 5 is empty, and the body shows the level 4 text.
4. **Given** the cards are shown, **When** the player taps anywhere on one card, **Then** that card lifts and grows slightly with a gold ring, the other cards drop away and fade, the screen fades out, and that card's upgrade is applied exactly as today.
5. **Given** the player has tapped a card, **When** they tap again during the pick animation, **Then** nothing else is picked.

---

### User Story 2 - See my build and what pairs with what (Priority: P1)

While choosing, the player sees their current build in a strip under the title: 6 active slots, a divider, and 6 passive slots. Each owned skill shows its icon and level number. The slots of skills that appear in this offer are outlined in gold. On each card a small round socket on the icon's corner shows the skill it pairs with; the socket is gold when the player owns that paired skill and grey when not. An active whose next level is 4 and whose paired passive is not owned yet says "Mega needs <passive>".

**Why this priority**: Mega forms need their paired passive, so planning a build needs both the current build and the pairs in view. Without this the cards hide the most important decision in the 028 skill system.

**Independent Test**: With a known build (for example Twin Fang 4, Fireball 4, Golden Ward 3, Swift Feet 2, Might 1, Critical Eye 1), open level-ups and check the strip's icons, level numbers and gold outlines, the sockets' paired icons and colours, and the lock line.

**Acceptance Scenarios**:

1. **Given** the player owns 3 actives and 3 passives, **When** a level-up shows, **Then** the strip shows those 6 skills with their icons and levels in their slots, and the other 6 slots are empty.
2. **Given** an offer that includes Golden Ward and Might, which the player owns, **When** it shows, **Then** those two slots in the strip are outlined in gold and the others are not.
3. **Given** a Might card while the player owns Fireball, **When** it shows, **Then** the socket shows Fireball's icon with a gold ring, and its accessible name reads "Pairs with Fireball".
4. **Given** a Shuriken card (new) while the player does not own Critical Eye, **When** it shows, **Then** the socket shows Critical Eye's icon with a grey ring.
5. **Given** a Golden Ward card that takes it to level 4 while Vitality is not owned, **When** it shows, **Then** the card shows the line "Mega needs Vitality" with a lock mark.
6. **Given** a Focus card (Focus pairs with no active), **When** it shows, **Then** it has no socket.
7. **Given** an active at level 5, **When** the strip shows it, **Then** its slot is marked as Mega (gold frame, Mega icon).

---

### User Story 3 - A Mega card that feels special (Priority: P2)

When an offer includes an active's level 5, its card is plainly different from the others: the header plate turns gold and shows the Mega name with a sub-line "<active> evolves", the card border is gold, the icon frame is larger and gold and shows the Mega art, and a slow light sweep passes across the card.

**Why this priority**: The Mega is the payoff of a whole build. It must stand out, but the normal pick works without this polish.

**Independent Test**: Reach Twin Fang level 4 with Swift Feet owned, level up until Blade Fury is offered, and check the Mega card's look against the other cards.

**Acceptance Scenarios**:

1. **Given** an offer with Twin Fang level 5, **When** it shows, **Then** the card's header reads "Blade Fury" with the sub-line "Twin Fang evolves" on a gold plate, the border and icon frame are gold, the icon is the Blade Fury art, and all 5 pips are lit with the fifth blinking.
2. **Given** a Mega card, **When** it is on screen, **Then** a soft light band sweeps across it every few seconds without moving the layout.
3. **Given** a Mega card, **When** its description shows, **Then** it does not repeat the Mega name as a prefix (the header already names it).

---

### User Story 4 - Fallback reward cards (Priority: P2)

When nothing else can be offered, the player gets Recovery (heal) and Gold Purse cards. They use the same card shape with a stone-coloured header, their own icon, their text, no level pips, and a footer that reads "Reward".

**Why this priority**: Fallbacks appear late in a full build. They must read as rewards rather than as broken skill cards.

**Independent Test**: Fill all slots to level 5 (or use dev tools) so an offer holds only fallback cards, and check their look and that picking one applies the heal or gold as today.

**Acceptance Scenarios**:

1. **Given** an offer of Recovery and Gold Purse, **When** it shows, **Then** both cards have a stone header, their own icon and text, no pips, a "Reward" footer, and no "New" tag or socket.
2. **Given** an offer of 1 or 2 cards, **When** it shows, **Then** those cards are centred with the same card size as in a 3-card offer.
3. **Given** an offer with two Recovery cards, **When** the player taps the second one, **Then** only that card plays the pick animation.

---

### User Story 5 - Boss skill chest screen (Priority: P2)

When a boss skill chest opens (at 05:00 and 10:00), the run pauses and a "Skill chest" screen shows the upgrades the chest already applied, as the same cards (not tappable). The cards rise in, then each card's newly gained pip pops in turn. One Continue button closes the screen and resumes the run.

**Why this priority**: The chest is a highlight moment twice per run, and today it reuses the old card look.

**Independent Test**: Reach the 05:00 boss and open its chest, then check the title, the build strip (showing levels after the upgrades), the cards, the pip pop and that Continue resumes the run.

**Acceptance Scenarios**:

1. **Given** a chest that upgraded Fireball to level 5, Might to 2 and Golden Ward to 4, **When** the screen shows, **Then** it shows a "Skill chest" title plate, the build strip with the new levels, a Meteor Strike Mega card and two normal cards, and a Continue button.
2. **Given** the chest cards have risen in, **When** the pops play, **Then** each card's new pip pops one card after another (left to right) instead of blinking.
3. **Given** the chest screen, **When** the player taps a card, **Then** nothing happens; **When** they tap Continue, **Then** the screen animates out and the run resumes as today.

---

### User Story 6 - Skills acquired as icons on the Pause and Run in Progress screens (Priority: P2, Revision 1)

The Pause screen and the "Run in Progress" screen (shown in the lobby when a saved run can be resumed) list the skills the player has in this run. Today both show every skill as a long text row with its full description, and a skill that reached its Mega form still shows as its base skill. Instead, each screen shows a compact row of small skill icons, the same painted icons as the level-up cards, each with its level. A Mega shows its Mega icon in a gold frame. Tapping (or clicking) an icon opens a small tooltip with the skill's name, its level and its description; tapping it again or anywhere else closes it.

**Why this priority**: The user's play-test found the text lists too long and the Megas missing. The level-up screens work without this, but the pause and resume screens must show the real build.

**Independent Test**: Reach a Mega (for example Twin Fang 5 with Swift Feet) plus a few other skills, open the Pause screen, check the icons, levels and Mega look, and tap icons to read their tooltips. Then leave the run (close the tab), reopen the lobby, and check the same icons on the Run in Progress screen.

**Acceptance Scenarios**:

1. **Given** a run with Twin Fang 5, Fireball 2, Swift Feet 1 and Might 3, **When** the player opens the Pause screen, **Then** "Skills Acquired" shows 4 small icons (actives first, then passives, each in the order they were taken): the Blade Fury icon in a gold frame with the badge "Mega", Fireball with level 2, Swift Feet with level 1 and Might with level 3, and no description text is visible.
2. **Given** that Pause screen, **When** the player taps the Blade Fury icon, **Then** a tooltip floats over the content just below the icons (nothing else moves) and closes by itself after 1 second; while open it shows "Blade Fury", "Mega" and the Mega's text (without the "MEGA Blade Fury:" prefix); **When** they tap the Might icon, **Then** the tooltip moves to Might ("Might", "Level 3", its description); **When** they tap the Might icon again or anywhere outside the icons, **Then** the tooltip closes.
3. **Given** a desktop browser, **When** the player clicks an icon, **Then** the same tooltip opens; it does not depend on hovering.
4. **Given** a boss skill chest raised Fireball from 4 to 5, **When** the player next opens the Pause screen, **Then** Fireball shows as Meteor Strike (Mega icon, gold frame).
5. **Given** a saved run whose upgrades hold Twin Fang 5 times and Swift Feet once, **When** the lobby shows the Run in Progress screen, **Then** its "Skills Acquired" shows the Blade Fury Mega icon and Swift Feet level 1, with the same tooltips.
6. **Given** a run with no skills yet, **When** the Pause screen opens, **Then** it keeps its "No skills yet" line; the Run in Progress screen hides the section as today.

### Edge Cases

- **Short offers**: an offer can hold 1, 2 or 3 cards (and can repeat a fallback card); cards keep one size and are centred as a group.
- **Long names and texts**: the longest names (Wind Boomerang, Deadly Strikes, Meteor Strike) and the longest level texts (the Mega texts, such as Venom Bloom's) fit on a 360 px wide phone without clipping; the header may wrap to 2 lines, and all cards in a row share one height.
- **Full build**: with all 12 slots filled, the strip still fits on one line on a 360 px wide phone.
- **Resumed run**: after a run is resumed (restored skills), the strip shows the restored build at the next level-up.
- **New offer while visible**: if a newer offer arrives while the cards are shown or entering, the screen shows the newer offer and replays the entry, as today.
- **Taps during the entry flash**: a tap during the existing 250 ms XP flash before the cards appear cannot pick a card, as today.
- **Wide screens**: on a desktop or landscape screen the cards keep their portrait shape and sit centred; the layout does not stretch the cards into rows.
- **Reduced motion**: when the device asks for reduced motion, the entry, pick, pop and sweep animations shorten to plain fades.
- **Mega in the chest**: a Mega upgraded by the chest uses the Mega card look and pops its fifth pip.
- **Twelve acquired skills** (Revision 1): on a 360 px wide phone the icon row of the Pause and Run in Progress screens may wrap to a second line; it never scrolls sideways, and each icon stays a comfortable tap target.
- **Tooltip near the screen edge** (Revision 1): the tooltip is never cut off by the screen or the panel edge on a 360 px wide phone, whichever icon is tapped.
- **Old or unknown keys in a saved run** (Revision 1): a key that is no skill (an old key or a fallback reward) shows no icon, as today; a key repeated more than 5 times counts as level 5.

## Requirements *(mandatory)*

### Functional Requirements

**Layout**

- **FR-001**: The level-up screen MUST show, top to bottom: a title plate ("Level up"), the build strip, the offered cards side by side as tall portrait cards, and a short hint ("Choose Your Power"; user, 2026-11-08: keep today's wording). Cards MUST NOT be laid out as stacked rows at any screen size.
- **FR-002**: The boss chest screen MUST use the same layout with the title "Skill chest", the build strip, the applied upgrade cards, and a Continue button in place of the hint.
- **FR-003**: On a 360 × 640 px phone screen in portrait, the title, the build strip, 3 cards and the hint or Continue button MUST fit on screen without scrolling.

**Build strip**

- **FR-004**: The build strip MUST show 6 active slots, a divider, and 6 passive slots. Each owned skill MUST show its icon and its current level number, in the order the player got it; empty slots MUST be blank.
- **FR-005**: The slots of skills that appear in the current offer (or chest) MUST be outlined in gold; other slots MUST NOT.
- **FR-006**: An active at level 5 MUST show in its slot as a Mega (gold frame and Mega icon).
- **FR-007**: On the chest screen, the strip MUST show the levels after the chest's upgrades.

**Card**

- **FR-008**: Every card MUST have a chunky flat frame with a dark outline, a dark bronze header plate with the skill's base name in gold (no "Lv." suffix; Revision 1, FR-027: no longer parchment) that spans the card's full width flush with its top edge, like a banner (Revision 2), the skill's real icon in a square frame in the skill's rarity colour, the level's text, and a footer.
- **FR-009**: Active and passive cards MUST show 5 diamond pips in the footer: pips below the offered level filled, the offered level's pip blinking, and the rest empty.
- **FR-010**: A card for a skill the player does not own MUST show a small red "New" tag on its top corner. (Revision 2: with the name banner flush at the card's top, the tag sits on the top-left corner of the icon frame, opposite the pair socket, so it never covers the name.)
- **FR-011**: An active or passive card whose skill has a pair MUST show a round socket on the icon's corner with the paired skill's icon: a gold ring when the player owns the paired skill, a grey ring when not. The socket shows no visible "Pairs with" text (user, 2026-11-08: the small paired-skill icon replaces it); it MUST have the accessible name "Pairs with <paired skill>" for screen readers and tests. A skill without a pair (Focus) and fallback cards MUST NOT show a socket.
- **FR-012**: An active card that offers level 4 while its paired passive is not owned MUST show the line "Mega needs <passive>" with a lock mark.
- **FR-013**: The whole card MUST be the tap target, with no small buttons inside it. On a 360 px wide phone each card MUST be at least 96 px wide and 200 px tall. Hover (mouse only) MAY lift the card slightly; the lift and its return MUST ease over about 150 ms rather than jump (Revision 1); no information may depend on hover.

**Mega card**

- **FR-014**: A Mega card (an active's level 5) MUST show a gold header plate with the Mega name and the sub-line "<active> evolves", a gold card border, a larger gold icon frame with the Mega art, all 5 pips lit (the fifth blinking), and a slow light band that sweeps across the card every few seconds.
- **FR-015**: A Mega card's text MUST NOT repeat the "MEGA <name>:" prefix that the level text carries today.

**Fallback card**

- **FR-016**: A fallback card (Recovery, Gold Purse) MUST show a stone-coloured header plate, its own icon, its text, no pips, no "New" tag, no socket, and a footer reading "Reward".

**Boss chest**

- **FR-017**: Chest cards MUST NOT be tappable. After the cards rise in, each card's newly gained pip MUST pop (a short scale-up) one card after another, left to right; chest cards show no blinking pip.
- **FR-018**: Continue MUST close the chest screen with an exit animation and resume the run as today.

**Motion**

- **FR-019**: Entry: after the existing 250 ms XP flash, the title plate and strip MUST fade in, and the cards MUST rise from below with a small bounce, staggered by about 90 ms. The entry MUST finish within 700 ms of the cards first appearing.
- **FR-020**: Pick: the first tap MUST lock the choice; the picked card lifts and scales slightly with a gold ring, the others drop and fade, and the screen fades out. The run MUST stay paused until the pick animation ends, and MUST resume within 700 ms of the tap, applying the picked card exactly as today.
- **FR-021**: All animations MUST move or fade elements only (no layout changes per frame), MUST be GPU-composited, and MUST NOT run per-frame script work. With reduced motion requested, they MUST shorten to plain fades.

**Look and art**

- **FR-022**: The screen MUST use the game's stone, iron, bronze and gold palette (parchment stays for light text on dark plates only, Revision 1), and MUST NOT use gradient pill badges, glow effects on every element, emoji, or small letter-spaced all-caps labels. Text MUST be at least 11 px.
- **FR-023**: Every card and strip slot MUST show a real painted icon: the 6 actives, their 6 Mega forms, the 7 passives, and the 2 fallback rewards (21 icons). The icons come from the CraftPix icon packs the user picked (see "Card icons" below), not from the in-battle effect sprites. They MUST be stored in a separate card icon sheet (about 75 KB), loaded only by the level-up and chest screens and (Revision 1) the Skills Acquired icons of the Pause and Run in Progress screens; the in-battle skills atlas MUST NOT grow.

**Revision 1 (2026-11-09, from the user's T019 play-test)**

- **FR-026**: The title plate of the level-up screen ("Level up") and of the chest screen ("Skill chest") MUST have an animated border: a bright gold glint that travels around the plate's frame about every 4 seconds, over a dimmer gold frame. It MUST follow FR-021 (it moves or fades elements only, GPU-composited, no per-frame script); with reduced motion requested, the border MUST stay still (plain gold frame). It MUST NOT change the plate's size or the layout.
- **FR-027**: The title plate and the normal skill cards' name plates MUST NOT use the off-white parchment background. They MUST use a dark bronze plate with gold text and a dark outline, chosen to fit the stone, iron and gold palette. The Mega plate stays bright gold (so it stands out more against the dark plates), and the fallback plate stays stone.
- **FR-028**: The "Skills Acquired" section of the Pause screen and of the Run in Progress screen MUST show one small square icon per acquired skill (the card icons of FR-023), with no visible description: actives first, then passives, each group in the order the skills were first taken. Each icon MUST show its level number and sit in a frame of the skill's rarity colour. The icons MAY wrap to more lines; each MUST be at least 44 × 44 px as a tap target.
- **FR-029**: An active at level 5 MUST show in that section as its Mega: the Mega icon, a gold frame, and the word "Mega" in place of the level number (user's pick at the Phase B gate, 2026-11-09, over a small "M" mark); the word also appears in its tooltip and its accessible name. This MUST hold whether the level came from a level-up pick, a boss skill chest, or a restored saved run.
- **FR-030**: Tapping or clicking an icon MUST open one tooltip for it, placed next to the icons and fully on screen, floating directly under the tapped icon's row, over whatever is below it (later icon rows included; Revision 3, user 2026-11-09), so that opening or closing it never changes the screen's height or moves other content (Revision 2), closing by itself 1 second after it opened (moving it to another icon restarts the second; Revision 2), and fading out briefly when it closes for any reason (Revision 3). The tapped icon shows no selected border; the tooltip alone marks it (Revision 3), holding the skill's name (the Mega name for a Mega), its level ("Level N" or "Mega") and its description (for a Mega: the Mega's own text without the "MEGA <name>:" prefix; otherwise the skill's general description). Tapping another icon MUST move the tooltip to that icon (a tap on an icon the tooltip covers lands on the tooltip and closes it; Revision 3); tapping the same icon again, tapping anywhere else on the screen, or pressing Escape MUST close it. Only one tooltip is open at a time. The tooltip MUST work the same by tap on touch screens and by click with a mouse, and MUST NOT depend on hover.
- **FR-031**: Each icon MUST be a button with an accessible name ("<name>, level N" or "<Mega name>, Mega") that tells whether its tooltip is open.
- **FR-032**: The level of each skill in that section MUST be the number of times the skill was taken (picks and chest upgrades), capped at 5; keys that are not skills (old keys, fallback rewards) MUST be skipped, as today. The Pause screen MUST follow the live run (and a resumed run's restored skills); the Run in Progress screen MUST read the saved run.
- **FR-033**: The rest of the Pause and Run in Progress screens (title, stats, items, materials, buttons) MUST NOT change in this feature.

### Card icons

User's picks, 2026-11-08. All packs are CraftPix (licence https://craftpix.net/file-licenses/), read from the packs folder outside the repo.

| Skill | Kind | Pack | File |
|---|---|---|---|
| Twin Fang | Active | 213946 (100 RPG skill icons) | `skill 68.png` |
| Fireball | Active | 550412 (100 skill game icons) | `skill 75.png` |
| Shuriken | Active | 213946 | `skill 57.png` |
| Toxic Pool | Active | 473782 (50 RPG debuff skill icons) | `32.png` |
| Wind Boomerang | Active | 213946 | `skill 75.png` |
| Golden Ward | Active | 390906 (RPG priest skill icons) | `13.png` |
| Blade Fury | Mega | 213946 | `skill 39.png` |
| Meteor Strike | Mega | 213946 | `skill 17.png` |
| Storm Star | Mega | 213946 | `skill 38.png` |
| Venom Bloom | Mega | 213946 | `skill 63.png` |
| Typhoon | Mega | 213946 | `skill 8.png` |
| Divine Halo | Mega | 844646 (RPG buff skill icons) | `21.png` |
| Might | Passive | 550412 | `skill 64.png` |
| Haste | Passive | 213946 | `skill 7.png` |
| Swift Feet | Passive | 844646 | `27.png` |
| Vitality | Passive | 844646 | `8.png` |
| Critical Eye | Passive | 550412 | `skill 86.png` |
| Deadly Strikes | Passive | 844646 | `2.png` |
| Focus | Passive | 844646 | `15.png` |
| Recovery | Fallback | 213946 | `skill 30.png` |
| Gold Purse | Fallback | 606038 (100 RPG game icons) | `background/4.png` |

**Unchanged behaviour**

- **FR-024**: The feature MUST NOT change which cards are offered, what a pick does, the chest's upgrades, the pause and resume, or the 250 ms flash. It changes looks, layout and timing of the animation only.
- **FR-025**: The test hooks the automated tests use MUST keep working: the modal, card, chest card and Continue identifiers, the pip identifier with its filled state, and the pairing identifier (which, under FR-011, now also appears on active cards). The Run in Progress screen's skill chip, title and description hooks are replaced by the icon and tooltip hooks of FR-028–FR-031 (Revision 1); only unit tests use them.

### Key Entities

- **Offer card**: one choice on the level-up screen or one applied chest upgrade: its skill, kind (active, passive or fallback), rarity, the level it brings the skill to, whether it is a Mega, its text, and its paired skill if any.
- **Run build**: the player's owned actives and passives in this run, each with its level, in the order the player got them; up to 6 of each.
- **Skill icon**: the picture for an active, its Mega form, a passive, or a fallback reward.
- **Acquired skill** (Revision 1): one skill the player has in the run, as shown on the Pause and Run in Progress screens: its skill, kind, level (1 to 5), whether it is a Mega, its icon, name and description.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For every skill at every level, plus every fallback, the card's header and text are fully readable (not clipped or overflowing) on a 360 px wide phone, and the whole screen needs no scrolling.
- **SC-002**: The cards are interactive within 250 ms + 700 ms of a level-up, and the run resumes within 700 ms of a pick.
- **SC-003**: The screen's animations show no visible stutter on the user's iPhone (the device used to profile features 027 and 029).
- **SC-004**: The in-battle skills atlas does not grow (it stays at or below its 524,288-byte budget), and the card icon sheet stays at or below 100 KB.
- **SC-005**: In the user's play-test, the user can tell a new skill, an upgrade, a Mega and a fallback apart at a glance, and accepts the look as fitting the game rather than generic.
- **SC-006**: The project verification (lint, build, unit tests) and the end-to-end tests pass, with only the tests that check the old look updated.
- **SC-007** (Revision 1): In the user's re-test, the Pause and Run in Progress screens show every acquired skill, including Megas, as icons whose tooltips open by tap on the iPhone and by click on desktop; the hover lift eases; the title border animates; and the user accepts the new plate colour.

## Assumptions

- The data on each card (skill, level, Mega, rarity, text, pair) already comes with the offer from feature 028. The run build (owned skills and levels) is not part of today's offer or chest event and will be added to what the screen receives, without changing game rules.
- Strip order follows the order skills were taken; a resumed run uses the order of its restored skill list.
- Card and strip icons are painted square skill icons (CraftPix skill icon packs), separate from the in-battle effect sprites; they fill the icon frame edge to edge.
- The pairing lock line appears only on the level 4 card, because that is the last pick before the Mega.
- The card header shows the base name; the level is read from the pips (the old "Lv.N" title suffix is dropped on the cards).
- A 1- or 2-card offer keeps the 3-card card size.
- The old "Tap to select" call-to-action, rarity word badges and emoji banners are removed.
- Out of scope: a reroll/refresh button, new skills, changed offer rules, and sound effects. (Revision 1 brings the Pause and Run in Progress screens' skill lists into scope, FR-028–FR-033; the rest of those screens, such as their emoji buttons and gradient Resume button, stays as it is.)
- Revision 1: the Run in Progress screen shows the saved run as the server last stored it; a pick made after the last save may be missing there (existing save timing, not changed by this feature).
- Revision 1: at the Phase B gate (2026-11-09) the user picked the dark bronze plates (over iron and weathered stone), the circling-glint border (over an edge sweep and a breathing frame), and the full word "Mega" on Mega icons (over an "M" mark).
