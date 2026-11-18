# Feature Specification: Loot

**Feature Branch**: `037-loot`

**Created**: 2026-11-16

**Status**: Approved 2026-11-17 (revised 2026-11-17 after the user's review: chest loot counts on pickup; gold and diamond piles added). Revision 2 (2026-11-17, user play test): kill gold drops as coins on the ground (User Story 4); a DEV "Spawn chest" button.

**Input**: User description: "Feature 037 'Loot': align the browser game with Unity decision #8 (docs/unity-rewrite/inventory/00-index.md item 8; 04-loot-items oddity #1 and edge cases; 10-performance-limits behaviour 30). Fix both parts: (a) what the player owns and what the game shows must match; (b) a drop is never lost, even when the ground is full. Kill drops stay class-blind and hard mode keeps its lower gear rate (decision #9). Data may be wiped." User revision 2026-11-17: "when the hero touches [a chest] it opens and the gear is dropped on the ground and not automatically picked. Only when the hero walks on to the dropped gear it gets picked up and shown on the pause/end of round modals. Gold and diamonds should also be dropped on the ground and picked up by the hero when he touches them, just like the gear pickup behaviour." Gold art: CraftPix 100 RPG game icons, `PNG/without background/4.png`; diamond art: CraftPix RPG gems icons, `PNG/3.png`. A full chest pool (20) is not handled (user, 2026-11-17). Revision 2 (user, 2026-11-17, after the play test): "coins should behave exactly as gear drops ... coins should be dropped from regular enemies"; answers: some kills drop bigger piles (about 1 kill in 10, total gold unchanged); coins have their own limit, and when it is full the gold goes straight to the counter with no pickup line; "the coins should be dropped on the ground for 1 second, then pulled to the hero automatically"; add a DEV "Spawn chest" button.

## Context

The Unity rewrite plan decided to fix how loot is recorded (inventory decision #8; `04-loot-items.md` oddity #1 and
edge cases; `10-performance-limits.md` behaviour 30). The browser game gets the same rules so the two versions match.
This is the sixth of eight alignment features (032 to 039).

Today, from the player's side:

- **Chest loot you own but never picked up.** When the hero walks onto a boss or mini-boss chest, it opens and its gear,
  stones and scrolls fly out onto the ground. At that same moment the server already gives the player everything in the
  chest: the gear, the stones and scrolls, the gold and the diamonds. The run's loot list (pause menu, Resume dialog)
  adds the gold, diamonds, stones and scrolls at once, but each gear piece only when the hero walks over it. So if the
  hero dies next to an unpicked Rare helmet, the pause menu never showed it, yet it is in the inventory after the run
  (04 oddity #1). The stones and scrolls on the ground are only a picture: walking over them changes nothing.
- **Gold and diamonds from a chest never touch the ground.** They are counted the moment the chest opens.
- **Kill drops lost on a crowded ground.** At most 60 drops can lie on the ground. When all 60 places are taken, a kill
  that rolls a gear piece, an Enhancement Stone, a Purity Stone or a scroll shows nothing, and the drop is gone for good:
  its number in the run's drop count is used up, so it can never be claimed (04 edge cases, 10 behaviour 30).

The decision (2026-11-10) says what the player owns and what the game shows must match, and a drop is never lost. The
user chose how (2026-11-17): **chest loot is the player's only once the hero picks it up**, like kill drops. The server
stops granting a whole chest when it opens and grants each piece when it is picked up. Chest gold and diamonds become
piles on the ground that the hero picks up the same way.

This changes the Unity plan too: architecture section 4.6 planned the opposite (everything counted when the chest
opens). Decision #8 in the inventory index gets a revision note, and the architecture is updated to match.

Kept on purpose (decision #9): kill drops still ignore the hero's class (so the player can farm gear for other heroes),
and hard mode keeps its lower gear rate per kill.

Not handled (user, 2026-11-17): a full chest pool. A run has 3 boss chests and about 10 (stage 1) to 14 (stage 50)
mini-boss chests, so 20 unopened chests at once cannot happen in play.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Chest loot counts only when picked up (Priority: P1)

The hero kills boss 1 and walks onto its chest. The chest opens and spills a Rare helmet, an Epic ring, a scroll, a
pile of gold coins and a pink diamond around it. Nothing is counted yet: the pause menu's loot list is unchanged. The
hero walks over the helmet, the coins and the diamond; each one flies in, flashes and is added to the list. The hero
then dies before reaching the ring and the scroll. The result screen and the inventory show the helmet, the gold and
the diamond, but not the ring or the scroll.

**Why this priority**: This is the behaviour the user wants for every chest, and it makes the run's lists, the result
screen and the inventory agree in normal play.

**Independent Test**: In a dev run, spawn a boss chest, open it, pause: the list has not changed. Pick up some pieces,
pause again: exactly those pieces are listed. Die: the result screen and the inventory hold exactly the picked pieces.

**Acceptance Scenarios**:

1. **Given** a closed chest, **When** the hero opens it, **Then** its gear, stones, scrolls, gold and diamonds all land
   on the ground around it, and the run's loot list, gold and diamonds do not change.
2. **Given** chest loot on the ground, **When** the hero picks up one piece, **Then** only that piece is added to the
   loot list (gold and diamonds to their totals) and it is sent to the server like any picked-up drop.
3. **Given** chest loot on the ground, **When** the hero dies or the player surrenders, **Then** the pieces never
   picked up are not owned: the result screen, the inventory and the run's list agree.
4. **Given** chest loot on the ground, **When** the player reloads and resumes, **Then** the unpicked pieces are back on
   the ground and can still be picked up; the picked ones are in the list and not on the ground.
5. **Given** the last boss is killed with chest loot still on the ground, **When** the victory collection pulls
   everything in (or credits the rest at its 2.5 s limit), **Then** every remaining piece, gold and diamonds included,
   is counted exactly once.

---

### User Story 2 - Gold and diamond piles (Priority: P1)

A chest's gold lands as one pile of gold coins and its diamonds (when it has any) as one pink diamond. They look like the
other ground loot: they bob, glow, are pulled in by the pickup radius and flash when collected. Picking up the pile adds
its whole amount; a mouse click shows its name and amount ("Gold ×184", "Diamonds ×3").

**Why this priority**: Part of the user's requested behaviour; without it chest gold and diamonds would still be
counted at the opening.

**Independent Test**: In a dev run, open a boss chest: a gold pile (and a diamond when the chest has diamonds) lies on
the ground; the run's gold and diamond totals rise by the chest's amounts only when they are picked up.

**Acceptance Scenarios**:

1. **Given** a chest with gold and diamonds, **When** it opens, **Then** one gold pile and one diamond spill out, each
   carrying the chest's full amount, using the user's gold-coins and pink-diamond art.
2. **Given** a mini chest with no diamonds, **When** it opens, **Then** only a gold pile spills.
3. **Given** a gold pile, **When** the hero picks it up, **Then** the run's gold rises by the pile's amount, with the
   gold bonus applied exactly as it is today.

---

### User Story 3 - No drop is ever lost (Priority: P1)

Deep into a long run, 60 drops already lie uncollected around the map. The hero kills a grunt that rolls a Rare helmet.
Instead of nothing happening, the helmet goes straight into the bag: a short line such as "+ Plate Helm +3" (in the rarity's colour) appears near the top of the screen for a moment, the pause list shows the helmet, and after the run it is in the inventory.
The same happens for an Enhancement Stone, a Purity Stone or a scroll ("+ Enhancement Stone", "+ Medium Upgrade Scroll"),
and for any chest piece, gold pile or diamond that has no room on the ground ("+ 184 Gold").

**Why this priority**: A lost drop is lost loot; the decision says this must never happen. The ground fills only in long
or crowded runs, but those are the runs with the most loot.

**Independent Test**: In a dev run, fill the ground with 60 drops, then kill enemies until one rolls a drop, and open a
chest: the pickup lines show, the pause list gains the drops, and after the run the inventory has them.

**Acceptance Scenarios**:

1. **Given** 60 drops on the ground, **When** a kill rolls a gear piece, stone, Purity Stone or scroll, **Then** it is
   added to the run's loot list at once, sent to the server like a picked-up drop, and a pickup line names it.
2. **Given** 60 drops on the ground, **When** a chest opens, **Then** every piece that has no room is credited at once
   with a pickup line; the pieces that fit lie on the ground as in Story 1.
3. **Given** a full ground, **When** several drops arrive in one moment, **Then** every one is credited and none is
   skipped.
4. **Given** fewer than 60 drops on the ground, **When** a kill rolls a drop, **Then** it lies on the ground as today
   and no pickup line shows.

---

### User Story 4 - Kill gold drops as coins (Priority: P1)

The hero mows through a wave of grunts. Every so often a killed enemy drops a small pile of gold coins where it fell.
The pile rests on the ground for 1 second, then flies to the hero wherever the hero is, and the gold counter goes up
when it arrives. Over a whole run the hero earns the same gold from kills as before; it just arrives in piles.

**Why this priority**: The user's play test (2026-11-17): coins must drop from regular enemies like gear does.

**Independent Test**: In a dev run, kill grunts: every tenth gold-giving kill drops a coin pile; the gold
counter does not move at the kill, and rises by the pile's amount when the pile reaches the hero about a second later.

**Acceptance Scenarios**:

1. **Given** the hero kills gold-giving enemies, **When** the tenth gold-giving kill since the last pile happens,
   **Then** a coin pile holding the gold of those ten kills lands where that enemy died.
2. **Given** a coin pile on the ground, **When** 1 second has passed, **Then** it flies to the hero from wherever it
   is, and the gold counter rises by its amount when it arrives.
3. **Given** a boss is killed, **When** it dies, **Then** it drops a coin pile with its own gold and the gold of the
   kills since the last pile.
4. **Given** many coins on the ground at once, **When** the coin limit is reached, **Then** a new pile's gold goes
   straight to the counter, with no pickup line.
5. **Given** coins on the ground or flying, **When** the hero dies or the player surrenders, **Then** that gold and
   the gold of kills since the last pile is not counted; gold already collected is.
6. **Given** the last boss is killed, **When** the victory collection runs, **Then** every coin on the ground and the
   gold of kills since the last pile are counted.

---

### Edge Cases

- **Hero dies with chest loot on the ground:** the unpicked pieces are lost, like unpicked kill drops today. This is the
  intended behaviour (user, 2026-11-17).
- **Two chests open close together:** each piece belongs to its own chest; picking pieces up in any order counts each
  once.
- **A piece is picked up twice** (for example a resend after a lost connection): the server grants it once.
- **Offline pickups:** a picked-up chest piece is sent later like any other drop, within the existing 24 h window.
- **Victory collection:** chest piles and pieces are pulled in with everything else; at the 2.5 s limit the rest is
  credited in one report, as kill drops are today.
- **Claim order and random draws:** a full-ground kill drop uses the same drop number it would have used on the ground;
  what a chest holds is rolled exactly as today. Only when it is counted changes.
- **Many pickup lines at once:** the lines stack up to a small number and the oldest gives way; every drop is still
  credited even when its line is not shown.
- **Dev hooks** (spawn the next regular drop, stone or scroll; spawn a chest): follow the same rules as real kills and
  chests.
- **Debug drops and the loot showcase:** unchanged.
- **Kill coins and a reload:** a saved run counts the coins still on the ground or flying, and the gold of kills since
  the last pile, as collected, so a reload never loses kill gold (they would have reached the hero within about two
  seconds anyway).
- **Splitter copies and swarmers:** a splitter's copies carry its gold as today, and each copy's kill counts toward the
  next pile; swarmers give no gold, drop no coins and do not count.
- **Gold Purse fallback card:** its gold still goes straight to the counter, with no coin.
- **Mini-bosses:** a mini-boss kill counts like a regular gold-giving kill (its gold waits for the next pile); only the
  three bosses always drop a pile.

## Requirements *(mandatory)*

### Functional Requirements

**Chest loot on pickup (part a)**

- **FR-001**: Opening a chest MUST NOT add anything to the run's loot list, gold or diamonds, and MUST NOT make the
  server grant anything.
- **FR-002**: Opening a chest MUST spill all its contents onto the ground: each gear piece, each stone or scroll unit,
  one gold pile with the chest's gold, and one diamond with the chest's diamonds (none when the chest has 0 diamonds).
- **FR-003**: Picking up a chest piece MUST add exactly that piece to the run's loot list (gold and diamonds to their
  totals) and MUST make the server grant exactly that piece, at most once.
- **FR-004**: A chest piece never picked up by the end of the run (death or surrender) MUST NOT be owned.
- **FR-005**: The victory collection MUST pull in and credit chest pieces like any other ground drop, each exactly once.
- **FR-006**: A saved run MUST keep unpicked chest pieces on the ground (with their amounts for gold and diamonds), so a
  resumed run can still pick them up and never counts one twice.
- **FR-007**: The server MUST grant chest contents piece by piece on pickup, re-deriving each piece from the run's seed
  as it does today for a whole chest, and MUST refuse a piece the chest does not hold.
- **FR-008**: Chest gold MUST keep today's amount, with the hero's gold bonus applied as today.

**Gold and diamond piles**

- **FR-009**: A gold pile MUST use the user's gold-coins art (CraftPix 100 RPG game icons, `4.png`) and a diamond the
  user's pink-diamond art (CraftPix RPG gems icons, `3.png`), at the size of other ground loot.
- **FR-010**: Gold piles and diamonds MUST behave like other ground drops: bob, glow (gold and pink), magnet pull inside
  the pickup radius, pickup flash, mouse-click name tooltip showing the amount.

**Drops are never lost (part b)**

- **FR-011**: When a kill rolls a gear piece, Enhancement Stone, Purity Stone or scroll and the ground already holds the
  maximum number of drops (60), the drop MUST be credited at once: added to the run's loot list and claimed with the
  drop number it would have had on the ground.
- **FR-012**: When a chest opens on a full ground, every piece without room MUST be credited at once the same way.
- **FR-013**: A credited drop MUST keep its content (the same gear piece, scroll rank or amount the server grants).
- **FR-014**: The random draws of a run (which drops roll, their content, their numbers, what each chest holds) MUST be
  the same as before this feature.

**Pickup line**

- **FR-015**: Each drop credited without lying on the ground MUST show a short pickup line in the run screen naming it:
  the same name the ground label shows, prefixed with "+ ": the item's display name with " +N" when its level is above 0,
  in its rarity colour ("+ Plate Helm +3"); the material's name ("+ Medium Upgrade Scroll"); or the amount ("+ 184 Gold",
  "+ 3 Diamonds").
- **FR-016**: A pickup line MUST fade out by itself after about 2 seconds, MUST NOT block touch or the joystick, and at
  most 4 lines show at once (the oldest gives way). Lines MUST close when the run ends.

**Unchanged**

- **FR-017**: Kill drops MUST keep ignoring the hero's class, and hard mode MUST keep its lower gear rate (decision #9).
- **FR-018**: *(Replaced by Revision 2, see FR-021 to FR-027.)* Each kill MUST still earn today's gold amount (time
  scale and gold bonus as today); only how it reaches the counter changes.
- **FR-019**: Kill drops that fit on the ground MUST behave exactly as today.
- **FR-020**: The feature MUST add an entry for 037 to `docs/unity-rewrite/inventory/12-changes-since-inventory.md`,
  add a revision note to decision #8 in the inventory index, update architecture section 4.6 and its pool table to the
  pickup rule, and note the changed behaviours in the area files it affects.

- **FR-020a**: The docs entry (FR-020) MUST also cover kill coins (User Story 4).

**Kill coins (Revision 2)**

- **FR-021**: Every gold-giving kill MUST add its gold to the run's unpiled kill gold instead of the counter. On every
  tenth gold-giving kill since the last pile, and on every boss kill, a coin pile holding all the unpiled kill gold MUST
  drop where the enemy died. No random draw is used, so the run's random draws stay the same (FR-014).
- **FR-022**: A coin pile MUST use the gold-coins art (no glow, to keep crowded fights cheap), at about 0.7 of a chest
  gold pile's size. It
  MUST rest on the ground for 1 second, then fly to the hero from any distance (no pickup radius), and add its amount
  to the gold counter when it reaches the hero.
- **FR-023**: Coin piles MUST have their own limit, separate from the 60 ground drops, so coins never push gear or
  chest pieces into the bag. When the coin limit is full, a new pile's gold MUST go straight to the counter, with no
  pickup line.
- **FR-024**: At a death or surrender, coins on the ground or flying and the unpiled kill gold MUST NOT be counted.
  Exception: a run resumed from a save (or surrendered from the Resume dialog) keeps what its save counted (FR-026;
  default taken 2026-11-17, at most a few piles).
- **FR-025**: The victory collection MUST count every coin on the ground or flying and the unpiled kill gold, exactly
  once.
- **FR-026**: A saved run MUST count the coins on the ground or flying and the unpiled kill gold as collected gold, so
  a resumed run neither loses nor double-counts them.
- **FR-027**: The server's handling of kill gold MUST NOT change: the run still reports its counted kill gold at the
  end, within today's limits.

**Dev tools (Revision 2)**

- **FR-028**: The DEV controls panel MUST have a "Spawn chest" button that drops a boss chest next to the hero, which
  then behaves like a real boss chest (User Story 1). It MUST NOT exist in production builds.

### Key Entities

- **Run loot list**: what the run has collected so far (gear pieces, gold, diamonds, materials); shown in the pause menu
  and the Resume dialog and saved with the run.
- **Chest piece**: one thing a chest spills: a gear piece, a stone or scroll unit, the gold pile or the diamond. It
  belongs to one chest and has its own place in that chest's contents.
- **Drop claim**: the request that tells the server a drop or chest piece was collected; the server grants each one at
  most once.
- **Ground drop**: a drop or chest piece lying on the ground (at most 60), waiting for pickup.
- **Pickup line**: a short text in the run screen naming loot credited without a ground pickup.
- **Kill coin** *(Revision 2)*: a pile of kill gold on the ground or flying to the hero; it has its own limit and
  is counted when it reaches the hero.
- **Unpiled kill gold** *(Revision 2)*: gold from gold-giving kills since the last pile; it drops with the next pile.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In every tested run end (death, surrender, victory, reload then resume), the run's loot list, the result
  screen and the server's grants list the same gear, materials, chest gold and diamonds: 0 differences.
- **SC-002**: Chest loot left on the ground at a death or surrender is never owned after the run.
- **SC-003**: With the ground held full for a whole run, 100% of rolled kill drops and chest pieces are credited; 0 lost.
- **SC-004**: 0 claims from normal play are refused by the server or raise a review flag.
- **SC-005**: For a fixed run seed, the drops rolled and each chest's contents are identical before and after this
  feature.
- **SC-006**: No pickup line appears in a run where the ground never fills.
- **SC-007**: For the same kills, a won run's kill gold is the same as before Revision 2 (to the gold), and no coin's
  gold is counted twice.
- **SC-008**: Kill coins add no measurable frame-time cost in a crowded fight (their per-frame update allocates
  nothing).

## Assumptions

- Chest gold spills as one pile and chest diamonds as one diamond, each carrying the full amount (not one coin per gold
  point).
- *(Revision 2 replaces this: kill gold now drops as coin piles, User Story 4.)* Chest gold piles keep the approved
  chest-piece behaviour (rest, then pulled in by the pickup radius); only kill coins fly to the hero from any distance.
- "About 1 kill in 10" is implemented as every tenth gold-giving kill, so no random draw is added.
- The two art files are baked into the game's item art the same way earlier CraftPix icons were (only baked output
  committed; the packs stay outside the repository). The CraftPix licence already covers the game's other icons.
- The pickup line's look (near the top of the run screen, about 2 s, at most 4 lines) is a default chosen here; planning
  fits it into the existing run screen and art style.
- The server's claim limits per chest stay as today (chest numbers up to the bosses and mini-bosses reached); a piece
  claim also checks the piece is in that chest.
- The player is the sole player: saved runs and data from before this feature may be wiped; no migration.
- Out of scope: drop design (decision #9), a full chest pool, resume fidelity (feature 038) and the game clock
  (feature 039).
