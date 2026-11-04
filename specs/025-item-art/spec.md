# Feature Specification: Real Item Art in the Inventory and on the Ground

**Feature Branch**: none yet (the user creates it)

**Created**: 2026-11-03

**Status**: Draft

**Input**: User description: "Feature 025: real item art in the inventory and on the ground during runs (pulls forward the 'item icons in the inventory tiles' part of vision step 9)." Agreed design input from the pre-Phase A discussion (2026-11-03, memory note `project_next_feature_025_item_art.md`): every gear item gets an inventory icon; armor-like gear icons are built from the hero look the item gives (one per rarity rank, 36 in all), rings and amulets get 6 icons from a jewelry pack, stones and scrolls get art from a gems pack and a scrolls pack, weapons keep today's pictures; loot on the ground shows the picture of what dropped, about 28 game px, keeps its float, and has a thin unpulsing rarity aura drawn live; boss and mini-boss chests spill their stones and scrolls onto the ground too; a tap or click on a ground item shows a small tooltip with only its name (narrowed in planning to a mouse click only, Clarifications 2026-11-04), the run keeps going, and the tooltip closes when the item is picked up. Out of scope: replacing the weapon art, a low/high graphics setting, the MU-style upgrade glow, new hero gear looks, and the bare-hand glove looks on the hero.

## Clarifications

### Session 2026-11-03 (pre-Phase A design talk)

- Q: One gear icon per rarity rank or one per item? → A: One per rank, so the icon always matches what the hero wears at that rarity (12 armor-like items × 3 ranks = 36 icons).
- Q: Gloves (7 of the 9 glove looks are bare skin hands)? → A: Build them from the hands anyway; the bare-hand look is accepted.
- Q: Replace the current Vest of Dexterity picture (grey plate armour, while the item is leather)? → A: Yes, with its built leather look.
- Q: Source of today's weapon pictures? → A: Unknown, possibly unlicensed. They stay in this feature and are recorded as "source unknown, to be replaced"; swapping them is its own later feature (the held weapon's placement depends on the pictures, and the set the user found has no bow).
- Q: Rings and amulets, one picture per item or per rarity rank? → A: One per item (6), from the CraftPix "50 RPG Jewelry Icons" pack.
- Q: Stone and scroll art? → A: CraftPix "RPG Gems Icons Pack" for the two stones, CraftPix "Scroll RPG Icons" for the scrolls; the lobby material tiles switch from emoji to this art.
- Q: Show a scroll's rank on the ground? → A: Yes.
- Q: Aura on stones (no rarity)? → A: Their lobby colours: Enhancement Stone light blue, Purity Stone lilac.
- Q: Does the run pause while the ground tooltip is open? → A: No, it keeps going.
- Q: Tap versus movement? → A: Only a mobile concern: a short tap on an item opens the tooltip; a drag moves the hero. *(Superseded 2026-11-04: no tooltips on touch screens.)*
- Q: Magnet pulls the item in while the tooltip is open? → A: The tooltip closes when the item is picked up.
- Q: Tooltip content? → A: Only the item's name, no stats.
- Q: Keep the drops' gentle float up and down? → A: Yes.
- Q: Size on the ground? → A: About 28 game px.
- Q: Aura drawn in advance or as a live effect? → A: Live (the user's choice). Many drops on screen only happen in the end-of-round pull, where frame rate does not matter; no fallback.
- Q: Chest stones and scrolls? → A: They spill out of the chest onto the ground like chest items do, so stones and scrolls show on the ground whether they come from a kill or a chest.

### Session 2026-11-04 (plan)

- Fact found in planning: the run results screen shows items as text and materials with emoji (📜 scrolls, ⬢ stones), and the admin panel's lists show both as text, so FR-001 and acceptance scenario US1-8 no longer name them. Q: Add the small pictures there? → A: No; they stay as they are.
- Q: Which jewelry pictures? → A: From `craftpix-net-991553-50-rpg-jewelry-icons/PNG/without background/`: rings 6.png, 10.png, 11.png; amulets 21.png, 27.png, 32.png (mapped in catalog order: Ring of Dexterity 6, Ring of Might 10, Ring of Reach 11; Amulet of Dexterity 21, Amulet of Vitality 27, Amulet of Fury 32).
- Q: Which gem pictures? → A: From `craftpix-net-668473-rpg-gems-icons-pack/PNG/`: Enhancement Stone 16.png, Purity Stone 27.png (their auras keep the lobby colours, light blue and lilac).
- Q: Scroll art, four pictures or one tinted per rank? → A: One picture, `craftpix-net-435936-scroll-rpg-icons/PNG/shadow/10.png`, tinted per rank.
- Q: If the live glow costs frame rate with about 10 drops on screen? → A: About 10 drops on screen is a rare case; a drop of up to about 10 fps there is fine. The user measures it in the play-test; the live glow stays, no fallback.
- Q: Void Blink aiming and the tooltip? → A: A click while the Mage's Void Blink is aiming aims the Blink and opens no tooltip.
- Q: Tooltips on mobile (Phaser follows one touch, so the movement finger would have to lift to tap)? → A: No tooltips on touch screens at all. On a computer the hero moves with the keyboard and the mouse opens tooltips; on a phone a touch is only movement, as today.

### Session 2026-11-04 (play-test, T025)

- Fact found in the play-test: chest items, stones and scrolls fly out and, the moment they land (about 0.35 s), are pulled to the hero (since feature 007), so the player never sees them on the ground. Q: Should chest spills rest on the ground? → A: Yes. Spilled chest items, stones and scrolls land and stay on the ground until the hero comes within the pickup radius (or the magnet or the end-of-round pull takes them), like kill drops. They stay already granted with the chest (picking them up only plays the pickup effect, never reports or grants again). FR-015 and FR-016 are changed to match.
- Q: How to test the aura without waiting for drops? → A: A client-only dev-panel button that drops one item of each rarity, both stones and the four scroll ranks next to the hero (display-only materials, no server change, no change to drop chances).
- Fact found in the play-test: the pause overlay never listed collected materials, and the run results' chip row was clipped on a phone. Both are fixed in this feature (T028).
- Fact found in the second play-test: a chest opens when the hero is within the pickup radius (80 px) and spills land 40–80 px from it, so most spills land in reach and are picked up the moment they land, unseen. Q: Change that? → A: Yes: a chest spill cannot be picked up (pickup radius, magnet) until it has rested on the ground for a short moment (about 1 s), so the player always sees it land with its aura. The end-of-round pull and `collectAllNow` still take it at once.
- Q: A chest that rolls no gear, no stone and no scroll (only gold and diamonds)? → A (first answer): every chest gives at least one drop, with an equal-chance fallback (built as T032). The review measured a large change to the loot economy (mini-boss chest gear about 5 % → 36 %, more chest gear on replays, hard runs no longer 1.5× gear). The user then described a full redesign instead (chests always drop gear by rarity band, mini-boss chests mostly current-band gear, one to three pieces, boss chests mostly next-band gear and up to three drops, low or medium stone and scroll chances, lower-band gear possible) and chose on 2026-11-04 to make it its own feature after 025. So feature 025 keeps today's chest rolls: T032 is reverted (T033) and FR-026 is withdrawn.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Every item in the inventory has a real picture (Priority: P1)

A player opens the inventory and sees a proper picture on every gear tile: the helmet, armor, gloves and boots look like the pieces the hero wears when they are equipped, at that item's rarity; rings and amulets each have their own jewelry picture; weapons keep their current pictures. Enhancement Stones, Purity Stones and upgrade scrolls show drawn art instead of emoji.

**Why this priority**: the inventory is where the player looks at gear most; plain slot outlines next to the hero's real art look unfinished, and it is the part of vision step 9 this feature pulls forward.

**Independent Test**: give a player one item of every base at every rarity rank plus every material, open the inventory and the equip picker, and check that every tile shows its picture and that each armor-like icon matches the hero's look when that item is equipped.

**Acceptance Scenarios**:

1. **Given** a player owns any of the 21 gear items at any rarity, **When** the inventory is shown, **Then** its tile shows a picture, never a slot outline or a placeholder symbol.
2. **Given** a helmet, armor, pair of gloves or pair of boots of a given rarity, **When** its tile is shown, **Then** the picture is made from the same character parts the hero shows when it is equipped at that rarity (common and uncommon share one picture, rare has its own, epic and legendary share one).
3. **Given** two items of the same base, one rare and one epic, **When** both tiles are shown, **Then** their pictures differ, as their looks on the hero do.
4. **Given** the Vest of Dexterity, **When** its tile is shown, **Then** it shows its leather look from the hero art, not the old grey plate picture.
5. **Given** a ring or an amulet, **When** its tile is shown, **Then** it shows its own picture, which is the same at every rarity and differs from the other five rings and amulets.
6. **Given** a sword, bow or staff, **When** its tile is shown, **Then** it shows the same picture as today, and the hero holds the same weapon picture as today.
7. **Given** a stack of Enhancement Stones, Purity Stones or scrolls of any rank, **When** the material tiles and the material tooltip are shown, **Then** they show the drawn art instead of an emoji, and the four scroll ranks can be told apart.
8. **Given** any other place in the lobby that shows an item's or material's picture today (the equip picker and the paper doll's equipped slots), **When** it is shown, **Then** it uses the same new picture. (The run results show items as text and materials with emoji, and the admin panel's lists show both as text; they stay as they are, see Clarifications 2026-11-04.)

---

### User Story 2 - Loot on the ground looks like what dropped (Priority: P1)

During a run, a drop no longer appears as a small coloured gem: it is the picture of the item itself (a helmet, a bow, a ring, a stone, a scroll and so on), about half the hero's height, gently floating up and down as today, with a thin aura along its outline in its rarity colour. The player can see what dropped, and how rare it is, before walking over it. Stones and scrolls that come out of a boss or mini-boss chest now fly out onto the ground like the chest's items do.

**Why this priority**: it is the in-run half of the feature and the reason the player asked for it: seeing what dropped makes loot exciting at the moment it drops.

**Independent Test**: in a dev run, spawn one drop of every kind (each gear slot, each weapon, a ring, an amulet, both stones, each scroll rank) at each rarity, and open a boss chest; check each drop's picture, size, float and aura colour.

**Acceptance Scenarios**:

1. **Given** a gear drop of any base and rarity, **When** it lands on the ground, **Then** it shows the same picture as that item's inventory icon (for armor-like gear, the picture of its rarity rank), about 28 game px in size.
2. **Given** an Enhancement Stone, Purity Stone or scroll drop, **When** it lands, **Then** it shows the same art as its lobby tile; a scroll shows the art of its rank.
3. **Given** a scroll drop, **When** it lands, **Then** its rank is already known and shown (picture and aura colour), and the rank the player receives on pickup is exactly the one shown.
4. **Given** a drop of rarity common, uncommon, rare, epic or legendary, **When** it is on the ground, **Then** it has no aura (common), or a thin aura along its outline in the game's rarity colour: green (uncommon), blue (rare), purple (epic), orange (legendary).
5. **Given** a scroll of rank Low, Medium, High or Highest, **When** it is on the ground, **Then** its aura has the rarity colour the lobby already gives its rank: Low none (common), Medium blue (rare), High purple (epic), Highest orange (legendary).
6. **Given** an Enhancement Stone or Purity Stone on the ground, **When** it is shown, **Then** its aura is light blue or lilac, the colours of its lobby tile.
7. **Given** any drop with an aura, **When** it sits on the ground, **Then** the aura does not pulse or change; the drop keeps its gentle float up and down.
8. **Given** a boss or mini-boss chest that holds stones or scrolls, **When** it opens, **Then** each stone and scroll flies out onto the ground like the chest's items do, and walking over it picks it up with the usual pickup effect; the player receives each material exactly once, as today.
9. **Given** drops being pulled in by the pickup magnet or the end-of-round pull, **When** they fly to the hero, **Then** they keep their picture and aura until they are picked up.

---

### User Story 3 - Click an item on the ground to see its name (Priority: P2)

On a computer, the player clicks an item lying on the ground with the mouse (the hero moves with the keyboard), and a small label with the item's name, in its rarity colour, appears next to it. The run does not stop. The label goes away when the item is picked up.

**Why this priority**: the picture and aura already show the kind and rarity; the name helps tell similar items apart (for example the three rings), but the feature is still useful without it.

**Independent Test**: on a computer in a dev run, click several drops, click empty ground, and walk into a drop while its label is open; check that clicks open the right label and pickup closes it. On a phone-sized touch screen, touch drops and check that no label ever opens and the hero moves as today.

**Acceptance Scenarios**:

1. **Given** an item on the ground, **When** the player clicks it with a mouse, **Then** a tooltip appears next to the item showing only its name, in its rarity colour (a stone or scroll: its material name, for example "Medium Upgrade Scroll", in its aura colour).
2. **Given** a touch screen, **When** the player touches an item on the ground (a tap or a drag), **Then** no tooltip opens and the touch moves the hero as it does today.
3. **Given** the Mage's Void Blink is aiming, **When** the player clicks an item, **Then** the click aims the Blink and no tooltip opens.
4. **Given** an open tooltip, **When** time passes, **Then** the run keeps going: enemies move and attack, timers run.
5. **Given** an open tooltip, **When** the item is picked up (by walking over it, the magnet or the end-of-round pull), **Then** the tooltip closes.
6. **Given** an open tooltip, **When** the player clicks another item, **Then** the tooltip shows that item instead; at most one tooltip is open at a time.
7. **Given** a drop small on screen, **When** the player clicks just outside its drawn picture (within a few px), **Then** the click still counts as a click on that item.

---

### Edge Cases

- Two drops lie on top of each other and the player clicks them: the tooltip opens for one of them (the one drawn on top).
- The tooltip's item floats, or the camera follows the moving hero: the tooltip stays next to its item.
- The tooltip's item is near a screen edge: the tooltip stays fully on screen.
- The run is paused, the level-up choice opens, the hero dies or the run ends while a tooltip is open: the tooltip closes.
- A click on empty ground while a tooltip is open closes the tooltip and does nothing else.
- A drop is still flying out of a chest: it can be clicked once it has landed; before that a click does nothing.
- The tooltip's item leaves the screen entirely (the hero walks away): the tooltip closes.
- The Mage's Void Blink is aiming when the player clicks a drop: the click aims the Blink and opens no tooltip (Clarifications 2026-11-04).
- A device with both touch and a mouse (a laptop with a touch screen, a tablet with a mouse): mouse clicks open tooltips, touches never do.
- A chest holds more items and materials than the ground can show at once: whatever cannot be shown is granted at once without appearing (as chest items are today); the player never loses a material.
- A spilled chest stone or scroll is already granted when the chest opens: if the run ends, the hero dies or the run is resumed before it is picked up, the player still has it exactly once, as with chest items today.
- A resumed run (heartbeat snapshot) restores drops on the ground with the same pictures and auras, scrolls with the same rank.
- An item base with no picture (for example a base added later without art) shows a neutral fallback on the ground and in the inventory, never a broken image.
- A gear drop created by the dev tools shows the same art as a real drop.

## Requirements *(mandatory)*

### Inventory icons

- **FR-001**: Every one of the 21 gear item bases MUST show a picture wherever the lobby shows an item's picture today (the inventory grid, the paper doll's equipped slots and the equip picker). The run results and the admin panel's lists, which show items as text, are unchanged (Clarifications 2026-11-04).
- **FR-002**: Each helmet, armor, gloves and boots base (12 bases) MUST have one picture per rarity rank (rank 1 for common and uncommon, rank 2 for rare, rank 3 for epic and legendary: 36 pictures), made from the same character parts the hero shows with that item equipped at that rarity: an armor picture from the body and both arms, a helmet from the head with the hero's face as the hero shows it, gloves from the pair of hands, boots from the pair of legs.
- **FR-003**: An armor-like item's tile MUST show the picture of its rarity rank, so the icon always matches the item's look on the hero.
- **FR-004**: The Vest of Dexterity MUST show its built leather look; the old grey plate picture is no longer shown anywhere.
- **FR-005**: Each of the 3 rings and 3 amulets MUST have its own picture, the same at every rarity, taken from the CraftPix "50 RPG Jewelry Icons" pack.
- **FR-006**: The sword, bow and staff MUST keep today's pictures in the inventory and in the hero's hand.
- **FR-007**: The Enhancement Stone, the Purity Stone and the four scroll ranks MUST show drawn art (from the CraftPix "RPG Gems Icons Pack" and "Scroll RPG Icons" packs) in the lobby material tiles and the material tooltip instead of emoji; the four scroll ranks MUST be distinguishable (one scroll picture tinted per rank, Clarifications 2026-11-04).
- **FR-008**: The pictures MUST be made by a repeatable build from the raw packs, which are kept outside the repository; only the built pictures are committed. The build is run by hand, never in CI.
- **FR-009**: A new `src/assets/items/SOURCES.md` MUST record, in the format of `src/assets/heroes/SOURCES.md`, every item and material picture's source pack, folder, CraftPix id or URL, which file became which item, and the licence terms; today's weapon pictures are recorded as "source unknown, to be replaced".

### Ground loot

- **FR-010**: Every drop on the ground (regular kill drops, chest spills, restored drops of a resumed run and dev-tool drops) MUST show the picture of what it is: gear and weapons their inventory icon (armor-like gear the picture of its rarity rank), stones and scrolls their material art (a scroll the art of its rank).
- **FR-011**: A drop MUST be drawn about 28 game px in size (the hero is about 48 px) and keep today's gentle float up and down while it lies on the ground.
- **FR-012**: A scroll drop's rank MUST be known from the moment it drops and MUST be the same rank the player receives when picking it up; the rank rule, and the rank the server grants, MUST NOT change.
- **FR-013**: Each drop MUST have an aura along its outline (first planned at about 1.5 game px; tuned by the user's play-test on 2026-11-04 to glow scale 4 and strength 4, a reach of 8 game px of which about 5–6 px is visible), with no pulse or change over time: none for common, and the game's existing rarity colours for uncommon (green #6ea74a), rare (blue #5b92c4), epic (purple #a876d8) and legendary (orange #e8a23a). A scroll uses the rarity colour of its rank; the Enhancement Stone uses light blue (#7dd3fc) and the Purity Stone lilac (#c4b5fd).
- **FR-014**: The aura MUST be drawn live from the drop's picture by the game engine (the user's choice), not drawn into the art in advance. No fallback is required.
- **FR-015**: Boss and mini-boss chests MUST spill their stones and scrolls onto the ground the way they spill their items. Spilled chest items, stones and scrolls MUST rest on the ground after landing until the hero comes within the pickup radius, the magnet or the end-of-round pull takes them, like kill drops (play-test decision 2026-11-04; before, they were pulled to the hero on landing). A spill cannot be picked up by the pickup radius or the magnet until it has rested on the ground for about 1 s, so it is always seen landing (the end-of-round pull still takes it at once). They are already granted with the chest (no new claim, no change to what the player receives); picking them up only plays the pickup effect.
- **FR-016**: Picking up, the pickup magnet, the end-of-round pull, the run's rewards and the drop rules MUST behave exactly as today apart from the visible art, the chest materials spilling, and chest spills resting on the ground with a short rest before they can be picked up (FR-015).
- **FR-026**: Withdrawn on 2026-11-04 (chests always dropping is redesigned in its own feature after 025; feature 025 keeps today's chest rolls).

### Ground tooltip

- **FR-017**: A mouse click on a ground item MUST open a tooltip next to the item that shows only its name in its aura colour (common items in the common rarity colour). Stats, level and options are not shown. A click while the Void Blink is aiming aims the Blink only.
- **FR-018**: A touch MUST NOT open a tooltip: on touch screens every touch stays hero movement, and movement through the joystick MUST work as today.
- **FR-019**: The click area of a ground item MUST be a little larger than the drawn item.
- **FR-020**: The run MUST keep going while the tooltip is open.
- **FR-021**: The tooltip MUST close when its item is picked up, when the run pauses or ends, when the level-up choice opens, or when the player clicks empty ground; clicking another item MUST show that item instead. At most one tooltip is open at a time.
- **FR-022**: The tooltip MUST stay next to its item while the item floats and the camera moves, and stay fully on screen.
- **FR-023**: The gameplay engine and the interface MUST exchange the tooltip's item and position only through the existing bridge.

### Assets and performance

- **FR-024**: The run's loot art MUST be at most 150 KB in total; the lobby's item and material pictures at most 600 KB in total.
- **FR-025**: During normal play (a handful of drops on screen) the frame rate on the iPhone 11 MUST NOT be visibly lower than before this feature; with about 10 drops on screen (rare) a drop of up to about 10 fps is acceptable. The end-of-round pull, when all drops are on screen at once, is exempt.

### Key Entities

- **Item icon**: the picture of one item base, for armor-like gear one per rarity rank; used in the lobby and, at its ground size, for the drop.
- **Material art**: the picture of the Enhancement Stone, the Purity Stone and each scroll rank.
- **Ground drop**: a drop lying in the run, now with a picture, an aura colour (from rarity, scroll rank or stone kind) and, for scrolls, a known rank.
- **Ground tooltip**: the name label of one ground drop, open at most once at a time.
- **Item art source record**: the `SOURCES.md` entry of a picture's pack, file and licence.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: All 21 gear bases at all 5 rarities and all 6 materials show a picture in the lobby: 0 tiles fall back to a slot outline, a placeholder or an emoji.
- **SC-002**: For each of the 36 armor-like base-and-rank pairs, the inventory icon is made from the same character parts the hero shows with that item equipped (checked by a test against the look mapping).
- **SC-003**: Every kind of drop (all 7 equip slots, 21 bases, both stones, 4 scroll ranks) at every rarity shows its picture and the right aura colour on the ground; common items show no aura.
- **SC-004**: In 100 % of pickups, a scroll's rank received matches the rank shown on the ground.
- **SC-005**: On a computer, a mouse click on a drop opens its name tooltip on the first try; on a touch screen, no touch ever opens one.
- **SC-006**: The tooltip closes within one frame of its item being picked up.
- **SC-007**: The run's loot art is at most 150 KB and the lobby's item and material pictures at most 600 KB.
- **SC-008**: On the iPhone 11, with up to about 10 drops on screen, the run's frame rate is at most about 10 fps lower than before this feature (the user's check).
- **SC-009**: Rewards are unchanged: for the same seed and play, the items, materials and scroll ranks the player receives are identical to before this feature.

## Assumptions

- The user buys or downloads the three CraftPix packs (jewelry, gems, scrolls) and places them next to the hero packs outside the repository; the build reads the hero parts from the hero packs already used by the hero art build.
- The CraftPix licence already recorded for the hero art covers these packs (commercial use in a game with paid currency, changes allowed, no sharing of the source files, no AI training).
- Which picture of each pack becomes which ring, amulet, stone and scroll rank was chosen by the user (Clarifications 2026-11-04); the art's fit next to the chibi hero art is checked in the play-test.
- The scroll ranks map to rarity colours as the lobby tiles already do (Low = common, Medium = rare, High = epic, Highest = legendary); a Low scroll therefore has no aura, like a common item.
- The ground tooltip is shown by the interface layer over the game, placed above its item.
- Spilled chest stones and scrolls behave like spilled chest items today, including on a resumed run.
- Drops on the ground stay limited to today's maximum; the chest spill uses the same limit.
- Two drops on top of each other: the one drawn on top is the one clicked.
- Out of scope: replacing the weapon pictures (own feature, needs a set with a bow), a low/high graphics setting, the MU-style upgrade glow, new hero gear looks, changing the bare-hand glove looks on the hero, and any change to drop chances, rewards or the server.
