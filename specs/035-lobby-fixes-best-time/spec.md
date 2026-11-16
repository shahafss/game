# Feature Specification: Lobby fixes and best time per stage

**Feature Branch**: `035-lobby-fixes-best-time`

**Created**: 2026-11-15

**Status**: Approved (2026-11-15); skill-tree units added in plan review, confirmed by the user 2026-11-16

**Input**: User description: "Feature 035 'Lobby fixes and best time per stage' (Unity decision #15; 07-meta-ui oddities #1, #2, #3, #4, #5, #7). 1) Each stage card shows that stage's own best time for the selected difficulty (server stores best time per stage and difficulty; replaces the one account-wide best time; sole player, data may be wiped, no migration). 2) The unreachable no-account Account screen (Continue as guest / Create account / expired text): resolve as the Unity plan does (architecture 6.4: not rebuilt, every player always has an account, 'Add email' is the way to register) by removing the unreachable screen parts. 3) Attack speed and crit damage shown as percentages everywhere (Character stats panel matches item tooltips). 4) Stale texts: Shop 'Coming in M11' → neutral 'coming soon' text consistent with docs/vision.md (gems for cosmetics and inventory space); delete-account warning says all progress is deleted and a fresh guest follows; Blacksmith banners use item display names and hero names instead of raw ids."

## Context

The Unity rewrite plan decided to fix a set of lobby quirks (inventory decision #15; `docs/unity-rewrite/inventory/07-meta-ui.md`
oddities #1, #2, #3, #4, #5 and #7), and the user asked for the browser game to get the same fixes so the two versions
match. This is the fourth of eight alignment features (032 to 039), and the only one in the set that changes what the
server stores. Feature 032 already fixed 07 #6, #8, #10, #13, #16, #17 and #19; they are not touched again.

Today, from the player's side:

- **One best time on every card.** The lobby keeps a single "best time" for the whole account (the longest time
  survived in any run on any stage), and every unlocked stage card shows it as "Best: mm:ss". Clearing stage 1 in
  15:00 makes stage 30, never played, also say "Best: 15:00" (07 #1).
- **Account screen parts no one can reach.** The Account screen has a "no account" state ("Continue as guest", "Create
  account", "Your session expired. Sign in again.", "Accounts aren't available in this version."), and the account
  button has a "no account" cloud icon. But whenever the device has no account, the full-screen connection screen
  covers the lobby while a guest is created automatically, so these parts can never be seen (07 #2).
- **Two units for the same stat.** An item's tooltip says "Attack speed +25%" and "Crit dmg +25%", while the Character
  stats panel says "Atk Speed 1.25x" with "+0.25x" from gear, and a skill-tree node says "+0.05× Atk Spd" (07 #3).
- **Stale and wrong texts.**
  - The Shop says "Coming in M11", a development milestone name, and promises buying items and chests with gold and
    diamonds, which the game's plan rules out (07 #7).
  - Deleting the account warns "Progress on this device stays." In fact all progress lives on the server and is deleted
    with the account, and the player continues as a fresh guest (07 #4).
  - Blacksmith banners show internal ids: "dex_sword now in weapon slot.", "dex_sword returned to inventory.",
    "dex_sword moved to warrior.", "dex_sword ascended to +6." (07 #5).

The Unity plan (architecture 6.4) resolves the unreachable screen by not rebuilding it: every player always has an
account, and "Add email" is the way to register. This feature does the same in the browser game: the unreachable parts
are removed, not made reachable.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Each stage card shows its own best time (Priority: P1)

A player browses the stage carousel. Each unlocked stage card shows the longest time the player has survived on that
stage at the difficulty currently selected, or no best time if they have never played it at that difficulty.

**Why this priority**: it is the only change that touches what the server stores, and today's number is misleading on
every card but one.

**Independent Test**: on a fresh account, play stage 1 on Normal and die at 2:10; return to the lobby. Stage 1 (Normal)
shows "Best: 02:10", stage 2 shows no best time, and switching to Hard shows no best time on stage 1.

**Acceptance Scenarios**:

1. **Given** a fresh account, **When** the player looks at any stage card, **Then** no card shows a best time.
2. **Given** the player died on stage 1 Normal at 2:10, **When** they return to the lobby, **Then** stage 1 shows
   "Best: 02:10" on Normal and no best time on Hard, and every other stage shows none.
3. **Given** stage 1 Normal shows "Best: 02:10", **When** the player then survives 1:30 on stage 1 Normal, **Then** it
   still shows "Best: 02:10"; **when** they survive 4:00, **then** it shows "Best: 04:00".
4. **Given** a best time on stage 1 Normal, **When** the player sets a time on stage 2 Hard, **Then** stage 1 Normal is
   unchanged and stage 2 shows its new best time only while Hard is selected.
5. **Given** the player ends a run by surrender or by victory, **When** they return, **Then** that stage and
   difficulty's best time is updated the same way as after a death (a victory counts the time it took, as today).
6. **Given** the player signs in on another device, **When** the lobby loads, **Then** the same per-stage best times
   are shown (they are stored with the account).

---

### User Story 2 - Stats read the same everywhere (Priority: P2)

A player compares an item's tooltip with the Character stats panel. Attack speed and crit damage use the same unit,
percentages, in both places.

**Why this priority**: mixed units make the player do arithmetic to compare a piece of gear with their total.

**Independent Test**: equip a weapon with "Attack speed +25%" and open the Character stats panel: the gear part of
attack speed reads "+25%", not "+0.25x".

**Acceptance Scenarios**:

1. **Given** a hero whose attack speed is 1.25 times the base, **When** the player opens the Character stats panel,
   **Then** the total reads "125%" and each part of it (gear, level, skill tree, drop options) reads as a signed
   percentage such as "+25%".
2. **Given** a hero whose crit damage multiplier is 1.5, **When** the player opens the panel, **Then** the total reads
   "150%" and its parts read as signed percentages.
3. **Given** an item with crit damage +25%, **When** the player opens its tooltip or card, **Then** it reads "+25%" as
   today.
4. **Given** a skill-tree node that gives attack speed 0.05 or crit damage 0.1 per rank, **When** the player reads the
   node, **Then** it says "+5% Atk Spd" or "+10% Crit Dmg" instead of "+0.05× Atk Spd" or "+0.1× Crit Dmg".
5. **Given** any other stat (attack, HP, defence, speed, crit chance, pickup radius), **When** the player opens the
   panel, a tooltip or the skill tree, **Then** it reads exactly as today.

---

### User Story 3 - Texts tell the truth (Priority: P2)

The Shop, the delete-account question and the Blacksmith banners use plain, correct words.

**Why this priority**: wrong texts mislead (the delete warning promises the opposite of what happens) and internal ids
look broken.

**Independent Test**: open the Shop, open the delete-account question, and equip, unequip, move and upgrade an item in
the Blacksmith; read each text.

**Acceptance Scenarios**:

1. **Given** the player opens the Shop, **When** it shows, **Then** it says "Coming soon" with a line that matches the
   game's plan: "Cosmetics and extra inventory space will be sold here." It no longer names a milestone or promises
   items or chests for gold and diamonds.
2. **Given** the player asks to delete their account, **When** the question shows, **Then** it says that the account
   and all its progress are deleted for good and that they will continue as a new guest: "Permanently delete your
   account? All your progress is deleted and you start again as a new guest."
3. **Given** the player equips "Sword of Dexterity" in the Blacksmith, **When** the banner shows, **Then** it reads
   "Sword of Dexterity now in Weapon slot."
4. **Given** the player unequips it, **Then** the banner reads "Sword of Dexterity returned to inventory."
5. **Given** the player moves it to the Warrior, **Then** the banner reads "Sword of Dexterity moved to Warrior."
6. **Given** an upgrade to +6 succeeds, **Then** the banner reads "Sword of Dexterity ascended to +6."

---

### User Story 4 - No dead account screen parts (Priority: P3)

The Account screen and the account button only contain states a player can reach. The "no account" parts, which the
connection screen always covers, are removed. A player who wants to register uses "Add email" from their guest
account, as today.

**Why this priority**: it changes nothing the player can see today; it removes dead parts so the browser game matches
the Unity plan and nothing stale is ported.

**Independent Test**: sign out of an email account and delete an account: each time the connection screen shows while
a new guest is created, then the lobby returns with the guest account, exactly as today. The Account screen of a guest
offers "Add email" and "Sign in", and no "Continue as guest" or "Create account".

**Acceptance Scenarios**:

1. **Given** a guest player, **When** they open the Account screen, **Then** they see the guest notice, "Add email" and
   "Sign in" as today, and no "Continue as guest" or "Create account" entry.
2. **Given** an email player signs out or deletes the account, **When** the device has no account, **Then** the
   connection screen shows "creating a guest" (or why it could not) as today, and the lobby returns with a new guest.
3. **Given** an email session ends on the server (expired or signed out elsewhere), **When** this happens, **Then** the
   session-ended screen shows as today; its texts are unchanged.
4. **Given** any state, **When** the lobby is shown, **Then** the account button shows "Guest", the email initial or
   "Signed in" as today; there is no "no account" icon.

### Edge Cases

- **A stage the player has never reached at that difficulty**: no best time is shown, as for a stage never played.
- **Locked stages**: no best time, as today (a locked stage cannot have one).
- **A run of 0 seconds** (for example a surrender at once): it does not create a "Best: 00:00"; a best time shows only
  when it is above zero, as today.
- **A run the server rejects or adjusts**: the best time uses the time the server accepted, as today.
- **Old data**: the account-wide best time is dropped; the sole player's data may be wiped, and per-stage best times
  start empty. No migration.
- **An item whose definition is missing** (should not happen): the banner falls back to the item's id, as the tooltip
  already does.
- **Attack speed or crit damage below the base** (a negative part): it reads with a minus sign, for example "-5%", as item tooltips already show it.
- **Rounding**: percentages are whole numbers in the stats panel, item tooltips and item cards (rounded the way the
  tooltip rounds them); skill-tree nodes keep up to three decimals, as their crit chance texts already do.

## Requirements *(mandatory)*

### Functional Requirements

**Best time per stage (07 #1)**

- **FR-001**: The account MUST keep one best time for each stage and difficulty the player has finished a run on: the
  longest stage time the server accepted for a run on that stage at that difficulty.
- **FR-002**: When a run ends (death, surrender or victory), the server MUST update only the best time of that run's
  stage and difficulty, to the larger of the old value and the run's accepted stage time. Other stages and the other
  difficulty are unchanged.
- **FR-003**: The account-wide single best time MUST be removed from what the server stores and sends; the per-stage
  best times replace it. Existing stored data does not need to be carried over.
- **FR-004**: Each unlocked stage card MUST show "Best: mm:ss" with that stage's best time at the currently selected
  difficulty, and nothing when that time is zero or missing. Changing the difficulty MUST update the cards.
- **FR-005**: The per-stage best times MUST reach the lobby with the rest of the player's state (after loading, after a
  run ends, after the lobby refresh), so the card is current without a reload.

**Account screen (07 #2)**

- **FR-006**: The Account screen MUST no longer contain the "no account" parts: "Continue as guest", "Create account"
  and its form, "Your session expired. Sign in again." and "Accounts aren't available in this version." The "no
  account" icon on the account button MUST be removed.
- **FR-007**: Signing out, deleting the account, an ended session and a missing server MUST behave as today: the
  connection screen or the session-ended screen covers the lobby, and a guest is created automatically where it is
  today.
- **FR-008**: "Add email" (upgrade of a guest) and "Sign in" MUST stay the ways to have an email account.

**Stat units (07 #3)**

- **FR-009**: The Character stats panel MUST show attack speed and crit damage as percentages: the total multiplier as
  a whole percentage (attack speed 1.25 → "125%", crit damage 1.5 → "150%") and each part (gear, level, skill tree, drop options) as a signed whole
  percentage ("+25%"), matching how item tooltips and cards show those stats.
- **FR-010**: Item tooltips and cards MUST keep showing attack speed and crit damage as signed percentages, as today.
  Skill-tree node effects MUST show them as signed percentages too ("+5% Atk Spd", "+10% Crit Dmg"), the way the node
  already shows crit chance. All other stats keep today's format everywhere.

**Texts (07 #4, #5, #7)**

- **FR-011**: The Shop MUST show the title "Coming soon" and the line "Cosmetics and extra inventory space will be sold
  here." in place of "Coming in M11" and the gold-and-diamonds promise. The rest of the Shop page is unchanged.
- **FR-012**: The delete-account question MUST read "Permanently delete your account? All your progress is deleted and
  you start again as a new guest."
- **FR-013**: Blacksmith equip, unequip, move and upgrade-success banners MUST use the item's display name, the slot's
  player-facing name and the hero's display name: "<Item> now in <Slot> slot.", "<Item> returned to inventory.",
  "<Item> moved to <Hero>.", "<Item> ascended to +N." If an item's definition is missing, the item's id is used.

**Records**

- **FR-014**: `docs/unity-rewrite/inventory/12-changes-since-inventory.md` MUST get a 035 entry listing the oddities
  fixed (07 #1, #2, #3, #4, #5, #7), the server state change (per-stage best time replaces the single one) and whether
  the rules pack changed. The inventory lines that describe the single best time (`08-server-contract.md`,
  `09-state-persistence.md`, `07-meta-ui.md`) MUST be corrected or marked as changed by 035, as feature 033 did.

### Key Entities

- **Best stage times**: part of the player's state on the server. For each stage and difficulty with at least one
  finished run, the longest accepted stage time in milliseconds. Replaces the single account-wide best time.
- **Player state (as the lobby sees it)**: carries the best stage times in place of the single best time.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After runs on two different stages, the two cards show two different best times, and every stage not
  played shows none (0 cards show a best time they did not earn).
- **SC-002**: A best time set on Normal never shows on Hard, and the reverse.
- **SC-003**: In the Character stats panel, item tooltips, item cards and skill-tree nodes, attack speed and crit damage
  never show an "x" or "×" unit; 100% of their values are percentages.
- **SC-004**: No player-visible text in the lobby contains "M11", "Progress on this device stays" or an internal item
  id in a Blacksmith banner.
- **SC-005**: Signing out, deleting an account and a session ending behave exactly as before this feature (same
  screens, a new guest where one is created today); no automated account test changes its expected outcome except the
  removed "no account" screen parts.
- **SC-006**: All existing verification gates pass (lint, build, unit tests, server verification, type checks and the
  end-to-end tests).

## Assumptions

- **Difficulty is part of the key**, as in the Unity plan (architecture 6.4: "the one for the selected difficulty";
  server item S1 stores a time per stage and difficulty).
- **The old single best time is removed, not kept beside the new times.** The Unity plan's S1 note ("the old single
  field stays for the browser game") was written when the browser game kept the single time; with this feature the
  browser game uses the per-stage times too, so nothing reads the old one. The 12-changes entry says so.
- **No data migration**: the user is the sole player and data may be wiped; per-stage best times start empty.
- **What counts as a best time is unchanged**: the accepted stage time of any finished run (death, surrender or
  victory, since feature 033). Abandoned runs that never end do not count, as today.
- **The no-account screen is removed, not made reachable**, following the Unity plan (architecture 6.4, "Not rebuilt").
  The server's own register route is not changed by this feature; only the browser's unreachable screen parts go.
- **Percentages for totals**: attack speed and crit damage totals are shown as the multiplier in percent (125%, 150%),
  parts as signed percentages; the Unity plan only says "one unit everywhere", and percentages are what tooltips use.
- **Shop wording** follows `docs/vision.md` 5.1 and 5.3 (gems buy cosmetics and inventory space; no gold or diamonds
  from the game's shop) without naming gems or prices, since the shop is not built yet.
- **Slot names** in banners use the names the lobby already shows for slots (for example "Weapon", "Helmet"); hero
  names are the heroes' display names ("Warrior", "Mage", "Archer").
- **Skill tree included**: the input asked for one format everywhere, so skill-tree node texts change too (found in
  plan review; default taken rather than asked, per the user's preference for few questions).
- **Item options multiply attack speed**, so a "+10% Attack speed" option shows as a slightly larger part in the panel
  (about "+13%✧" on a 1.25 hero), as its "+0.13x" does today. Not changed by this feature.
- **Out of scope**: the other 07 oddities not listed above (#9, #11, #12, #14, #15, #18, #20, #21, #22), any leaderboard
  work, and the rest of the 032–039 set.
