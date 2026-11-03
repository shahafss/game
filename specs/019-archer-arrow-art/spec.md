# Feature Specification: Arrow Art for the Bow's Attack and Arrow Storm

**Feature Branch**: `019-archer-arrow-art` (to be created by the user)

**Created**: 2026-11-01

**Status**: Draft

**Input**: User description: "Feature 019: Attack art, slice 2 — the Archer's basic attack." Agreed design input from the pre-Phase A discussion (2026-11-01, memory note `project_next_feature_019_archer_arrow.md`): the small golden dot that the bow's basic attack and the Archer's Arrow Storm skill fire today is replaced by a real arrow image (CraftPix chibi archer pack 341176, `Archer_3/PNG/Vector Parts/Arrow.png`, a side view with a leaf-shaped head and gold fletching), turned to its flight direction and kept in its own colours; the bow's arrows leave from a point on the held bow (stored per weapon image, like feature 018's staff crystal); Arrow Storm keeps firing from the hero; every hit shows a small, short hit spark; other projectiles (weapon skill-card shots) keep today's dot; gameplay does not change; the art goes through feature 018's effects build into the committed effects atlas within its budget; no allocation per shot or per hit. Out of scope: balance retuning, warrior and mage art, other special skills, enemy projectiles, arrows that stick in enemies, trails, crit-specific visuals beyond today's larger size.

## Clarifications

### Session 2026-11-01 (Phase A gate)

- Q: The drawn arrow is longer than today's dot; should the hitbox stay as today? → A: no; the hitbox of bow-attack and Arrow Storm arrows is adjusted to the drawn arrow's size.
- Q: Which art is the hit spark? → A: CraftPix blood splash pack 538115, `PNG/9` (8 frames, `1.png` … `8.png`, 496×496, a red splash spraying to one side).

### Session 2026-11-01 (Phase B gate)

- Q: Today a crit bow shot is drawn at the same size as a normal one (the attack forces scale 1). Should crit arrows be drawn larger? → A: no; all arrows are drawn at the same size.
- Q: The drawn arrow (≈ 7 px) is thinner than today's 10 px dot. Should the hitbox keep at least the dot's width, or be exactly the drawn width? → A: exactly the drawn width (a few grazing hits the dot makes today may miss).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The bow shoots real arrows (Priority: P1)

A player whose hero holds a bow (normally the Archer) starts a run. Every basic attack now sends out hand-drawn arrows, pointing the way they fly, instead of small golden dots. Multi-shot volleys fan out as before, and piercing arrows fly on through enemies as before. The attack hits exactly as before: same targets, same damage, same speed, same moment, same rate.

**Why this priority**: it is the visible point of the feature; next to the 017 hero art and the 018 lightning, a golden dot no longer reads as an arrow.

**Independent Test**: start a run with a bow-holding hero among enemies; watch single and multi-shot attacks and compare targets, damage numbers, arrow speed and fire rate with the current build.

**Acceptance Scenarios**:

1. **Given** a hero holding a bow and an enemy within range, **When** the basic attack releases, **Then** an arrow drawn from the chosen arrow art flies toward the target, its head pointing in its direction of flight, in the art's own colours (no tint).
2. **Given** a multi-shot attack, **When** it releases, **Then** every arrow of the fan is an arrow image, each turned to its own direction.
3. **Given** a critical hit roll, **When** the arrows release, **Then** they are drawn at the same size as normal arrows (as today's bow shots) and still untinted.
4. **Given** the same run state, **When** the bow attacks, **Then** targeting, damage, crits, arrow speed, range, pierce, spread, the release moment and the time between attacks are the same as before this feature.
5. **Given** weapon skill-card shots or any projectile other than the bow attack and Arrow Storm, **When** they fire, **Then** they look as they do today.
6. **Given** an arrow flying past an enemy so that the drawn arrow touches the enemy but today's dot would have missed, **When** it passes, **Then** the arrow hits that enemy (the hitbox matches the drawn arrow).

---

### User Story 2 - Arrows leave from the bow (Priority: P1)

The bow's arrows visibly leave from the held bow, at the moment of release, wherever the hero faces and whether it walks or stands, instead of from a point a little off the hero's body centre.

**Why this priority**: as with the staff in feature 018, a shot that appears beside the weapon looks detached once the art is real.

**Independent Test**: shoot at targets left, right, above and below a standing and a walking hero; check by eye (and through the placement unit test) that arrows appear at the bow.

**Acceptance Scenarios**:

1. **Given** a hero facing right or left, **When** the attack releases, **Then** the arrows start at the bow's start point as drawn on screen in that facing and pose at the release.
2. **Given** a held weapon image that has no arrow start point, **When** the attack releases, **Then** the arrows start where they start today.
3. **Given** the Arrow Storm skill, **When** it fires, **Then** its arrows start from the hero as today.

---

### User Story 3 - Arrow Storm shoots the same arrows (Priority: P2)

The Archer's Arrow Storm skill sends its rings of arrows as the same arrow image, each turned outward along its flight, so the skill reads as a storm of arrows.

**Why this priority**: the skill is the Archer's signature and today shows green dots; it is cheap once the arrow exists, but the basic attack matters more.

**Independent Test**: trigger Arrow Storm in a run; watch the three volleys.

**Acceptance Scenarios**:

1. **Given** Arrow Storm fires, **When** each volley leaves, **Then** every projectile of the volley is drawn as the arrow image, pointing outward along its direction.
2. **Given** Arrow Storm, **When** it fires, **Then** its volleys, timing, damage, speed, range and pierce are unchanged; its arrows use the same arrow-sized hitbox as the bow's.

---

### User Story 4 - Every hit sparks (Priority: P2)

When an arrow (from the bow attack or Arrow Storm) strikes an enemy or a boss, a small, short spark flashes at the hit point, so hits read clearly in a crowd.

**Why this priority**: improves feedback, but the arrows themselves come first.

**Independent Test**: shoot single, multi-shot and piercing arrows into enemies; every hit shows one brief spark.

**Acceptance Scenarios**:

1. **Given** an arrow hits an enemy or a boss, **When** the hit is applied, **Then** a small blood splash plays once at the hit point, spraying along the arrow's flight direction, and disappears within about a quarter of a second.
2. **Given** a piercing arrow, **When** it passes through several enemies, **Then** each hit shows its own spark and the arrow keeps flying as today.
3. **Given** a hit that uses up the arrow, **When** it is applied, **Then** the arrow disappears as today and the spark still plays.

---

### User Story 5 - No slowdown in big crowds (Priority: P1)

With thousands of enemies on screen and many arrows in flight, the new arrows and sparks cost no more frame time than today's dots and create no objects per shot or per hit.

**Why this priority**: the constitution's mobile-first rule (iPhone 11, crowds up to 3,000 enemies, allocation-free hot paths).

**Independent Test**: run a dense crowd (debug crowd spawn) with a bow hero at a high attack speed and fire Arrow Storm; compare frame times with the build before this feature.

**Acceptance Scenarios**:

1. **Given** a run in progress, **When** arrows are fired and hit 1,000 times, **Then** no new game objects, tweens or textures are created after the run scene is set up.
2. **Given** more simultaneous hits than spark slots, **When** they happen, **Then** the extra sparks are skipped and damage, kills and drops still happen.

---

### Edge Cases

- The hero turns or walks during the bow's release delay: the arrow starts at the bow as drawn at the release, and is aimed at the target position fixed at the attack (today's rule).
- A hit while the game is paused, at a changed game speed, or as a run ends: sparks freeze with the game, play at the game speed, and are all cleared when a run ends or the scene restarts.
- Very short-lived or out-of-range arrows that hit nothing: no spark.
- Many hits on one frame (Arrow Storm into a dense crowd): sparks beyond the pool are skipped silently.
- Projectiles fired by skill-card shots keep today's dot and show no spark.

## Requirements *(mandatory)*

### Arrow image

- **FR-001**: The bow's basic attack and Arrow Storm MUST draw each projectile with the chosen arrow art (CraftPix pack 341176, `Archer_3/PNG/Vector Parts/Arrow.png`) instead of today's dot.
- **FR-002**: Each arrow MUST be turned to its direction of flight, head forward, and keep the art's own colours (no tint per weapon, rarity, hero, crit or skill).
- **FR-003**: The arrow's on-screen length is a tuning value chosen by eye; every arrow, crit or not, MUST be drawn at that same size.
- **FR-004**: Projectiles other than the bow's basic attack and Arrow Storm MUST look as they do today.

### Arrow start point

- **FR-005**: The bow's basic attack arrows MUST start at the held bow's arrow start point as drawn at the release moment, following the hero's facing and pose.
- **FR-006**: The arrow start point MUST be a fixed point in each weapon image, stored with that image's weapon art (as feature 018's beam start point), measured once and placed through the same placement the held weapon is drawn with. A weapon image without the point MUST keep today's start.
- **FR-007**: Arrow Storm's arrows MUST keep starting from the hero.

### Hit spark

- **FR-008**: Every hit of a bow-attack or Arrow Storm arrow on an enemy or boss MUST play one hit spark at the hit point, once, through its frames in about 250–300 ms. The spark is the CraftPix blood splash pack 538115, `PNG/9` (8 frames), in its own colours, turned so it sprays along the arrow's flight direction; its size and frame rate are tuning values chosen by eye.
- **FR-009**: Hits of other projectiles MUST NOT show the spark.

### Gameplay

- **FR-010**: Targeting, damage, crit rolls, arrow speed, range, pierce, spread, the release moment, cooldowns and Arrow Storm's volleys, timing and damage MUST NOT change.
- **FR-010a**: The hitbox of bow-attack and Arrow Storm arrows MUST match the drawn arrow: an arrow hits an enemy or boss when the drawn arrow (its length along the flight and its width, exactly as drawn) overlaps that enemy's hitbox, not only when its centre does. A pierced enemy is still hit at most once per arrow. Other projectiles keep today's hitbox.

### Performance

- **FR-011**: Arrows MUST keep using the existing fixed projectile pool; sparks MUST come from a fixed pool created once when the run scene is set up. Firing, flying, hitting and ending MUST NOT create or destroy game objects, tweens or textures, nor allocate per shot, per hit or per frame.
- **FR-012**: When the spark pool has no free entry, the spark MUST be skipped; damage, kills, drops and damage numbers MUST still happen.
- **FR-013**: Sparks MUST play on the game clock: frozen while paused, scaled with the game speed, and all freed when a run ends or the scene restarts.

### Assets

- **FR-014**: The arrow and spark frames MUST be added as entries to feature 018's effects build list and come from the one effects atlas; the build, its failure modes and its committed output stay as in feature 018.
- **FR-015**: The committed effects assets MUST stay within the existing 256 KB effects budget (checked by the existing budget test, updated for the new frames).
- **FR-016**: The effects sources file MUST name every new source pack, the files used and the CraftPix file licence.

### Key Entities

- **Arrow art**: one image frame in the effects atlas, drawn for bow-attack and Arrow Storm projectiles, turned along flight.
- **Arrow start point**: an optional point (fractions of the weapon image) in a weapon image's art; set for the bow image.
- **Hit spark**: the 8-frame blood splash in the effects atlas, played from a fixed pool at a hit point, turned along the arrow's flight.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In a run with a bow-holding hero, 100% of bow-attack and Arrow Storm projectiles are drawn as arrows pointing along their flight; no golden or green dot remains for them.
- **SC-002**: For the same seed and inputs, target selection, damage values, crits and attack times are identical to the build before this feature (existing attack and skill tests pass unchanged in behaviour). Which enemies an arrow hits may differ only through the arrow-shaped hitbox (FR-010a: longer reach along the flight, slightly thinner than the dot across it) and the bow's start point (FR-005).
- **SC-002a**: An arrow whose drawn shape overlaps an enemy's hitbox hits it in 100% of cases at every flight angle (unit-tested at 0°, 45°, 90° and in between).
- **SC-003**: The bow attack's arrows appear within 3 screen px of the drawn bow's arrow start point at the release, in both facings, standing and walking (placement test and by eye).
- **SC-004**: 100% of arrow hits show a spark while spark slots are free; after the run scene is set up, 1,000 shots and hits create zero new game objects, tweens or textures.
- **SC-005**: With 3,000 enemies on an iPhone 11-class device, the average frame time with the bow attacking and Arrow Storm firing is within 2% of the build before this feature.
- **SC-006**: The committed effects assets total 256 KB or less, enforced by the budget test.

## Assumptions

- The arrow points right in its source image (head to the right), so a rotation equal to the flight angle points it forward.
- Arrow Storm's arrows lose today's green tint along with the dot (FR-002: art's own colours); the skill still reads by its ring pattern.
- The arrow is drawn centred on the projectile position; its hitbox follows the drawn arrow (FR-010a), which is at most a small balance change (more reach along the flight, a few lost side grazes); balance is not retuned in this feature.
- The blood splash pack 538115 uses the same CraftPix file licence (its `TXT/license.txt` points to `https://craftpix.net/file-licenses/`).
- The bow's arrow start point is measured on the current bow image (`dex_bow.png`) near the nocking point/string centre; the exact point is chosen in planning and checked by eye.
- The pack 341176 licence is the same CraftPix file licence already used for the hero art.
- The effects atlas page may grow (e.g. from 512×512) to fit the arrow and spark frames, within the atlas size limit and budget.
