# Feature Specification: Lightning Art for the Staff's Basic Attack

**Feature Branch**: `018-mage-lightning-art` (to be created by the user; the session started on `017-hero-art`)

**Created**: 2026-11-01

**Status**: Draft

**Input**: User description: "Feature 018: Attack art, slice 1 — the mage's basic attack lightning beam, plus a small effects-art pipeline that later attack and skill art will reuse." Agreed design input from the pre-Phase A discussion (2026-11-01, memory note `project_next_feature_attack_skill_art.md`): the drawn line of today's staff bolt is replaced by the CraftPix lightning art `Explosion_7/3` (6 frames, a vertical cyan lightning column with no tip and no impact), laid from start to target for the first bolt and every chain hop and played once at about 30 fps; the art keeps its own cyan; timing, targeting, damage, range, cooldown and chain rules do not change; the beam starts at the top of the held staff instead of the hero's position; today's impact halo stays (same shape and size) but turns cyan; no splash and no tip from the pack; no allocation per attack (fixed pools, one atlas, a visual is skipped when its pool is empty); a small separate effects atlas build with its own 256 KB budget, committed like the hero atlases. Out of scope: warrior and archer attack art, all special skill art, a staff-pulse cast timing, crit visuals, graphics-quality settings.

## Clarifications

### Session 2026-11-01 (Phase B gate)

- Q: Where on the staff does the beam start: the crystal's centre or the very top of the hook? → A: the crystal (it looks better). Because future staffs may have their own images with the crystal elsewhere or no crystal at all, the point is stored per weapon image with that image's weapon art (next to its handle point); a staff without a crystal sets its top. A weapon art without a point falls back to the hero's position.
- Q: Principle IX asks that Phaser-bound rules a feature touches be moved out. Should targeting, chain reach and the damage roll leave `HitscanLightning` in this feature? → A: no; they stay (this feature does not change them), and the deviation is recorded in the plan's Complexity Tracking.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The staff fires a real lightning beam (Priority: P1)

A player whose hero holds a staff (normally the Mage) starts a run. Every time the basic attack fires, a hand-drawn, flickering cyan lightning beam reaches from the staff's crystal to the struck enemy, and, when the attack chains, from that enemy to the next one. At each struck enemy the familiar impact halo flashes, now in a cyan that matches the beam. The attack hits exactly as before: same targets, same damage, same moment, same rate.

**Why this priority**: it is the visible point of the feature; today the attack is a plain straight purple line that looks unfinished next to the 017 hero art.

**Independent Test**: start a run with a staff-holding hero among enemies; watch several attacks, including chained ones, and compare targets, damage numbers and fire rate with the current build.

**Acceptance Scenarios**:

1. **Given** a hero holding a staff and an enemy within range, **When** the basic attack fires, **Then** an animated lightning beam made from the pack's lightning art appears between the staff's crystal and that enemy, plays through its frames once in about 200 ms and disappears.
2. **Given** an attack that chains (two or more bolts), **When** it fires, **Then** each chain hop shows its own lightning beam from the previously struck enemy to the next struck enemy, and every struck enemy shows the impact halo.
3. **Given** any attack, **When** it fires, **Then** the impact halo at each struck target has today's shape and size, a white centre and a cyan colour close to the beam's (no purple), and the pack's ground splash and bolt tip are not shown.
4. **Given** the same run state, **When** the attack fires, **Then** the struck targets, the damage dealt, the crit rolls, the moment damage lands and the time between attacks are the same as before this feature.
5. **Given** a target near the hero and a target far away (up to the full attack range), **When** beams are drawn to each, **Then** each beam reaches exactly from its start point to its target, at a consistent width, and still reads as lightning.

---

### User Story 2 - The beam leaves from the staff's crystal (Priority: P1)

The beam visibly comes out of the crystal at the top of the staff the hero holds, wherever the hero faces, while it walks or stands, and during the staff's attack pulse, instead of from the hero's hand or body.

**Why this priority**: the user reported the current origin (the hero's position) as wrong; with real art the mismatch is more visible.

**Independent Test**: fire at targets to the left, right, above and below a standing and a walking hero, and check by eye (and through the tip-point placement, unit-tested) that each beam starts at the staff's crystal top.

**Acceptance Scenarios**:

1. **Given** a hero facing right or left, **When** the attack fires, **Then** the first beam starts at the staff's crystal as drawn on screen in that facing.
2. **Given** a hero that is walking, standing or mid staff pulse, **When** the attack fires, **Then** the beam starts at the staff's crystal in its pose on that frame.
3. **Given** a chained attack, **When** it fires, **Then** only the first beam starts at the staff; each later beam starts at the previously struck enemy.

---

### User Story 3 - No slowdown in big crowds (Priority: P1)

With thousands of enemies on screen the staff attack's new visuals cost no more frame time than today's line and create no objects per attack.

**Why this priority**: the constitution's mobile-first rule (iPhone 11, crowds up to 3,000 enemies, allocation-free hot paths); today's visual already breaks the no-allocation rule and this feature must fix it, not repeat it.

**Independent Test**: run a dense crowd (debug crowd spawn) with a staff hero at a high attack speed; check that attacks create no new game objects and the frame rate does not drop compared with today.

**Acceptance Scenarios**:

1. **Given** a running stage, **When** the staff attack fires any number of times, **Then** no new game objects, tweens or textures are created for its visuals after the run starts.
2. **Given** a moment when more beams or halos are wanted than the fixed visual pools hold, **When** an attack fires, **Then** the missing visuals are simply not shown, and the damage, kills and damage numbers are unaffected.
3. **Given** a crowd of 3,000 enemies on an iPhone 11-class device, **When** the staff attack fires repeatedly, **Then** the frame rate is not lower than with today's visual.

---

### User Story 4 - Rebuilding the effects art (Priority: P2)

A developer with the CraftPix explosion pack in `~/Downloads` runs one build command that produces the game's effects atlas from the pack's frames; the result is committed, so other developers and CI never need the pack.

**Why this priority**: it makes the art reproducible and is the base for the later attack and skill art features; the game itself only needs the committed output.

**Independent Test**: run the build command with the pack present and check that it writes the effects atlas and its description, that the size test passes, and that rerunning it gives the same files; run it without the pack and check that it stops with a clear message and writes nothing.

**Acceptance Scenarios**:

1. **Given** the pack is present, **When** the developer runs the effects build, **Then** one effects atlas image and its frame description are written to the game's effects asset folder, containing the six lightning frames.
2. **Given** the pack is missing or a listed frame is missing, **When** the build runs, **Then** it stops with a message naming what is missing and writes nothing.
3. **Given** the output would exceed the effects budget, **When** the build runs, **Then** it stops, reports the size and writes nothing.
4. **Given** the committed effects assets, **When** the unit tests run, **Then** a budget test checks their total size against 256 KB.
5. **Given** the effects asset folder, **When** someone reads its sources file, **Then** it names the pack, its CraftPix ID and its licence.

---

### Edge Cases

- **Target is very close** (a few px from the staff's crystal, or a chain hop between touching enemies): the beam is still drawn from start to target without flipping or vanishing; a beam shorter than a small minimum length may be drawn at that minimum or skipped (visual only).
- **Target is a boss**: the first bolt can strike a boss (as today); the beam and halo show on the boss. Chain hops never go to a boss (unchanged).
- **Target dies from the hit**: the beam and halo still play in full at the target's position at the moment of the hit.
- **Hero or target moves during the ~200 ms beam**: the beam stays where it was cast (start and end fixed at the moment of the hit), as today's line does.
- **A non-Mage hero holds a staff**: the same beam, from that hero's held staff, with the same rules (the art follows the weapon, not the hero).
- **Game paused** (player pause, level-up cards, lost connection): beams and halos freeze with the game and resume with it; none play on while paused.
- **Game speed changes** (Void Blink targeting slow-down, debug speed): beams and halos play on the same game clock as the attack.
- **Run ends** (victory, death, quit) while a beam is playing: no beam or halo is left on screen in the result screen or the next run; the next run starts with all pool entries free.
- **More bolts than usual in one attack**: the chain count is fixed for the run (base 1, +1 from the Mage + staff synergy); the pools are sized for the largest chain plus attacks still playing, and anything beyond is skipped (visual only).

## Requirements *(mandatory)*

### Functional Requirements

**Beam**

- **FR-001**: The staff basic attack MUST draw each bolt's beam from the pack's six lightning frames (`Explosion_7/3`, `Explosion_2_1` … `Explosion_2_6`) instead of today's drawn line (glow and white core).
- **FR-002**: Each beam MUST be laid along the straight line from its start point to its target: turned to that direction and stretched along it so its ends meet the start point and the target; its width across the line MUST stay the same for every distance up to the full attack range.
- **FR-003**: Each beam MUST play its six frames once, in order, at about 30 frames per second (about 200 ms in total), then disappear; it may fade out over its last frame. The frame rate and width are tuning values chosen by eye.
- **FR-004**: The beam MUST keep the art's own colours (cyan with a white core); it MUST NOT be tinted per weapon level, rarity, hero or crit.
- **FR-005**: The beam MUST be drawn above the enemies, the hero and the held weapon (as today's line).
- **FR-006**: The pack's bolt tip and ground splash (other `Explosion_7` variants) MUST NOT be shown.

**Start point**

- **FR-007**: The first beam of an attack MUST start at the staff's crystal (its beam start point) on the staff the hero holds, as drawn on every frame the beam plays (it follows the crystal while the hero moves; the beam's end stays at the struck target's position): following the hero's facing, the arm pose, the hand's animation and the staff's attack pulse.
- **FR-008**: The beam start point MUST be a fixed point in each weapon image, stored with that image's weapon art (so each future staff image gets its own point, and a staff without a crystal sets its top), measured once, and placed through the same placement the held staff is drawn with (so it stays right if the staff placement is retuned).
- **FR-009**: Each chain hop's beam MUST start at the previously struck enemy (unchanged).

**Impact**

- **FR-010**: Each struck target MUST show today's impact halo (same shape, size and duration) in a cyan close to the beam's colour, with its white centre kept; the purple MUST be gone. The exact shade is chosen by eye.

**Unchanged gameplay**

- **FR-011**: Targeting, damage, crit rolls, range, cooldown, the moment damage lands (the same frame as the cast), the chain rules (count, reach, no bosses in a chain) and the damage numbers MUST NOT change.
- **FR-012**: The staff's attack pulse on the held weapon MUST NOT change.

**Performance**

- **FR-013**: Beams and halos MUST come from fixed pools created once when the run scene is set up; firing the attack, playing a beam and ending it MUST NOT create or destroy game objects, tweens or textures, nor allocate per attack or per frame.
- **FR-014**: When a pool has no free entry, the visual that needs it MUST be skipped; damage, kills, drops and damage numbers MUST still happen.
- **FR-015**: Beams and halos MUST play on the game clock: frozen while the game is paused, scaled with the game speed, and all freed when a run ends or the scene restarts.
- **FR-016**: All lightning frames MUST come from one effects atlas texture.

**Effects art build**

- **FR-017**: A hand-run build command MUST read the listed source frames from the CraftPix explosion pack in a configurable folder (default under `~/Downloads`), trim them, scale them uniformly to a size close to what the game draws (at least the drawn size across a beam; a beam is stretched along its length, so the build scale is a stated compromise), and write one WebP atlas image and its frame description to the game's effects asset folder.
- **FR-018**: The effects build MUST be separate from the hero art build (its own command and output), and MAY reuse the hero build's generic image-packing code.
- **FR-019**: The build MUST stop and write nothing when the pack or a listed frame is missing, or when the output would exceed the effects budget, naming the cause.
- **FR-020**: The build's input MUST be a declarative list of effects (key, source folder, frame files, scale), so later features add effects by adding entries.
- **FR-021**: The build output MUST be committed; the game, the tests and CI MUST NOT need the pack.
- **FR-022**: A unit test MUST check that the committed effects assets (atlas image plus frame description) total at most 256 KB.
- **FR-023**: The effects asset folder MUST include a sources file naming the pack (`craftpix-net-840730-free-animated-explosion-sprite-pack`), the frames used and the CraftPix file licence, as the hero art's sources file does.
- **FR-024**: The run scene MUST load the effects atlas with the other run assets before a run starts.

### Key Entities

- **Effect definition**: one entry in the build's list: a key, the pack folder, the ordered frame files and the scale; the build turns it into named frames in the atlas.
- **Effects atlas**: the committed atlas image and frame description holding every effect's frames; loaded once by the run scene.
- **Beam visual**: a pooled visual that shows one lightning beam between two points for one playthrough of its frames.
- **Impact halo visual**: a pooled visual that shows the cyan halo at one struck target.
- **Beam start point**: a fixed point in each weapon image (the staff's crystal), stored with the weapon art; placed into the world through the held staff's current placement to give the first beam's start.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In a run with a staff-holding hero, 100% of basic attacks that strike show a lightning beam per bolt (when pool entries are free) and a cyan halo per struck target; no purple line or purple halo remains.
- **SC-002**: For the same seed and inputs, the struck targets, damage values, crits and attack times are identical to the build before this feature (checked by the existing attack tests passing unchanged in behaviour).
- **SC-003**: The first beam's start lies within 3 screen px of the drawn staff's crystal in both facings, standing, walking and during the staff's pulse (checked by a placement test and by eye).
- **SC-004**: After the run scene is set up, firing the staff attack 1,000 times creates zero new game objects, tweens or textures.
- **SC-005**: With 3,000 enemies on an iPhone 11-class device, the average frame time with the staff attack firing is within 2% of the build before this feature.
- **SC-006**: The committed effects assets total 256 KB or less, and the budget test enforces it.
- **SC-007**: With the pack present, the effects build produces the committed files; without the pack it exits with an error and leaves the committed files untouched.

## Assumptions

- The beam is a visual only: it follows the hit that already happened; its start and end are fixed at the moment of the cast and do not follow a moving hero or target during its ~200 ms.
- "Staff holder" means any hero whose weapon type is staff; heroes without a staff (sword, bow, bare hands) are unaffected.
- The chain count is fixed for a run (base 1, +1 from the Mage + staff synergy; no in-run card changes it today), so small pools (on the order of 16 beams and 16 halos) cover every case; exact sizes are a plan decision.
- Today's halo duration (180 ms fade) and size (radius 22 px with a white inner disc) stay; only its colours change. The halo is drawn once into a texture (or the effects atlas) and reused from the pool.
- Additive or normal blending for the beam is a tuning choice made by eye at the check with the user.
- The CraftPix explosion pack's licence is the same CraftPix file licence as the hero packs (the pack's `license.txt` links to craftpix.net/file-licenses); the pack's readme credits a font the game does not use.
- The hero art build's generic parts (image packing, WebP writing) can be reused; if they are tied to the hero rigs, the effects build gets its own small packer (plan decision).
- Phaser-side only: no Vue, server, player-state, stats or balance change; no migration.

## Out of Scope

- Warrior and archer basic attack art (the chibi packs' slash and arrow images): a later feature.
- Special skill art (Titan's Cleave, Arrow Storm, Void Blink): later features.
- Syncing the bolt to the staff's attack pulse, crit-specific visuals, per-level colours.
- The pack's tip and impact frames (`Explosion_7/1`, `/2`, `/4`) and its other explosion folders.
- The graphics quality setting and the roadmap step 9 visual polish.
- Any change to the staff's pulse, the hero art, targeting, damage or balance.
