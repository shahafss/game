# Feature Specification: Hero Art for the Warrior, Archer and Mage

**Feature Branch**: `017-hero-art` (created by the user from an up-to-date `dev`)

**Created**: 2026-10-31

**Status**: Draft (art source changed in Phase C, 2026-10-31: see Clarifications "Phase C, art source change")

**Input**: User description: "Hero art for the Warrior, Archer and Mage. Replace the code-drawn hero and the lobby SVG paper doll with real, animated hero art; equipped gear changes the hero's look per slot; the weapon is always visible. Client art only." Agreed design input from the pre-Phase A discussion (2026-10-31, memory note `project_next_feature_hero_assets.md`), revised in Phase C on 2026-10-31 when the user replaced the CraftPix "4-Direction Character Sprites" packs with three CraftPix chibi packs seen from a 3/4 view facing down-right (mirrored for down-left): Armored Knight (Warrior), Archer (Archer) and Shaman (Mage), each with three characters; a hand-run build script bakes the Spriter rigs into per-frame part tables and packs a run atlas and a lobby atlas; the hero is drawn from about 10 part sprites plus the held weapon; gear swaps parts by slot (theme picks the pack, rarity picks the character); the feature 010 glow moves onto the new parts; a Canvas 2D hero on the Character screen and still portraits in the hero carousel; hero assets under 1 MB; no frame-rate drop on an iPhone 11. Out of scope: roadmap step 9 polish, the graphics quality setting, the enemy types previously planned as "feature 017", attack and Hurt body animations. Stats, balance, server and player state do not change; no migration.

## Clarifications

### Session 2026-10-31 (Phase B, plan review round 1)

- Q: With the agreed 2× sources the atlases come to about 1.7 MB as PNG (measured on the real parts: lobby ~1.2 MB, run ~0.4 MB, tables ~0.1 MB), against the 1 MB budget. Lobby at 1×, WebP, or a larger budget? → A: both atlases as WebP at quality 90, keeping the 2× scales; the 1 MB budget test stays. (Measured on the 4-Direction packs; still the rule for the chibi packs.)

### Session 2026-10-31 (Phase B, plan review round 2)

- Q: Should each hero's "fixed face" hold in every clip? → A: only the neutral face was to be replaced per hero; the pack's other expressions keep playing. *(Superseded by "Phase C, art source change": the face now follows the head the hero wears; there is no per-hero face map.)*

### Session 2026-10-31 (Phase C, T017 prototype check with the user)

- Q: The pack's weapon parts and the attack on them look bad in the prototype. What should the equipped weapon look like? → A: the hero holds the game's existing weapon art for the weapon type (`src/assets/items/dex_sword.png`, `dex_bow.png`, `dex_staff.png`) in the holding hand; the weapon look depends on the weapon type only (not on theme or rarity); the pack's weapon images are not used; the run, the Character screen and the carousel show the same weapon art.
- Q: Which attack motion plays on the in-hand weapon? → A: a motion per weapon type (refined at the T039 check below).
- Q: How is the hero framed on the Character screen? → A: the whole hero, feet included, is visible above the name label.
- Q: How is the carousel portrait cropped? → A: not cropped: the whole hero body is scaled down to fit the portrait box.
- Q: Does "the whole hero" on the Character screen and in the carousel include the held weapon, even if the body draws smaller? → A: yes: the fit includes the weapon and its glow margin.
- Q: Should a weapon-type change at the same glow step rebuild the weapon outline? → A: yes, so the outline fits the new weapon art.
- Confirmed by eye on the 4-Direction art (to be re-judged on the chibi art, FR-016/FR-010): Walk as the locomotion animation and a height of about 48 px.

### Session 2026-10-31 (Phase C, T039 weapon check with the user)

Judged against a reference image (a Survivor.io hero holding a hammer diagonally across the front of the body, handle in the lower hand, head up and out to the side).

- Q: Where is the weapon drawn? → A: in front of the hero's body (on top), not behind it.
- Q: How is each weapon held? → A: sword and bow like the reference: diagonally across the front of the body, handle in the hand, head up and out to the side; staff: upright (vertical) next to the hero.
- Q: What attack motion plays per weapon? → A: staff: only a slight scale-up and back, no movement in any direction; bow: a slight horizontal move and back to its place, no rotation and no vertical move; sword: a swing (rotation about the handle) with no horizontal or vertical movement. The no-weapon (fist) motion is unchanged.

### Session 2026-10-31 (Phase C, T039 second check with the user)

- Q: Which views does the hero use? → A: *(Superseded by "Phase C, art source change": the user rejected the Front-only view before it was approved.)*
- Q: How big is the weapon? → A: larger still than the second prototype, scaled up evenly (keeping the image's proportions); exact size by eye.
- Q: Which layer is the weapon on? → A: always the topmost layer of the hero; no hero part (face, head, hands…) ever covers it.

### Session 2026-10-31 (Phase C, art source change)

- Q: Which views and which art does the hero use? → A: the CraftPix 4-Direction packs are dropped ("not good in general"; a Front-only or side view is not wanted). The hero is drawn in a 3/4 view facing down-right, mirrored for down-left, from three CraftPix chibi packs the user owns: Armored Knight Chibi (Warrior; characters Medieval Knight, White Armored Knight, Templar Knight), Archer Chibi (Archer; Archer 1, 2, 3) and Shaman Chibi (Mage; Shaman 1, 2, 3).
- Q: Each character has one fixed outfit. How does gear change the look? → A: per slot, by theme and rarity, as before: the theme picks the pack (plate → Armored Knight, leather → Archer, cloth → Shaman), the rarity picks one of the pack's three characters: common and uncommon → the 1st, rare → the 2nd, epic and legendary → the 3rd. Order per pack: Armored Knight: Medieval Knight → White Armored Knight → Templar Knight; Archer: Archer 1 (bald, feather) → Archer 2 (hood) → Archer 3 (masked); Shaman: Shaman 3 (topknot) → Shaman 1 (antlers) → Shaman 2 (ram skull).
- Q: What does a hero look like with no gear, and what does an empty slot show? → A: each hero's base look is its own pack's 1st character (Warrior: Medieval Knight; Archer: Archer 1; Mage: Shaman 3); an empty slot shows that character's part for the slot. The hero's own pack also supplies its animations.
- Q: Which weapon art? → A: unchanged: the game's `dex_*.png` per weapon type, held in the hand (the T017 and T039 answers still apply).
- Q: Build a prototype of the new art before the spec? → A: no; write the spec directly, with by-eye checkpoints in Phase C.

### Session 2026-10-31 (Phase C, T052 check with the user)

- Q: Hero look and height, Walk, both facings, the +11 aura? → A: fine as built (48 px, `Walk`, mirror, aura unchanged).
- Q: What does a hero with **no armor** show? → A: a bare body, not the base character's armor: Warrior → Barbarian Warrior (CraftPix "Archer, Barbarian & Mage Chibi" pack 661390, a 4th pack, used only for this), Archer → Archer 3, Mage → Shaman 3 (its base character already). The armor slot's three parts (Body, Left Arm, Right Arm) come from that character; hands, legs, head and face stayed the base character's. The rest of the base look and the animations are unchanged. Handled as a small amendment in Phase C (no new Phase B round).
- Q: The weapon? → A: all three a bit smaller; the sword more horizontal; the handle placed so the weapon covers the palm; the staff higher (its bottom never below the hero's feet); the sword swing timed with the slash effect; the bow pops **forward** on an attack, not backwards; the item glow is never hidden by the hero: it is drawn above every hero part (run and lobby). Lobby framing is expected to follow from these.
- Q: The lobby idle? → A: too fast on the Character screen and the loop looks glitchy (fine in the run): slow it down and make the loop (and the blink) seamless.
- Q: Death animation and the Archer 1 comparison miss? → A: not judged yet (death is T027/T028); asked again at the Phase D gate.

### Session 2026-10-31 (Phase C, T056 re-check with the user)

- Q: Weapon placement? → A: sizes, sword angle, grips and the slash timing (arc 40 ms after the attack, synced with the swing) are fine. The **staff's bottom is exactly level with the hero's bottom** (feet line); the **bow is raised too** so its bottom is no lower than the feet.
- Q: Which glow goes above the hero? → A: only the **weapon's** glow is on top of everything. The **armor outline sits below the head** (the head and face cover it) and above the other parts.
- Q: The lobby idle at half speed? → A: rejected: it looks laggy (frames not smooth) and a bit too slow. It must be smooth (in-between poses, not held baked frames) and a little faster than half speed.
- Q: The weapon while walking? → A: the hand that holds the weapon (with its arm) does not swing with the walk, so the weapon stays still relative to the body; the attack swing always plays, also while walking.
- Q: The Archer's attack? → A: the bow's attack movement is not in sync with the attack (like the warrior's was): time it to the arrow's release, the same way as the sword (one shared timing value).
- Q: The death? → A: the result screen waits about 1.5 s after death (the Died clip, 500 ms, then the end pose held) so the death is visible (FR-029 amended: the screen appears about 1.5 s after death, not at the end of the clip).

### Session 2026-11-01 (Phase C, T056 second re-check with the user)

- Q: The T056 fixes (feet line, glow layers, smooth lobby idle, still arm while walking, bow sync, death delay)? → A: all good.
- Q: The bow? → A: turned more upright, close to the staff's angle, so it no longer covers the hero's eye. The grip need not be the bow's centre, but the bow must fully cover the palm, so the hand is hidden and the grip could be anywhere on the bow.
- Q: Full palm cover is not reachable at the bow's current size (42 px) with its bottom above the feet (it needs about 76 px; at the staff's 60 px about 95 %)? → A: keep today's size (42 px) and only turn it upright; place the handle for the best cover reachable at that size (about 82 %), some of the hand may show.
- Q: The weapon hand at Idle? → A: it should not move (or far less), the same as while walking: the weapon moving that much at idle looks wrong. Applies to every hero, in the run and in the lobby.
- Q: Can the weapon arm's position and rotation be adjusted? → A: yes: a per-weapon arm pose (offset and rotation of the arm about its shoulder, with the hand and weapon following) on top of the still pose; added at 0 (no visible change) so later tuning is a value change.

### Session 2026-11-01 (Phase C, faces and bare heads with the user)

- Q: The bow at 42 px, upright, and the still idle arm? → A: reasonable for now (accepted; the user tunes the bow by eye later).
- Q: Faces? → A: changing the helmet must not change the face (eyebrows, eyes, mouth, expression). Each hero's face is the same whatever gear is equipped: it comes from the hero's own head character below (its `Face 01`–`Face 03`), never from the helmet's character. A closed helmet with no face images (Templar Knight) still hides the face.
- Q: The head with no helmet? → A: Warrior → Barbarian Warrior (pack 661390), Archer → Archer Guy (pack 661390), Mage → Magician 2 (CraftPix "Magician Chibi" pack 781165, a 5th pack). Only their Head and Face images are used (plus the Barbarian's Body and arms, R19.10). Handled as a small amendment in Phase C, like T053.

### Session 2026-11-01 (Phase D gate)

- Q: The local pack comparison misses on Archer 1 Died@0.67 (colour 14.1 against the limit 12; the shape matches)? → A: accepted as a known miss; no fix.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A real, animated hero in the run (Priority: P1)

The player's hero is no longer a stack of drawn shapes. In a run the Warrior, Archer or Mage is a chibi character seen from a 3/4 view, facing down-right when moving right and down-left (the same art mirrored) when moving left, like Survivor.io. It breathes in place when standing still and walks or runs when moving. Each hero is recognisable without gear: the Warrior is the Medieval Knight, the Archer is Archer 1, the Mage is Shaman 3. An attack motion per weapon plays on the weapon in the hero's hand, and a hit still flashes the hero.

**Why this priority**: the hero is on screen the whole run; this is the core of the feature and everything else builds on it.

**Independent Test**: start a run with each hero with no gear equipped, move left, right, up and down and stand still, get hit, and compare the hero's look and motion with the pack's own preview frames.

**Acceptance Scenarios**:

1. **Given** a run with any hero, **When** the hero moves right, **Then** it is drawn in the pack's 3/4 view facing down-right and plays its locomotion animation on a loop; **When** it moves left, **Then** the same view is mirrored (facing down-left).
2. **Given** a hero moving straight up or down, or standing still, **Then** it keeps the last left/right facing; standing still plays Idle on a loop.
3. **Given** a hero moving almost straight up or down, **When** the horizontal part of the movement wobbles around zero, **Then** the facing does not flip back and forth every frame (a small horizontal dead zone before the facing changes).
4. **Given** a new or resumed run, **When** the hero appears, **Then** it faces down-right and plays Idle.
5. **Given** a hero with a weapon, **When** the basic attack fires, **Then** that weapon type's attack motion (FR-012) plays on the held weapon, and the body keeps playing Idle or locomotion (no body attack animation).
6. **Given** a hero that takes damage, **When** the hit flash plays, **Then** every visible part of the hero is tinted for the same duration as today's flash, then returns to normal.
7. **Given** any hero facing either way, **Then** its hitbox is centred on the hero as it was before this feature, and its speed, stats and every combat number are exactly as before.
8. **Given** the three heroes side by side with no gear, **Then** each shows its base character (Medieval Knight, Archer 1, Shaman 3), so they are told apart at a glance.

---

### User Story 2 - Gear changes the hero's look (Priority: P1)

What the hero wears shows on the hero. A plate helmet puts a knight's helmet on the head; leather armor puts an archer's tunic and sleeves on the body; cloth gloves, boots and so on likewise. Better gear looks better: common and uncommon items show a pack's 1st character's part, rare items its 2nd, epic and legendary items its 3rd. The equipped weapon (sword, bow or staff) is always in the hero's hand. Any hero can wear any piece, so a Warrior in a cloth robe shows a shaman's robe on the knight's body. The look is the same in the run and on the Character screen.

**Why this priority**: gear is the game's main progression, and seeing it on the hero is the main reason for the new art.

**Independent Test**: equip each class gear item at each rarity on a hero and check that the matching slot shows the expected pack and character, in the run and in the lobby; unequip it and check the slot falls back to the hero's base character.

**Acceptance Scenarios**:

1. **Given** an equipped helmet, armor, gloves or boots item, **When** the hero is drawn, **Then** its slot shows the parts of the pack chosen by the item's theme (plate → Armored Knight, leather → Archer, cloth → Shaman) and of the character chosen by its rarity (FR-011), per the slot-to-part table in FR-011.
2. **Given** an equipped weapon, **When** the hero is drawn, **Then** the hand holds the game's weapon art for that weapon type (sword, bow or staff; the same at every rarity), and the weapon follows the hand through every frame of every animation.
3. **Given** a part from another character (for example a Shaman head on the Warrior), **Then** it sits on the wearer's body as it does on its own character (no gap, overlap or offset visible by eye), in every frame.
4. **Given** an empty helmet, armor, gloves or boots slot, **Then** that part of the hero shows the hero's base character's part; **Given** an empty weapon slot, **Then** the hero holds nothing (bare hands).
5. **Given** an equipped helmet, **Then** the head is the helmet character's (hair or headgear included) and the face stays the hero's own face character's (Clarifications "Phase C, faces and bare heads", research R19.13); **Given** a helmet whose character has no face (Templar Knight, closed visor), **Then** no face is drawn.
6. **Given** an equipped amulet or ring, **Then** the hero's look does not change.
7. **Given** a hero whose gear changes in the lobby, **When** the next run starts, **Then** the run shows the same looks as the Character screen.
8. **Given** any item, **Then** no rarity colour tint is applied to its art (rarity shows through the character choice and the existing UI only).

---

### User Story 3 - The hero on the Character screen and in the hero carousel (Priority: P2)

On the Character screen the hero stands in the 3/4 view facing down-right in its current gear, breathing (Idle) and blinking now and then, sharp on a phone's high-density screen. The paper doll's drawn body is gone. In the hero carousel each hero card shows a still portrait of that hero in their own current gear, the whole hero (with the held weapon) scaled down to fit, in place of today's glyph.

**Why this priority**: the lobby is where players look at their gear; the run must work first, the lobby follows.

**Independent Test**: open the Character screen for each hero, equip and unequip items, and watch the hero update; open the carousel and check each portrait shows that hero's gear.

**Acceptance Scenarios**:

1. **Given** the Character screen, **When** it opens, **Then** the selected hero is drawn facing down-right, playing Idle on a loop with Idle Blinking every few seconds, in its current gear, crisp at the device's pixel ratio.
2. **Given** the Character screen, **When** the player equips or unequips an item, **Then** the drawn hero updates to the new look without reopening the screen.
3. **Given** the hero carousel, **Then** each hero's card shows a still portrait facing down-right (the whole hero, scaled down to fit) of that hero in that hero's current gear, and the portrait is redrawn only when that hero's gear changes.
4. **Given** the Character screen, **Then** the drawn hero exposes the hero id, the look of each slot, the glow step of the weapon and armor, and the aura step as data attributes, so automated tests can check them without reading pixels.
5. **Given** the hero art has not finished loading, **When** the Character screen or carousel is shown, **Then** the hero's space keeps its size (no layout jump) and the hero appears once loaded.

---

### User Story 4 - The upgrade glow on the new art (Priority: P2)

The +6 to +15 upgrade glow from feature 010 stays exactly as the player knows it (same steps, colours, pulse and +11 aura), but now it outlines the new armor parts and the held weapon, in the run and on the Character screen.

**Why this priority**: high upgrades are a long-term goal and their glow must not be lost; it is a port of existing behaviour, not new design.

**Independent Test**: equip a weapon and an armor at each glow step (+6 to +15) and check the outline in the run and on the Character screen, at a late stage with a full crowd.

**Acceptance Scenarios**:

1. **Given** an armor at a glow step, **When** the hero is drawn in the run, **Then** a glow of that step's colour and pulse outlines the hero's armor parts (body and both arms) only, follows them on every frame and at both facings, and is never clipped at the edge.
2. **Given** a weapon at a glow step, **Then** the held weapon is outlined in that step's colour and pulse and the outline follows the weapon through the attack motion.
3. **Given** a weapon and an armor both glowing, **Then** the hero uses at most two glow effects in the run, as today.
4. **Given** a glowing item whose upgrade level changes within the same glow step, **Then** the glow is not rebuilt; it is rebuilt only when the step changes or, for the weapon, when the weapon type changes (the outline must fit the new weapon art).
5. **Given** helmet, gloves, boots, amulet or ring at any level, **Then** they do not glow (feature 010 rules unchanged).
6. **Given** a +11 or higher item, **Then** the aura behaves exactly as in feature 010, in the run and on the Character screen.
7. **Given** the Character screen, **Then** the glowing weapon and armor parts show a soft outline in the same step colours and pulse as the run.

---

### User Story 5 - The hero dies on screen (Priority: P3)

When the hero's health runs out, the run stops, the hero plays its Dying animation (about half a second), and then the result screen appears. The player sees the hero fall instead of a sudden cut.

**Why this priority**: a nice touch that completes the art, but the run works without it.

**Independent Test**: let the hero die in a run and time the result screen; end a run by quitting and by winning and check no death animation plays.

**Acceptance Scenarios**:

1. **Given** a run, **When** the hero's HP reaches 0, **Then** the run's result (time, kills, rewards, victory = false) is fixed at that moment, enemies, spawns, the stage timer and pickups stop, the hero plays Dying once with its current facing, and the result screen appears after the animation ends.
2. **Given** a run that ends by the player quitting or by victory, **Then** no Dying animation plays and the result screen timing is unchanged.
3. **Given** the Dying animation is playing, **Then** the hero takes no more damage, collects nothing, and the player cannot act; the result is the same as if the screen had appeared at once.
4. **Given** the app is closed or reloaded during the Dying animation, **Then** the run's result is not lost or changed compared with what happens today when the app is closed at the moment of death.

---

### User Story 6 - Rebuilding the hero assets from the packs (Priority: P1)

The developer keeps the raw CraftPix packs outside the repo, points a build script at them, and gets the hero assets the game ships (part tables and atlases). The repo records where the art came from and under what licence. The assets stay small, and a test fails if they grow past the budget.

**Why this priority**: every other story uses the assets this produces; the licence record and the size budget protect the project.

**Independent Test**: run the build script with the packs' path set and check that it writes the expected outputs; run the unit tests and check the size budget test; read the licence note.

**Acceptance Scenarios**:

1. **Given** the packs' path in an environment variable, **When** the developer runs the build script, **Then** it writes, per hero, a part table for Idle, the locomotion animations (Walking, Running) and Dying at 15 frames per second, plus Idle Blinking, and a run atlas and a lobby atlas holding the parts of all nine gear characters and the bare characters (R19.10, R19.13) that the looks use.
2. **Given** the environment variable is missing or points to the wrong folder, **When** the script runs, **Then** it stops with a clear message naming the variable and the expected pack folders, and writes nothing.
3. **Given** the repo, **Then** it contains only the build output, not the raw packs or their source files, and a note records the three source packs and the licence terms (commercial use with paid currency and changes allowed; no sharing of the source files; no AI training on the assets).
4. **Given** the shipped hero assets, **When** the unit tests run, **Then** a size-budget test fails if their total is above 1 MB.
5. **Given** the raw packs are present locally, **When** the developer runs the local comparison check, **Then** frames drawn from our part tables are compared with the pack's own rendered frames of each hero's base character; in CI, without the packs, the check is skipped.

---

### Edge Cases

- **Templar Knight head**: its character has no face images (the closed visor is drawn on the head); with that head the Face slot is hidden in every clip.
- **Head sizes**: the characters' head images come in two canvas sizes (480 and 600 px; larger hats and hoods); a swapped head is aligned as on its own character (FR-011a), so it never floats or sinks.
- **Cross-pack gear**: any hero can wear any item (stats do not depend on the hero); all nine characters share one rig layout (8 bones, the same parts), and parts are aligned per image (FR-011a). Each hero keeps its own pack's animations (the Archer rig's proportions differ slightly from the other two).
- **Facing**: the art faces right; facing left is a horizontal mirror of the whole hero (parts and weapon together). The run does not use Idle Blinking. The lobby always faces right.
- **Gear change during a run**: gear cannot change during a run today; if a look changes (for example on run resume), the hero is redrawn with the new looks without restarting the scene.
- **Run resume**: a resumed run draws the hero with its current gear, facing right in Idle until it moves.
- **Death in a boss arena or during an event**: Dying plays the same way; the arena and event visuals stop with the rest of the world.
- **Hit flash during an attack or with a glow**: the tint applies to all parts including the weapon; the glow outline is not tinted.
- **Very large crowds**: the hero's look must not depend on the number of enemies; the hero's drawing cost per frame is fixed.
- **Asset load failure in the lobby**: the Character screen and carousel stay usable (equip, unequip, stats) with an empty hero area.
- **Enemies**: the goblins keep their own front/side/back art; only the hero uses the 3/4 view in this feature.

## Requirements *(mandatory)*

### Functional Requirements

**Art source and licence**

- **FR-001**: The hero art MUST come from three CraftPix chibi packs the user owns: Armored Knight Chibi 2D Game Sprites (Warrior), Archer Chibi 2D Game Sprites (Archer) and Shaman Chibi Character Sprites (Mage), three characters each. The CraftPix 4-Direction packs are no longer used.
- **FR-002**: The raw packs MUST stay outside the repository. Only the build output is committed.
- **FR-003**: The repository MUST contain a note recording the three source packs (names and CraftPix ids 789901, 341176, 444508) and the licence terms that apply: commercial use in a game with paid currency is allowed, changes to the art are allowed, sharing the source files is not, and AI training on the assets is not.

**Asset build**

- **FR-004**: A build script, run by hand and not in CI, MUST read the raw packs from a folder given by an environment variable and stop with a clear error, writing nothing, if the variable is missing or a pack or character folder is not found.
- **FR-005**: For each hero, the script MUST sample that hero's base character's rig at 15 frames per second for Idle, Walking, Running and Dying, plus Idle Blinking (used by the lobby), and write one part table per hero: for every frame, each part's position, angle, scale, opacity and drawing order and the face expression shown, plus the bounding boxes the run and lobby need.
- **FR-006**: The script MUST read, for each of the nine gear characters and the bare characters (R19.10, R19.13), where its own rig places each of its part images relative to the part's bone, so that a part worn by another hero is aligned as on its own character (FR-011a).
- **FR-007**: The script MUST pack a run atlas (sources at about twice the hero's on-screen height) and a lobby atlas (sized for a 2× pixel ratio), each holding every part image the looks in FR-011 use (body, head, arms, hands, legs of the nine gear characters, plus the bare characters' body, arms, heads and faces; faces only from the three face characters, R19.10, R19.13); the packs' weapon and effect images are left out.
- **FR-008**: Each shipped asset file MUST exist once and be referenced by the run and the lobby from one shared list of asset URLs (no copy per side); the part tables are used by both.

**Hero in the run**

- **FR-009**: In the run the hero MUST be drawn from its parts (about 10 part sprites plus the weapon), each placed every frame from the part table for the current animation and time, with no per-frame memory allocation.
- **FR-010**: The hero MUST be drawn in the packs' 3/4 view facing right when the last horizontal movement was to the right and mirrored horizontally (parts and weapon together) when it was to the left, with a small horizontal dead zone so the facing does not flicker; moving straight up or down and standing still keep the last facing; a new or resumed hero faces right. When standing still the hero plays Idle; when moving it plays the locomotion animation chosen by eye (Walking or Running). The run never plays Idle Blinking, attack, Hurt, jump, slide or kick body animations.
- **FR-011**: Each equipped slot MUST show these parts, from the pack chosen by the item's theme (plate → Armored Knight, leather → Archer, cloth → Shaman) and the character chosen by rarity (common, uncommon → 1st; rare → 2nd; epic, legendary → 3rd):

  | Pack | 1st | 2nd | 3rd |
  |------|-----|-----|-----|
  | Armored Knight (plate) | Medieval Knight | White Armored Knight | Templar Knight |
  | Archer (leather) | Archer 1 | Archer 2 | Archer 3 |
  | Shaman (cloth) | Shaman 3 | Shaman 1 | Shaman 2 |

  | Slot | Parts shown |
  |------|-------------|
  | Helmet | `Head` (the face is always the hero's own face character, `HERO_FACE_LOOK`; hidden under the Templar Knight, R19.13) |
  | Armor | `Body` + left and right `Arm` |
  | Gloves | Left and right `Hand` |
  | Boots | Left and right `Leg` |
  | Weapon | Not a pack part: the game's weapon art for the weapon type (`dex_sword.png`, `dex_bow.png`, `dex_staff.png`), at every rarity |
  | Amulet, Ring | Nothing |

  An empty gloves or boots slot shows the hero's base character's parts for that slot (FR-013); an empty armor slot shows the bare body (`HERO_BARE_ARMOR_LOOK`, R19.10) and an empty helmet slot the bare head (`HERO_BARE_HEAD_LOOK`, R19.13); an empty weapon slot shows bare hands.
- **FR-011a**: A part image worn by a hero other than its own character MUST be drawn aligned to the wearer's bone as its own character's rig aligns it, so heads of either canvas size and parts from another pack sit correctly in every frame.
- **FR-012**: The weapon MUST be drawn in the hand at all times when one is equipped, placed from the holding hand's transform every frame, with the image's handle point on the hand and a per-weapon-type angle, size and offset chosen by eye (the packs' weapon images are not used). The holding hand (by default the near hand, drawn in front of the body) is chosen by eye. The weapon is held as at the T039 check: sword and bow diagonally across the front of the body (head up and out), the staff upright next to the hero; scaled evenly, size by eye; the weapon is always the topmost layer of the hero (no part ever covers it). The attack motion per weapon type MUST be: sword: a rotation about the handle only (no horizontal or vertical movement); bow: a slight horizontal move and back (no rotation, no vertical move); staff: a slight scale-up and back only; no weapon: today's fist motion. The weapon and its motion mirror with the hero's facing.
- **FR-013**: Each hero's base look MUST be its own pack's 1st character: Warrior → Medieval Knight, Archer → Archer 1, Mage → Shaman 3. The hero's animations come from that character's rig.
- **FR-014**: The packs' weapon images (`Sword`, `Bow`, `Arrow`) and slash effects MUST NOT be drawn.
- **FR-015**: The hit flash MUST be a tint on all of the hero's parts, with today's timing.
- **FR-016**: The hero's on-screen height MUST be about 48 px (final value chosen by eye on the new art); its hitbox (13 px) MUST stay centred on the hero at both facings as before this feature (the current build moves it 26 px to the right when the hero faces left; that is a bug to fix), and its speed and every stat and balance number MUST stay unchanged.
- **FR-017**: A look MUST be defined as data: a character's set of part images per slot. Adding a new look later (another chibi character from the same series) needs new data and images and the look's id added to the shared look list and the build's folder map, but no change to the run or lobby code.
- **FR-018**: No rarity colour tint is applied to the hero art.

**Upgrade glow**

- **FR-019**: The feature 010 glow rules MUST stay unchanged: only the weapon and armor glow, each in its own level's step (+6 to +15) with 010's colours and pulse; a glow is rebuilt only when its step changes or, for the weapon, when the weapon type changes; the +11 aura is unchanged.
- **FR-020**: In the run, the armor glow MUST outline only the hero's armor parts (body and both arms): a glow copy of those parts, updated in the same step that places the hero's parts, mirrored with the hero, sized from the baked bounding box before the glow is turned on, and drawing only the glow (not a second copy of the parts).
- **FR-021**: In the run, the weapon glow MUST outline the held weapon art.
- **FR-022**: The hero MUST use at most 2 glow effects in the run (one for the weapon, one for the armor), as today.

**Lobby**

- **FR-023**: The mapping from gear to looks, the frame lookup and each hero's base look MUST live in one shared module with no Phaser or Vue dependency, used by both the run and the lobby, so both always show the same looks.
- **FR-024**: The Character screen MUST draw the selected hero with the lobby atlas at the device's pixel ratio, facing right, playing Idle on a loop with Idle Blinking every few seconds (a randomised interval of a few seconds); the whole hero, feet and held weapon included, MUST be visible above the hero's name label.
- **FR-025**: The Character screen glow MUST be a soft outline of the glowing weapon and armor parts in 010's step colours and pulse (from the shared style tokens); the aura stays as today.
- **FR-026**: The new Character screen hero MUST replace the drawn paper-doll body and the per-part drawing component (and that component's tests), and the Character screen MUST expose the hero id, the look of each slot and the weapon and armor glow steps on the drawn hero, and the aura step on the aura layer, as data attributes.
- **FR-027**: The hero carousel MUST show, for each hero, a still frame facing right of that hero in that hero's current gear, the whole hero (with the held weapon) scaled down to fit the portrait box (no crop), in place of the glyph portrait, redrawn only when that hero's gear changes.
- **FR-028**: While the hero art loads, the Character screen and the carousel cards MUST keep the hero area's size; if the art fails to load, both screens stay usable (empty hero area, no glyph, no error).

**Death**

- **FR-029**: When the hero's HP reaches 0 in a run, the run's result MUST be fixed at that moment and the world MUST stop (enemies, spawns, stage timer, pickups, damage); the hero MUST play Dying once (the pack's length, about 0.5 s) with its current facing; the result screen MUST appear about 1.5 s after the death (`DEATH_SCREEN_DELAY_MS`), with the hero holding Dying's end pose after the animation (Clarifications "Phase C, T056").
- **FR-030**: A run that ends by quitting or by victory MUST NOT play Dying, and its result screen timing MUST stay as today.
- **FR-031**: Closing or reloading the app during the Dying animation MUST NOT lose or change the run's result compared with today's behaviour at the moment of death.

**Size and performance**

- **FR-032**: The shipped hero assets (atlases and part tables) MUST total under 1 MB, counting images at file size and part tables at gzipped size; a unit test MUST fail above 1 MB. The atlases are WebP at quality 90.
- **FR-033**: On an iPhone 11, on a late stage with a full crowd and with a weapon and an armor both at +15, the run MUST show no frame-rate drop compared with the build before this feature in the same scenario (measured over 30 s with the dev frame timings: mean frame time within 0.5 ms and p95 within 1 ms of the old build).
- **FR-034**: The run canvas resolution MUST stay as today (drawing the run at 2× belongs to the graphics quality feature).

**Tests and docs**

- **FR-035**: Unit tests MUST cover the gear → look mapping (every class gear item at every rarity, empty slots, amulet and ring, weapons by type to the weapon art), the part alignment of swapped images, the frame lookup (facing from movement including the horizontal dead zone, animation by state, looping, Dying playing once), the hitbox staying centred at both facings, and the size budget. The glow tests MUST be updated to the new glow targets. The boundary tests MUST cover the shared rig module's purity.
- **FR-036**: A comparison of frames drawn from our part tables against the pack's own rendered frames of each hero's base character MUST be available locally and MUST be skipped in CI when the packs are not present.
- **FR-037**: End-to-end tests MUST check that after the hero dies the result screen appears only after the Dying animation, and existing tests that wait for the result screen after a death MUST be updated for the new timing.
- **FR-038**: `docs/vision.md` MUST be updated: §3 (where we are today), the roadmap step 9 wording (hero art done; what remains: richer glow, more looks, enemy art, item icons), and a decision-log row for this feature's choices (including the change of art source).

### Key Entities

- **Hero pack**: one of the three chibi packs (Armored Knight, Archer, Shaman), with three characters. Its 1st character's rig gives the hero of that pack its animations; all three characters supply gear looks.
- **Character**: one of the nine characters (Medieval Knight … Shaman 2): a set of part images (body, head, faces, arms, hands, legs) with their placement on the rig's bones.
- **Part table (baked rig)**: per hero, per animation, per frame at 15 fps: each part's position, angle, scale, opacity and drawing order and the face expression; plus bounding boxes. Read by the run and the lobby.
- **Part**: one image of a character (body, head, face, arm, hand, leg), named by its rig slot, with its own alignment to its bone.
- **Look**: what one slot shows: one character's part images for that slot. Chosen from the equipped item by theme (pack) and rarity (character). The weapon's look is the weapon type's art (sword, bow, staff), not a pack part.
- **Atlas**: a packed image of parts plus its frame map; one for the run and one for the lobby (2×).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In a run, each of the three heroes is drawn from the new art in the 3/4 view, facing right or mirrored left with the movement, with Idle when still and the locomotion animation when moving, and the facing never flickers when moving almost straight up or down (checked by a unit test of the facing rule and by eye).
- **SC-002**: For every class gear item (15 items: 3 weapons and 12 helmet, armor, gloves and boots items) at each of the 5 rarities, the slot shows the expected pack and character (weapons: the weapon type's art), in the run and on the Character screen (75 cases covered by unit tests; spot-checked by eye).
- **SC-003**: The shipped hero assets total under 1 MB, against 4.9 MB for the goblin sheets; the size test enforces it.
- **SC-004**: On an iPhone 11, at a late stage with a full crowd and a +15 weapon and armor, the frame rate is not lower than the previous build's in the same scenario.
- **SC-005**: After the hero dies, the result screen appears after the Dying animation (about 0.5 s later than today) and never before it; quitting and victory keep today's timing.
- **SC-006**: Frames drawn from our part tables match the pack's own frames of each hero's base character closely enough that the user sees no difference by eye in the local comparison (pose, part order); the weapon is not compared (it is the game's own art). Swapped parts look aligned by eye.
- **SC-007**: No change in any combat or progression number: all existing balance, stats and server tests pass unchanged, and the hero's hitbox stays 13 px and centred at both facings.
- **SC-008**: The glow at each step from +6 to +15 looks as in feature 010 (colours, pulse, steps, aura) on the new art, using at most 2 glow effects on the hero in the run.

## Assumptions

- The user owns the three chibi packs (unzipped in `~/Downloads`: `craftpix-789901-armored-knight-chibi-2d-game-sprites`, `craftpix-341176-archer-chibi-2d-game-sprites`, `craftpix-net-444508-shaman-chibi-character-sprites`); they are under the same CraftPix file licence as the dropped packs, which allows this use. The repository is private.
- Feature numbering: this feature takes number 017; the enemy types previously planned as "feature 017" stay on hold and get a later number.
- Stats do not depend on the hero (feature 009), so any hero can equip any item; the art supports it because all nine characters share one rig layout.
- An empty weapon slot is today's bare-fist fallback; "the weapon is always visible" means an equipped weapon is always drawn in the hand, not that a weapon is drawn when none is equipped.
- A common or uncommon item of a hero's own theme looks the same as the hero's base character for that slot (both are the pack's 1st character); this follows from the agreed mapping.
- Values chosen by eye at checkpoints and shown to the user: Walking or Running as the locomotion animation, the hero's on-screen height (about 48 px), the holding hand, and each weapon type's handle point, angle, size and offset in the hand.
- The build script uses an image-processing package as a development-only dependency; it is not shipped to players.
- The pack's own rendered frames, used by the local comparison, are part of the raw packs outside the repo.
- The data may be wiped (sole player, pre-beta); in any case this feature changes no player state, server code or saved data, so no migration is needed.
- iPhone 11 performance is checked by the user on the device against the current build, with the existing dev frame timings.

## Out of Scope

- Roadmap step 9 items: halo, flowing energy and sparks on the glow; more gear looks (more characters from the chibi series, recolours); new enemy art (for example moving the goblins to the chibi series' 3/4 view); item icons in inventory tiles.
- The low/high graphics quality setting and drawing the run at 2× resolution (own feature).
- The enemy types previously planned as feature 017.
- Attack, Hurt, jump, slide and kick body animations.
- A separate small ticket right after this feature: shrink the goblin sheets with the same build script and delete the unused `src/assets/enemies/orcs/` copy.
