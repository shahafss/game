# Feature Specification: Special Skills Rework (Void Blink, Arrow Storm, Titan's Cleave)

**Feature Branch**: `027-special-skills-rework` (to be created by the user)

**Created**: 2026-11-04

**Status**: Draft

**Input**: User description: "Feature 027: special skills rework (Void Blink, Arrow Storm, Titan's Cleave). New art for all three hero special skills, stronger damage that can crit, skills hit bosses, and damage numbers on every skill hit." Agreed design input from the pre-Phase A discussion (2026-11-04, memory note `project_next_feature_027_special_skills.md`, mockup reviewed by the user):

- **Void Blink**: keep the 2 s time-slow targeting window, the shrinking circle, tap-to-aim and the automatic blink. During the charge, show both lightning bolts snapping into the Mage and a shrinking dome (one hollow Explosion_6 frame) with an Explosion_5 core played backwards, timed to the window. The circle stays on top. The user judges in play-testing whether both together are too much. Landing: Explosion_5 played forward (Explosion_6 is the fallback).
- **Arrow Storm**: the Archer plays the pack's Throwing clip and the bow on the hero hides. The `dex_bow` art spins out and orbits 3 times in 2.4 s on a widening orbit (70 → 170 px and back), firing 16 arrows per orbit straight outward (48 arrows, pierce 2), slower than basic arrows, so the arrows form spiral arms. Then it flies back to the hand. It shows the bow's glow if that is not too complicated.
- **Titan's Cleave**: a jump of about 55 px and a slam. Impact: screen shake, Ground Hit cracks that fade out, a spreading dust ring, and two rings of Earth Spikes that rise (inner ring first) and sink back.
- **Damage**: Cleave 12× atk, Blink 10× atk, Storm 4× atk per arrow. Skills crit with the hero's crit chance and crit damage, one roll per enemy hit (per arrow for Storm). Starting values, tuned after testing.
- **Bosses**: Cleave and Blink hit bosses, without knockback.
- **Numbers**: damage numbers on every skill hit, as for basic attacks.
- **Cooldowns**: stay 5 s (may be raised later).

Out of scope: balance tuning of basic attacks and enemies, and the weapon skill cards (separate backlog items).

## Clarifications

### Session 2026-11-05

- Q: Should the Void Blink circle stay purple or turn cyan to match the cyan charge art? → A: Keep it purple for now; if it looks bad at the play-test, try cyan (a tuning value).
- Q: While the bow is out (about 3 s), what can the Archer do? → A: He keeps moving but makes no basic attacks until the bow is back.
- Q: Is the Cleave jump a code hop, or are the pack's Jump Start and Jump Loop animations used? → A: Use the pack's animations (they exist in every Warrior look's animation file, including the bare Barbarian), added to the Warrior's hero animations.

### Play-test 2026-11-05 (T024)

- Titan's Cleave: accepted as built.
- Void Blink: the charge ("void", while time is slowed) has too few frames and looks laggy. → Remove the dome and the backwards core; keep only the lightning bolts and the shrinking circle. The circle turns cyan. The blink itself (departure flash and the forward Explosion_5 blast at the landing) stays as built.
- Arrow Storm: the widening orbit leaves a safe zone around the Archer, and he cannot defend himself while the bow is out. → The orbit is a fixed 50 px. The spinning bow also deals damage: 8× atk to each enemy or boss it touches, at most once per enemy per orbit (so at most 3 bow hits per enemy per cast). The arrows stay as built.

### Play-test 2026-11-05, round 2

- Void Blink and Arrow Storm changes from round 1: accepted ("looks great").
- Void Blink landing: the Mage can land among enemies that survive the blast and is very vulnerable. → After every blink landing (tap or automatic), the Mage is shielded for 2 s and takes no damage from any source. The shield shows the Mana Recovery animation (CraftPix pack 207889), looping at the Mage and following him, fading out over its last ~300 ms.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Skills hit hard enough to matter, and the player sees how hard (Priority: P1)

A player uses a hero's special skill in a crowd. The skill now deals a large share of a regular enemy's health (it kills regular enemies at the start of a stage at the expected hero level), it can crit like basic attacks, it hurts bosses too, and every enemy and boss it hits shows a floating damage number, so the player can tell how strong it is.

**Why this priority**: today the skills deal less than one basic attack's worth of damage to most targets, never crit, Cleave and Blink skip bosses, and Cleave and Blink show no numbers, so the skills feel useless. This is the gameplay core of the feature and works even with today's art.

**Independent Test**: start a run with each hero, use the skill on a group of enemies and on a boss, and check the damage numbers against the hero's attack and the multipliers below. A unit test checks the damage, the crit roll per target and the boss rules.

**Acceptance Scenarios**:

1. **Given** a Warrior with attack A, **When** Titan's Cleave lands, **Then** every enemy and boss within the Cleave radius takes 12 × A, or 12 × A × the hero's crit damage when that target's own crit roll succeeds.
2. **Given** a Mage with attack A, **When** Void Blink lands, **Then** every enemy and boss within the blast radius around the landing point takes 10 × A, critting per target in the same way.
3. **Given** an Archer with attack A, **When** an Arrow Storm arrow hits an enemy or boss, **Then** it deals 4 × A, or 4 × A × crit damage when that arrow's crit roll succeeded; a crit arrow crits on every target it pierces.
4. **Given** a skill hits several targets, **When** the damage lands, **Then** each target hit shows one floating damage number in the same style as basic attacks: yellow for a normal hit, orange with "!" for a crit.
5. **Given** a boss is inside the Cleave radius or the Blink blast, **When** the skill lands, **Then** the boss takes the damage, shows its number, and is not knocked back; regular enemies hit by the Cleave are still knocked back as today.
6. **Given** a skill kills enemies or a boss, **When** they die, **Then** kills, XP gems, gold, drops and boss-kill handling happen exactly as for a basic-attack kill.

---

### User Story 2 - Void Blink charges visibly and lands with a blast (Priority: P2)

The Mage activates Void Blink. Time slows as today and the shrinking circle around the Mage still shows how long is left to aim. On top of the circle's area, short lightning bolts snap in from outside the circle into the Mage, a translucent dome shrinks together with the circle, and an energy core gathers at the Mage, completing just as the window ends. The circle stays fully visible above all of it. When the Mage blinks (tap or automatic), the departure point flashes and an energy blast bursts at the landing point.

**Why this priority**: the charge is the most visible moment of the Mage's kit, and today it is only a drawn ring.

**Independent Test**: activate Void Blink and wait the full window without tapping, then again with a tap; watch at normal and reduced game speed. A unit test checks that the charge art follows real time, not the slowed time, and that the core finishes at the end of the window.

**Acceptance Scenarios**:

1. **Given** Void Blink is activated, **When** the targeting window is open, **Then** the circle shrinks as today, stays purple, and is drawn above the lightning, the dome and the core, and none of them hides it.
2. **Given** the targeting window is open, **When** time passes, **Then** lightning bolts keep snapping from outside the circle into the Mage, each one brief, a few at a time.
3. **Given** the targeting window is open, **When** time passes, **Then** the dome (one hollow dome frame of Explosion_6) is drawn around the Mage and shrinks together with the circle.
4. **Given** the targeting window is open, **When** time passes, **Then** the core (Explosion_5 played backwards, so scattered sparks gather into a sphere) plays at the Mage, and its frames advance with the share of the window used, reaching its last frame when the window ends.
5. **Given** the world is slowed to 0.2× during targeting, **When** the charge art plays, **Then** it plays at normal (real game) speed, not slowed.
6. **Given** the player taps a target or the window runs out, **When** the Mage blinks, **Then** all charge art is removed, the departure point flashes, and Explosion_5 plays forward once at the landing point, sized to the blast radius.
7. **Given** the run ends or the hero dies during targeting, **When** targeting is torn down, **Then** all charge art is removed and nothing is left on screen.

---

### User Story 3 - Arrow Storm throws the bow into a spiral (Priority: P2)

The Archer activates Arrow Storm. He plays a throwing motion and the bow in his hands disappears. His bow, showing its item art and glow, spins out and circles him three times while its orbit widens and narrows again. As it orbits, it shoots arrows straight away from the Archer, so the arrows form spiral arms around him. Then the bow flies back and reappears in his hands.

**Why this priority**: it replaces a flat 360° burst with the skill's identity; it can ship apart from the other two skills.

**Independent Test**: activate Arrow Storm in a crowd; check the throw, the orbit, the arrow count and direction, the return, and that the held bow is hidden exactly while the thrown one flies. A unit test checks the orbit path, the firing schedule and the arrow directions.

**Acceptance Scenarios**:

1. **Given** the Archer activates Arrow Storm, **When** the skill starts, **Then** the hero plays the pack's Throwing animation once and the bow drawn on the hero is hidden when the bow is released.
2. **Given** the bow is released, **When** it flies, **Then** it shows the bow's item art spinning, moves out to its orbit and orbits the hero 3 times in 2.4 s, its distance from the hero growing from 70 px to 170 px and back to 70 px over the orbit.
3. **Given** the bow orbits, **When** it fires, **Then** it fires 16 arrows per orbit at an even rate (48 in all), each from the bow's position straight outward (away from the hero), with pierce 2, flying slower than the basic arrow.
4. **Given** the hero moves during the storm, **When** the bow orbits, **Then** the orbit stays centred on the hero, the hero keeps moving under the player's control, and he makes no basic attacks until the bow is back in his hands.
5. **Given** the orbit ends, **When** the bow returns, **Then** it flies back to the hero and the bow on the hero shows again.
6. **Given** the bow on the hero has a glow (from its enhancement level), **When** the bow is thrown, **Then** the thrown bow shows the same glow, if planning finds this simple; otherwise the thrown bow shows the plain item art.
7. **Given** the run ends or the hero dies during the storm, **When** the run stops, **Then** the thrown bow and any arrows still waiting to fire are removed, no arrow fires after the run ends, and the bow on the hero is shown again (or stays hidden as part of the Died clip, as today).

---

### User Story 4 - Titan's Cleave breaks the ground (Priority: P2)

The Warrior activates Titan's Cleave. He jumps up, his shadow shrinks under him, and he slams down. On impact the screen shakes, cracks spread through the ground and fade, a dust ring rushes outward, and two rings of rock spikes burst out of the ground, inner ring first, then sink back. Enemies in the radius are hit and thrown back as today.

**Why this priority**: it replaces a flat orange ring with an earthquake; it can ship apart from the other two skills.

**Independent Test**: activate Titan's Cleave in a crowd and watch the jump, the impact, and the timing of the damage. A unit test checks that the damage lands at impact (not at the tap) and that the art is freed afterwards.

**Acceptance Scenarios**:

1. **Given** the Warrior activates Titan's Cleave, **When** the skill starts, **Then** he plays the Jump Start animation and then Jump Loop while he rises about 55 px, his shadow shrinking, then drops back fast. The whole jump takes about 0.6 s, in whichever armor he wears.
2. **Given** the Warrior lands, **When** the slam hits, **Then** the damage and knockback land at that moment, centred on his position at landing; nothing is dealt at the moment of the tap.
3. **Given** the slam hits, **When** the impact plays, **Then** the screen shakes briefly, the Ground Hit cracks play their 8 frames and then fade out, and a dust ring spreads outward to about the Cleave radius.
4. **Given** the slam hits, **When** the impact plays, **Then** two rings of Earth Spikes rise around the impact point, the inner ring first and the outer ring just after. Each spike plays its rise frames, holds briefly, then sinks back (its frames in reverse) and disappears.
5. **Given** the run ends or the hero dies during the jump, **When** the run stops, **Then** no damage is dealt after the run ended and all Cleave art is removed.

---

### Edge Cases

- **Skill numbers outnumber free labels.** A skill hitting more targets than there are free damage-number labels (for example, a Cleave in a crowd of 150) shows numbers until the labels run out and skips the rest. Every hit still deals its damage, kills and drops.
- **Basic-attack numbers while skills fill the pool.** Basic attacks keep showing numbers whenever labels are free; the pool is larger so skill bursts do not starve them for long.
- **Storm arrows outnumber free projectile slots.** Arrows that find no free projectile slot are skipped (as today); the rest still fire.
- **Shields.** A shieldbearer's front arc blocks Arrow Storm arrows as it blocks any projectile today. Titan's Cleave and Void Blink are area hits and are not blocked by shields, as today.
- **Pause.** Pausing during the Cleave jump, the Storm orbit or the Blink landing blast freezes the skill and its art; it resumes from the same point.
- **Blink timeout during pause.** The Blink's 2 s window counts only play time, as today; the charge art freezes while paused.
- **Mid-cast boss phases.** A boss that enters or leaves the arena while a skill plays is hit only if it is inside the radius at the moment the damage lands.
- **Overkill.** A target with less health than the skill's damage still shows the full damage number, as basic attacks do today.
- **Obstacles.** The Void Blink landing is still pushed out of obstacles (feature 021), and the blast and its art follow the corrected landing point.
- **Crit roll independence.** Two targets hit by the same Cleave or Blink can show one crit and one normal number.
- **Cooldown start.** The cooldown starts when the skill is activated (Cleave, Storm) or when the blink fires (Mage), as today; a Cleave whose jump has not landed yet counts as used.

## Requirements *(mandatory)*

### Damage and targets

- **FR-001**: Titan's Cleave MUST deal 12 × the hero's attack to each target hit; Void Blink MUST deal 10 × the hero's attack to each target hit; each Arrow Storm arrow MUST deal 4 × the hero's attack to each target it hits. The three multipliers MUST be tuning values kept with the skill configuration.
- **FR-002**: Skill hits MUST crit using the hero's own crit chance and crit damage, the same way basic attacks do. Titan's Cleave and Void Blink MUST roll once per target hit. Each Arrow Storm arrow MUST roll once when fired, and that result applies to every target it hits.
- **FR-003**: Titan's Cleave MUST hit every regular enemy and every boss within its radius (220 px, unchanged), centred on the Warrior's position when he lands. Void Blink MUST hit every regular enemy and every boss within its blast radius (200 px, unchanged) around the landing point.
- **FR-004**: Bosses hit by Titan's Cleave MUST NOT be knocked back. Regular enemies hit by Titan's Cleave MUST be knocked back as today.
- **FR-005**: Kills by any skill MUST go through the same kill handling as basic-attack kills: XP, gold, drops, death effects, and boss-kill handling for bosses.
- **FR-006**: Skill cooldowns MUST stay at 5 s for all three heroes, stay a per-hero configuration value, and keep today's start rules (on activation; for the Mage, when the blink fires). The skill cooldown reduction from item options MUST still apply.

### Damage numbers

- **FR-007**: Every hit by any of the three skills on an enemy or a boss MUST show one floating damage number at the target, in the same style and with the same crit style as basic-attack numbers.
- **FR-008**: The damage-number pool MUST grow to about 100 labels (from 40), created once with the run scene. When no label is free, the number MUST be skipped, and the damage MUST still be dealt.

### Void Blink art

- **FR-009**: The Void Blink targeting window (2 s of play time, time slowed to 0.2×), the shrinking circle, tap-to-aim, the automatic blink and the obstacle push-out MUST keep today's behaviour.
- **FR-010**: During the targeting window, short lightning bolts MUST keep snapping from points outside the circle into the Mage, each brief, a few at a time. They MUST reuse the Mage's existing lightning art.
- **FR-011**: *(Removed at the play-test, 2026-11-05.)* No dome is drawn during the targeting window.
- **FR-012**: *(Removed at the play-test, 2026-11-05.)* No charging core is drawn during the targeting window.
- **FR-013**: The circle MUST be drawn above the bolts and MUST be cyan (changed from purple at the play-test, 2026-11-05). Its colour MUST be a tuning value.
- **FR-014**: The charge art (the bolts and the circle) MUST play at real game speed while the world is slowed, and MUST freeze while the game is paused.
- **FR-015**: On the blink, all charge art MUST be removed, the departure flash MUST play as today, and Explosion_5 MUST play forward once at the landing point, sized to the blast radius. Explosion_6 played forward MUST remain an easy swap (a configuration choice) in case Explosion_5 looks bad in testing.
- **FR-015a**: After every blink landing (tap or automatic), the Mage MUST be shielded for 2 s (a tuning value): he takes no damage from any source (enemy and boss contact, enemy and boss projectiles, boss attacks). The shield MUST show the Mana Recovery animation from `craftpix-net-207889-magic-buff-effects-pack-for-top-down-games` (12 frames) looping at the Mage, following him as he moves, and fading out over its last ~300 ms (a tuning value). It MUST be drawn on the ground layer, under the Mage, every other actor, the obstacles and every effect (play-test round 3, 2026-11-05). The shield runs on the game clock (FR-026), comes from a fixed pool (FR-027), and is removed when the run ends, the hero dies or the scene restarts. *(Added at the play-test, round 2, 2026-11-05.)*

### Arrow Storm art and behaviour

- **FR-016**: Arrow Storm MUST no longer fire the three 360° volleys.
- **FR-017**: On activation, the Archer MUST play the pack's Throwing animation once, and the bow drawn on the hero MUST be hidden from the moment the bow is released until it returns.
- **FR-018**: The thrown bow MUST show the bow's item art (`dex_bow`), spinning. It MUST move out to its orbit, then orbit the hero 3 times in 2.4 s. Its distance from the hero MUST be a fixed 50 px over the whole orbit (changed from 70 → 170 → 70 px at the play-test, 2026-11-05; a tuning value), and the orbit MUST stay centred on the hero as he moves. Afterwards the bow MUST fly back to the hero.
- **FR-019**: During the orbit, the bow MUST fire 16 arrows per orbit at an even rate (48 arrows in all), each from the bow's position, straight away from the hero. The arrows MUST have pierce 2, use the basic arrow's art and hit rules, and fly slower than the basic arrow (the speed is a tuning value).
- **FR-020**: The thrown bow SHOULD show the same glow as the bow on the hero (its enhancement-level outline). If planning finds this costly or complicated, the thrown bow MAY show the plain item art; the plan states which.
- **FR-021**: While the bow is out (from its release until it is back in the hero's hands), the Archer MUST keep moving under the player's control and MUST NOT make basic attacks. Basic attacks resume when the bow is back.
- **FR-021a**: During the orbit, the spinning bow MUST hit every regular enemy and every boss within a small radius of the bow (a tuning value) for 8 × the hero's attack, with one crit roll per hit, one damage number per hit and kills handled as in FR-005. The same enemy or boss MUST be hit by the bow at most once per orbit (at most 3 times per cast). Bosses MUST NOT be knocked back; the bow pushes no one. The multiplier is a tuning value. *(Added at the play-test, 2026-11-05.)*

### Titan's Cleave art and behaviour

- **FR-022**: On activation, the Warrior MUST play the pack's Jump Start animation, then Jump Loop while in the air. He rises about 55 px and slams down, with his shadow shrinking while he is in the air. The jump takes about 0.6 s, and the damage lands on landing (FR-003). Both animations MUST be added to the Warrior's hero animations for every Warrior look, including the bare Barbarian shown without armor.
- **FR-023**: On landing, the screen MUST shake briefly. The Ground Hit cracks MUST play their 8 frames under the actors and then fade out. A dust ring MUST spread outward to about the Cleave radius.
- **FR-024**: On landing, Earth Spikes MUST rise in two rings around the impact point, the inner ring first. Each spike plays its 12 rise frames, holds briefly, then sinks back by playing its frames in reverse, and disappears. Spike count, ring radii, size and timing are tuning values.
- **FR-025**: Today's drawn orange Cleave ring MUST no longer be shown.

### Shared rules

- **FR-026**: All skill art MUST play on the game clock (frozen while paused, scaled with the game speed), with the Blink charge as the one exception (FR-014). All of it MUST be freed when the skill ends, the run ends, the hero dies or the scene restarts. Nothing scheduled by a skill (arrows, damage, art) may happen after the run has ended.
- **FR-027**: Skill art MUST come from fixed pools created once with the run scene. Using a skill MUST NOT create or destroy game objects, tweens or textures, and MUST NOT allocate per frame. When a pool has no free entry, that visual is skipped, and the gameplay still happens.
- **FR-028**: Using a skill MUST stay rejected while the skill is on cooldown, while the Blink is aiming, or when the run has ended, as today. While a Storm orbit or a Cleave jump plays, the cooldown is running, so a second use is already rejected.

### Assets

- **FR-029**: The new effect frames (Explosion_5, one Explosion_6 frame plus its forward frames if kept as the fallback, Ground Hit, Earth Spike) MUST go through the effects-art build (feature 018) into committed effects art. The Archer's Throwing animation and the Warrior's Jump Start and Jump Loop animations MUST go through the hero-art build (feature 017), and the hero-art budget test MUST stay green (raised by the plan if needed).
- **FR-030**: The committed effects art MUST stay within a size budget enforced by the budget test. The plan decides whether to raise the 256 KB budget or add a second effects atlas, and by how much. Frames are built at about their drawn size.
- **FR-031**: The effects sources file MUST name each new pack (`craftpix-net-840730-free-animated-explosion-sprite-pack`, already listed; `craftpix-net-153715-fire-and-earth-magic-sprites-for-top-down-games`, CraftPix id 153715; `craftpix-net-207889-magic-buff-effects-pack-for-top-down-games`, CraftPix id 207889, Mana Recovery, added at play-test round 2), the files used, their build scale and the CraftPix file licence. The hero-art sources file MUST name any new animations used.

### Key Entities

- **Skill damage profile**: per skill, the attack multiplier, the radius (Cleave, Blink) and the crit rule (per target, or per arrow). Tuning values.
- **Void Blink charge art**: the lightning bolts, the dome frame and the backward core, tied to the targeting window.
- **Thrown bow**: the bow's item art (and glow) on its orbit path, which fires the storm arrows on a fixed schedule.
- **Cleave impact**: the cracks, dust ring and two spike rings placed around the landing point.
- **Damage-number label**: a pooled floating number, shared by basic attacks and skills.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: At the reference hero of stage 10 (level 15, band gear, 00:00), Titan's Cleave's average damage per enemy is about 3.8× today's (about 570 vs 150), Void Blink's about 6× (about 2,000 vs 320), and Arrow Storm's per arrow about 8× (about 180 vs 22). Checked by a unit test against the balance model; the multipliers are tuning values.
- **SC-002**: 100% of skill hits on enemies and bosses show a damage number while labels are free; crits show the crit style.
- **SC-003**: Bosses within a skill's area take its damage in 100% of casts and are never knocked back by it.
- **SC-004**: The Void Blink charge art (bolts and circle) keeps real speed while the world runs at 0.2×. Unit test on the clock. *(The core-frame part was dropped with FR-012 at the play-test.)*
- **SC-005**: Arrow Storm fires exactly 48 arrows per cast (when projectile slots are free) over 3 orbits in 2.4 s (±1 frame), each straight outward from the hero through the bow's position. The bow hits each enemy within its radius at most once per orbit. Unit test.
- **SC-006**: Titan's Cleave deals its damage at landing, about 0.6 s after the tap (±1 frame), and never at the tap. Unit test.
- **SC-007**: After the run scene is set up, 100 casts of each skill create zero new game objects, tweens or textures.
- **SC-008**: With 3,000 enemies on an iPhone 11-class device, the average frame time during a cast stays within 5% of the build before this feature, and none of the three casts causes a visible hitch (no single frame over 50 ms caused by the skill).
- **SC-009**: The committed effects art stays within its budget, enforced by the budget test.

## Assumptions

- The reference numbers in SC-001 come from the game's balance model (`combatBalance.rules.ts` plus the test pacing model), as shown in the pre-Phase A mockup. "Average" includes the hero's expected crit factor.
- "Attack" means the hero's in-run attack stat (`player.atk`), as the skills use today; the skill multiplier replaces the weapon's basic-attack multiplier (it is not stacked on it).
- Arrow Storm's per-enemy damage depends on how many arrows hit an enemy (about 2–3 for enemies near the hero). The spec fixes the damage per arrow, not per enemy.
- The basic arrow flies at 540 px/s; storm arrows start at about 400 px/s and keep today's 1.6 s range as a starting point. Both are tuning values.
- Only one bow base exists (`dex_bow`), so the thrown bow always shows it. A future second bow base would show its own art.
- The Throwing animation is added for every Archer look (`archer1`–`archer3`, and the bare Archer Guy), and Jump Start and Jump Loop for every Warrior look (`knight1`–`knight3`, and the bare Barbarian). All of them exist in those characters' pack animation files (checked 2026-11-05). The pack's animation timelines for the held weapon are ignored as today (the rig draws the weapon itself).
- The Archer plays Throwing once whether he stands or moves. The pack also has a Run Throwing animation; planning may use it while he moves if Throwing looks wrong in motion.
- The Explosion_5 and Explosion_6 frames are cyan; the lightning art already used for the Mage is cyan too.
- The Earth Spike art is drawn in 3/4 view with its own shadow. Spikes may be mirrored left and right for variety. They are drawn above the enemies; exact depth sorting with actors is not required.
- Screen shake is brief and small (a few px, about a quarter second), and does not move the world or the hit areas.
- The mockup's tuning (core size, bolt rate, dome alpha, spike size) is a starting point, decided by eye at the play-test with the user.
- Combat balance of basic attacks and enemies, and the in-run weapon skill cards, are out of scope; the Mage's large lead (from its crit build) is accepted for now.
