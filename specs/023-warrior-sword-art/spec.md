# Feature Specification: Fire Slash Art for the Sword's Basic Attack

**Feature Branch**: `023-warrior-sword-art` (created by the user)

**Created**: 2026-11-02

**Status**: Draft

**Input**: User description: "Feature 023: Attack art, slice 3 — the Warrior's sword basic attack." Agreed design input from the pre-Phase A discussion (2026-11-02, memory note `project_next_feature_023_sword.md`): the drawn wedge (flat fill and outline) that the sword's basic attack shows today is replaced by the CraftPix Free Magic Slash Effects pack 837255 (`craftpix-net-837255-free-magic-slash-effects-asset-pack`), `Fire Slash/PNG/Fire Slash_Frame_01.png` … `Fire Slash_Frame_12.png` (12 frames, 800×600: build-up in frames 1–4, peak, ember fade in frames 5–12), in its own colours; it is turned to the aim and fitted to the cleave wedge (90° arc, 90 px range) so what is drawn matches what is hit; it is mirrored with the hero's facing so it sweeps the same way as the held sword's swing; it starts when the sword starts to slash and plays all 12 frames once at about 40 fps (about 300 ms); every enemy and boss the cleave hits shows feature 019's blood splash, spraying away from the hero; gameplay does not change; the art goes through feature 018's effects build into the committed effects atlas within its budget; no allocation per swing. Out of scope: Titan's Cleave (the Warrior's special skill), the no-weapon punch (keeps its drawn arc), balance retuning, other weapons.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The sword swings a fire slash (Priority: P1)

A player whose hero holds a sword (normally the Warrior) starts a run. Every basic attack now shows a hand-drawn fire slash that builds up, flares and breaks into embers in front of the hero, in the direction of the attack, instead of a flat pale wedge with an outline. The attack hits exactly as before: same enemies, same damage, same push-back, same moment, same rate.

**Why this priority**: it is the visible point of the feature; next to the 017 hero art, the 018 lightning and the 019 arrows, a flat drawn wedge no longer reads as a sword strike.

**Independent Test**: start a run with a sword-holding hero among enemies; attack while moving in several directions and compare the enemies hit, damage numbers, push-back and attack rate with the build before this feature.

**Acceptance Scenarios**:

1. **Given** a hero holding a sword, **When** the basic attack fires, **Then** the fire slash animation plays once in front of the hero, through its 12 frames in order, and disappears; the flat wedge fill and outline drawn today are not shown.
2. **Given** any sword attack, **When** the slash plays, **Then** it is in the art's own colours (no tint by weapon level, rarity, hero or crit), and a critical attack's slash looks the same as a normal one.
3. **Given** the hero aims in any direction (right, left, up, down and in between), **When** the attack fires, **Then** the slash is turned to that direction and covers the area the attack hits: its outer edge lies at about the attack's reach and it spans about the attack's arc.
4. **Given** the hero faces right and then left, **When** each attack fires, **Then** the slash sweeps the same way as the held sword's swing in that facing (it is mirrored with the hero, never sweeping against the sword).
5. **Given** the same run state, **When** the sword attacks, **Then** the enemies and bosses hit, the damage, crit rolls, push-back, the moment damage lands, the sword's swing and the time between attacks are the same as before this feature.
6. **Given** a hero with no weapon (punch), **When** it attacks, **Then** it looks as it does today.

---

### User Story 2 - The slash keeps time with the sword's swing (Priority: P1)

The slash appears when the held sword starts its slashing motion, flares as the blade passes, and its embers die away shortly after the sword has come back, so the effect and the swing read as one strike.

**Why this priority**: a slash that appears before the sword moves, or lingers long after, looks detached from the hero.

**Independent Test**: watch single attacks at normal and reduced game speed (and paused) and check by eye that the slash starts with the sword's slash, and through a unit test that it starts at the slash start and lasts its set time.

**Acceptance Scenarios**:

1. **Given** a sword attack, **When** the swing begins, **Then** the slash first shows when the sword starts to slash (after the swing's wind-up), not before.
2. **Given** a sword attack, **When** the slash plays, **Then** it plays all 12 frames once at about 40 frames per second (about 300 ms) and is gone well before the next attack.
3. **Given** the game is paused or its speed is changed while a slash plays, **When** time passes, **Then** the slash freezes while paused and plays faster or slower with the game speed.

---

### User Story 3 - Sword hits show a blood splash (Priority: P2)

Every enemy and boss the sword hits shows the same small blood splash the bow's arrows show since feature 019, spraying away from the hero.

**Why this priority**: it gives each hit weight and keeps the three weapons' hits consistent; the slash alone already carries the feature.

**Independent Test**: swing into a group of enemies and a boss; check that each one hit shows one splash spraying away from the hero.

**Acceptance Scenarios**:

1. **Given** a sword attack that hits one or more enemies or bosses, **When** the damage lands, **Then** each one hit shows one blood splash at its position, sprayed in the direction from the hero to it, at the same size and speed as the bow's hit splash.
2. **Given** a sword attack that hits nothing, **When** it fires, **Then** no splash is shown.
3. **Given** a swing into a large crowd so that the splashes would exceed the free splash slots, **When** the damage lands, **Then** the extra splashes are skipped, and every hit still deals its damage, kills, drops and damage numbers.

---

### Edge Cases

- A new attack while the previous slash's embers are still showing (e.g. after an attack-speed bonus shortens the time between attacks): both play; the new one does not cut the old one short, unless no slash slot is free, in which case the new slash is skipped (damage still lands).
- The run ends, the hero dies or the scene restarts while a slash or splash plays: all are freed and none carry into the next run.
- The hero stands still: the slash points along the last movement direction, as the attack already aims today.
- An enemy right on the hero's position (hit without an angle check today): it still shows a splash; its spray direction falls back to the attack's aim direction.
- The sword's reach or arc is changed by a tuning value later: the slash's fit follows the attack's reach and arc rather than fixed numbers.

## Requirements *(mandatory)*

### Slash look

- **FR-001**: The sword's basic attack MUST play the pack's 12 Fire Slash frames (`Fire Slash/PNG/Fire Slash_Frame_01.png` … `Fire Slash_Frame_12.png`) instead of today's drawn wedge (fill and outline); the drawn wedge MUST no longer be shown for the sword.
- **FR-002**: The slash MUST keep the art's own colours; it MUST NOT be tinted per weapon level, rarity, hero or crit, and a crit's slash MUST look the same as a normal one.
- **FR-003**: The slash MUST be turned to the attack's aim direction and fitted to the attack's wedge: its outer edge at about the attack's reach and spanning about its arc, so what is drawn matches what is hit. The fit follows the attack's reach and arc values; the exact size and position are tuning values chosen by eye.
- **FR-004**: The slash MUST be mirrored with the hero's facing so that it always sweeps the same way as the held sword's swing, at every aim angle.
- **FR-005**: The slash MUST be drawn above the enemies and the hero (as today's wedge) and below the damage numbers.

### Timing

- **FR-006**: The slash MUST first show when the sword starts to slash (the end of the swing's wind-up, the same timing value the swing uses) and MUST play its 12 frames once, in order, at about 40 frames per second (about 300 ms), then disappear. The frame rate is a tuning value chosen by eye.
- **FR-007**: The sword's swing, the moment damage lands (at once, as today) and the time between attacks MUST NOT change.

### Hit splash

- **FR-008**: Each enemy and boss hit by the sword's basic attack MUST show one hit splash from feature 019's splash (the same art, size, speed and pool) at its position, sprayed along the direction from the hero to it (falling back to the aim direction when it is on the hero's position).
- **FR-009**: The no-weapon punch MUST NOT show the splash and MUST keep today's look.

### Gameplay

- **FR-010**: Targeting (reach, arc, aim), damage, crit rolls, push-back, the boss rules, cooldown and damage numbers MUST NOT change.

### Performance

- **FR-011**: Slashes MUST come from a fixed pool created once when the run scene is set up; firing an attack, playing a slash and ending it MUST NOT create or destroy game objects, tweens or textures, nor allocate per attack or per frame. (Today's sword wedge creates a drawn object and a tween on every attack; that goes away.)
- **FR-012**: When the slash pool or the splash pool has no free entry, that visual MUST be skipped; damage, kills, drops and damage numbers MUST still happen.
- **FR-013**: Slashes MUST play on the game clock: hidden until their start, frozen while paused, scaled with the game speed, and all freed when a run ends or the scene restarts.

### Assets

- **FR-014**: The 12 Fire Slash frames MUST be added as one entry to feature 018's effects build list and come from the one effects atlas; the build, its failure modes and its committed output stay as in feature 018.
- **FR-015**: The committed effects assets MUST stay within the existing 256 KB effects budget (checked by the existing budget test, updated for the new frames).
- **FR-016**: The effects sources file MUST name the new pack (`craftpix-net-837255-free-magic-slash-effects-asset-pack`, CraftPix id 837255), the files used, their build scale and the CraftPix file licence.

### Key Entities

- **Fire slash**: the 12-frame slash animation in the effects atlas, played from a fixed pool for each sword attack, turned to the aim, mirrored with the hero's facing and fitted to the attack's wedge.
- **Hit splash**: feature 019's 8-frame blood splash, reused unchanged, now also played for sword hits.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In a run with a sword-holding hero, 100% of sword attacks show the fire slash (while slash slots are free) and none show the old drawn wedge.
- **SC-002**: For the same seed and inputs, the enemies hit, damage values, crits, push-back and attack times are identical to the build before this feature (existing attack tests pass unchanged in behaviour).
- **SC-003**: At aim angles of 0°, 45°, 90°, 180° and in between, in both facings, the slash's turn and mirroring place its sweep over the attack's wedge and in the same sweep direction as the sword (placement unit test and by eye).
- **SC-004**: The slash first shows at the sword's slash start and is gone within about 300 ms (± one frame) of game time, frozen while paused (unit test on the game clock).
- **SC-005**: 100% of sword hits show a splash while splash slots are free; after the run scene is set up, 1,000 sword attacks and their hits create zero new game objects, tweens or textures.
- **SC-006**: With 3,000 enemies on an iPhone 11-class device, the average frame time with the sword attacking is within 2% of the build before this feature.
- **SC-007**: The committed effects assets total 256 KB or less, enforced by the budget test.

## Assumptions

- The Fire Slash frames share one canvas (800×600) and line up with each other, so they play in place without per-frame offsets; the build trims them while keeping that alignment (as feature 018 does for the lightning frames).
- In the source frames the crescent's bulge points left; planning measures the art's forward direction, its sweep direction and the point the wedge's centre maps to, and the slash is turned and mirrored from those values.
- The art's curve is not an exact circle arc; "fitted to the wedge" means a close match chosen by eye, not a pixel-exact one. A slight overhang or gap at the ends is acceptable.
- The attack still aims along the hero's last movement direction (unchanged); the hero's facing (left or right) is the one the held sword is drawn in.
- The splash is played at the struck enemy's or boss's position (where its damage number shows), reusing 019's splash system and pool as they are; its pool size is not raised unless planning shows sword swings into crowds starve the bow's splashes (then a tuning change only).
- The pack's licence (`license.txt`) points to the CraftPix file licence at https://craftpix.net/file-licenses/, the same terms as the packs already used.
- The effects atlas page may grow to fit the 12 slash frames, within the atlas size limit and the budget; the frames are built at a scale close to the drawn size (about the wedge's 180 px width across).
- The punch keeps its drawn arc as it is today; moving its per-attack drawn object onto a pool is not required by this feature.
- Titan's Cleave keeps today's drawn ring; its art is a later feature (possibly the same pack's Ultimate Slash).
