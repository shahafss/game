# Feature Specification: Stage Art, Slice A — Stage Looks and the Sunlit Meadow

**Feature Branch**: `020-stage-art` (to be created by the user)

**Created**: 2026-11-01

**Status**: Draft

**Input**: User description: "Stage art, slice A: stage-art pipeline + Sunlit Meadow look." Agreed design input from the pre-Phase A discussion (2026-11-01, memory note `project_next_feature_020_stage_art.md`): every stage looks the same today (one code-drawn 64 px brown ground square repeated over the 3000×3000 field, a plain border line at the world edge, and an unused `background` field per theme). The five themes become a bright-to-dark arc drawn from one family of vector CraftPix packs: 1 Sunlit Meadow (pack 901235, 2D RPG Summer Tileset), 2 Autumn Forest (611011, Autumn), 3 Emerald Jungle (781551, Tropical), 4 Frostpeak Pass (891123, Winter), 5 Dark Crypt/Abyss (891134, 2D Top Down Dungeon Tileset, plus 101210, Skull and Bone RPG Icons). Slice A builds the art pipeline, the look data and the complete Sunlit Meadow; the other four looks come in slice C and blocking obstacles in slice B.

## Clarifications

### Session 2026-11-01 (Phase A)

- Q: Today's border is drawn just outside what the camera can show. Where does the meadow edge sit? → A: the camera may show a strip beyond the field and the edge is drawn there; the playable area, the hero's limits, spawning and the arena are unchanged (only the camera's limits grow by the edge's width).
- Q: Tall props such as trees would be drawn under the actors, so a hero could walk over a treetop. How are tall props handled? → A: no tall props in this slice. Only low, ground-level pieces that the hero and enemies can plausibly walk over are used (grass tufts, a flowering berry bush, low bushes, small stones and pebbles, stumps, mushrooms, mud puddles). Trees, large boulders and upright objects (barrels, signposts, fences, lamps, banners, scarecrows, hay stacks) are not used.

### Session 2026-11-01 (Phase B gate)

- Q: At about 0.4× most props are taller than half the hero (24 px). Which rule wins? → A: the 24 px cap; each piece's scale is lowered until it fits (most end up at about 0.2–0.3×).
- Q: The Summer pack has no flower piece. → A: the berry bush (greenery_9) counts as the flowering prop; "flowers" is reworded.
- Q: With one GPU layer for the props, off-screen props stay in the single draw call. How is FR-020's "cost no drawing" meant? → A: reworded to "no per-frame CPU work per prop, and off-screen props fill no pixels".

### Session 2026-11-02 (Phase D feedback)

- Q: There are too many props. → A: halve the meadow's prop count (420 → 210 on every meadow stage).
- Q: Should later tiers add props? → A: no. The prop count is the same in every tier; only the colour mood and the pollen density shift.
- Q: The tier colour shift is barely noticeable. → A: make it clearly noticeable when tier I and tier X are compared, while tier X stays recognisably the meadow.
- Q: Pollen and vignette are hard to see, and they seem to follow the camera. → A: both are made clearly visible. The pollen specks stay in place in the world (they drift, but the camera moves past them). The vignette (the darkened screen edges) stays tied to the screen, since that is what a vignette is (user chose option A).
- Q: Where does the Phaser 4.0.0 global workaround (SpriteGPULayer reads a global `Phaser`) live? → A: once at game boot, not in the stage look system.

### Session 2026-11-02 (Phase D feedback, round 2)

- Q: Still too many props. → A: 50 props on every stage.
- Q: The pollen is now so visible it could be mistaken for projectiles. → A: make it as faint as the first version or fainter, and do not add pollen in later tiers; the tier table shifts only the colour mood (tint and vignette). Reviews are skipped for these value changes (user decision).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The first stage looks like a sunny meadow (Priority: P1)

A player starts stage 1. Instead of a brown grid, the hero stands in a bright, painted meadow: soft grass ground with low meadow pieces scattered around (grass tufts, a flowering berry bush, low bushes, small stones, stumps, mushrooms, mud puddles), a few drifting specks of pollen in the air, and a gentle frame of shade at the screen edges. Walking to the edge of the field, the player sees a meadow-style boundary (a cliff or cobble edge) instead of a thin line. Everything else (enemies, the hero, gems, chests, damage numbers, the boss arena) plays exactly as before.

**Why this priority**: it is the visible point of the feature; the first stage is the first impression of the game, and it should look bright and inviting.

**Independent Test**: start stage 1 and look around the field, walk to each edge, fight through a boss; compare gameplay (movement, spawning, the arena, drops) with the build before this feature.

**Acceptance Scenarios**:

1. **Given** stage 1, **When** the run starts, **Then** the ground is the meadow grass, with low meadow props (grass tufts, a flowering berry bush, low bushes, small stones, stumps, mushrooms, mud puddles) scattered over the field and pollen drifting on screen.
2. **Given** a Sunlit Meadow stage, **When** the hero walks up to any side of the field, **Then** a meadow-style edge marks the boundary, and the hero stops at the same place it stops today.
3. **Given** a Sunlit Meadow stage, **When** the hero, enemies, drops or effects pass over a prop, **Then** they are drawn on top of it and nothing blocks or slows anyone (props are decoration only).
4. **Given** a Sunlit Meadow stage, **When** a boss arena closes, **Then** the arena wall, the boss fight and the props under it behave and look as the arena does today, on the meadow ground.
5. **Given** a crowd of enemies of every type on the meadow, **When** the player looks at the screen, **Then** each enemy is clearly distinguishable from the ground and the props.

---

### User Story 2 - Each stage keeps its own layout (Priority: P1)

The props of a stage sit in the same places every time the stage is played, after a resume, and on every device, so a stage feels like a place rather than random noise.

**Why this priority**: a stable layout is what makes a stage a place; it is also needed so a resumed run looks the same and so the layout can later be shared with server-run play.

**Independent Test**: play stage 1 twice and resume a stage 1 run; the props are in the same places. Play stage 6 (Sunlit Meadow II); its layout differs from stage 1.

**Acceptance Scenarios**:

1. **Given** the same stage, **When** it is played again or a saved run of it is resumed, **Then** every prop is in the same place, with the same art and size.
2. **Given** two different stages with the same look, **When** they are played, **Then** their layouts differ.
3. **Given** a layout, **When** it is built, **Then** it depends only on the stage and the look's data (not on the time, the device, the run or anything random at run time).

---

### User Story 3 - Higher tiers feel a little harsher (Priority: P2)

Sunlit Meadow II–X (stages 6, 11, …, 46) keep the meadow look but, tier by tier, the light turns clearly duskier (the number of props and pollen specks stays the same). Meadow X is still clearly a meadow.

**Why this priority**: gives the ten tiers of a look a sense of progress without new art; it matters less than the look itself.

**Independent Test**: play Sunlit Meadow I and X (stage 1 and stage 46) and compare.

**Acceptance Scenarios**:

1. **Given** a higher tier of a look, **When** the stage starts, **Then** its colour mood is a step duskier than the tier before; the prop and pollen counts do not change.
2. **Given** tier X of the Sunlit Meadow, **When** it starts, **Then** it is clearly duskier than tier I side by side, yet still recognisably the meadow.

---

### User Story 4 - Stages name the new theme arc (Priority: P2)

The stage names and descriptions in the lobby and in run results follow the new arc: Sunlit Meadow, Autumn Forest, Emerald Jungle, Frostpeak Pass, Dark Crypt (working names), each with tiers I–X as today.

**Why this priority**: the names should match what the player sees; the change is data only.

**Independent Test**: open the stage select and check the names and descriptions of stages 1–5 and of a few higher tiers.

**Acceptance Scenarios**:

1. **Given** the stage select, **When** the player looks at stages 1–5, **Then** they are named after the new arc, with a fitting one-line description each; stages 6–50 add tier numerals II–X as today.
2. **Given** any stage, **When** it is played, its progress, unlocks, rewards and saved data are unchanged (stage identities do not change).

---

### User Story 5 - No slowdown and a small download (Priority: P1)

With 3,000 enemies on the meadow, the game runs as smoothly on an iPhone 11 as it does today, and starting a stage downloads only the art of that stage's look.

**Why this priority**: the constitution's mobile-first rule (iPhone 11, crowds up to 3,000 enemies, allocation-free hot paths).

**Independent Test**: run stage 1 with the debug crowd spawn at 3,000 enemies on an iPhone 11 and compare the frame rate with the build before this feature; check what a stage start downloads.

**Acceptance Scenarios**:

1. **Given** a meadow stage with 3,000 enemies, **When** the player moves around, **Then** the frame rate is within about 3 fps of today's build in the same situation.
2. **Given** a run in progress, **When** the game runs, **Then** the stage art creates no new objects per frame after the stage is set up.
3. **Given** a stage of a look whose art is not built yet (themes 2–5 in this slice), **When** it starts, **Then** it shows the fallback look and downloads no stage art.

---

### Edge Cases

- A run is resumed: the same layout is rebuilt; nothing about the layout is saved.
- The scene restarts or a new run starts: the previous stage's props, particles and overlay are all removed, and the new stage's look is built.
- The screen is resized or rotated: the vignette keeps covering the whole screen edges and the particles keep filling the view.
- A prop lands where the hero starts or where an arena closes: no effect on play (props are decoration only); props may sit under the hero.
- The game is paused or runs at debug speed: particles freeze with the game and move at the game speed.
- The look's art fails to load: the stage falls back to the fallback look and the run still starts.

## Requirements *(mandatory)*

### Looks and stage data

- **FR-001**: Each stage MUST name the look it is drawn with by a look id. In this slice every stage of a theme uses that theme's look; the data MUST allow a different look per stage later without changes outside the stage data.
- **FR-002**: The unused theme `background` field MUST be replaced by the look id, in the game's stage data and in the server's copy of it, which MUST stay in step with each other.
- **FR-003**: The five themes MUST be renamed to the new arc, with a new one-line description each: 1 Sunlit Meadow, 2 Autumn Forest, 3 Emerald Jungle, 4 Frostpeak Pass, 5 Dark Crypt (names 1, 2, 3 and 5 are working names and may be changed later as data only). Stage identities, numbering, tiers I–X and everything tied to a stage (progress, unlocks, rewards, stage time, bosses) MUST NOT change.
- **FR-004**: Looks that have no art yet (themes 2–5 in this slice) MUST use a fallback look that is today's ground and world edge.

### Sunlit Meadow look

- **FR-005**: The Sunlit Meadow ground MUST be the Summer pack's tileable grass, repeated over the whole field without visible seams, at a scale chosen by eye (about half the pack size). Its colour MAY be muted or darkened so that enemies stay clearly visible (FR-011).
- **FR-006**: The field's boundary MUST be shown as a meadow-style edge built from the Summer pack's cliff or cobble land tiles, drawn in a strip just outside the field along all four sides, in place of today's border. The camera MUST be able to show that strip when the hero is near an edge (its limits grow by the strip's width). The hero's movement limits, enemy spawn points, the arena's placement and the playable area MUST stay as today.
- **FR-007**: The field MUST carry non-blocking props from the Summer pack, using only low, ground-level pieces that the hero and enemies can plausibly walk over: grass tufts, a flowering berry bush (the pack has no separate flower piece), low bushes, small stones and pebble piles, stumps, mushrooms and mud puddles. Trees, large boulders, buildings, rivers and upright objects (for example barrels, signposts, fences, lamps, banners, scarecrows, hay stacks) MUST NOT be used. Each prop is drawn at a scale chosen by eye per piece so that none stands taller than half the hero's on-screen height (24 px); the height cap wins over any target scale (most pieces end up at about 0.2–0.3× the pack size).
- **FR-008**: Props MUST be decoration only: they MUST NOT block, slow or hide-from-targeting the hero, enemies, projectiles or drops, and MUST NOT change spawning, the arena or any other rule.
- **FR-009**: Props MUST be drawn under every hero, enemy, boss, drop, projectile, effect, damage number and the arena wall.
- **FR-010**: The meadow MUST show a light ambient effect of drifting pollen specks over the view, drawn by the game (no pack art), and a screen-edge vignette in the look's colour mood; both MUST be clearly visible. The pollen specks MUST stay in place in the world (they drift on their own, but do not move with the camera); the vignette is tied to the screen.
- **FR-011**: Every enemy type, at every size and with the elite tint, MUST stay clearly distinguishable from the meadow ground and props.

### Layout

- **FR-012**: A stage's prop layout MUST be derived only from the stage (its number) and its look's data, so the same stage always produces the same layout, on every run, resume and device.
- **FR-013**: Different stages of the same look MUST produce different layouts.
- **FR-014**: Props MUST NOT overlap each other so much that they form clumps, and MUST stay inside the field.

### Tiers

- **FR-015**: Each look MUST have a tier table (I–X) giving, per tier, its colour mood (tint and vignette strength); the prop and pollen counts MUST be the same in every tier. The colour shift from tier I to tier X MUST be clearly noticeable side by side, yet tier X keeps the look's mood.

### Art pipeline and budget

- **FR-016**: The look's art MUST be built by a repeatable build script from the packs in the user's Downloads folder, in the same way as the hero and effects art (features 017–019); pack files MUST NOT be copied into the repository, only the built output and a sources note listing every pack and its CraftPix licence.
- **FR-017**: One look's built art MUST be at most 512 KB (image plus compressed data, counted as the hero and effects budgets count it), with no image page larger than 2048 px; the build MUST fail when the budget is exceeded.
- **FR-018**: Only the art of the look of the stage being started MUST be downloaded for a run.

### Performance

- **FR-019**: With 3,000 enemies on an iPhone 11, the frame rate on a meadow stage MUST stay within about 3 fps of today's build in the same situation.
- **FR-020**: After a stage is set up, the stage art MUST create no objects per frame; the props MUST cost no per-frame CPU work per prop, and props that are off screen MUST fill no pixels; the look MUST NOT use full-screen filters.

### Key Entities

- **Look**: a stage's visual identity, named by a look id: its ground, its edge, its prop set (art pieces with scale and how often each appears), its ambient effect and its colour mood. Five looks exist; one (Sunlit Meadow) has art in this slice, the others use the fallback.
- **Tier table**: per look, ten entries (I–X) of colour mood (the prop and pollen counts are the same in every tier).
- **Stage layout**: the props placed on a stage's field, derived from the stage and its look; never saved.
- **Stage** (existing): gains a look id in place of the unused background field; its name and description follow the new theme arc.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Stage 1 (and every Sunlit Meadow tier) shows the meadow ground, edge, props, pollen and vignette; stages of themes 2–5 look as they do today.
- **SC-002**: Playing or resuming the same stage 10 times gives the identical prop layout every time; stages 1 and 6 have different layouts.
- **SC-003**: With 3,000 enemies on stage 1 on an iPhone 11, the frame rate is within 3 fps of the build before this feature.
- **SC-004**: The Sunlit Meadow art download is at most 512 KB, and starting a stage of themes 2–5 downloads no stage art.
- **SC-005**: Movement limits, spawning, the boss arena, drops and all stage rewards behave identically to the build before this feature (existing automated tests pass unchanged, except those that check stage names and the one that checks the removed `background` field).
- **SC-006**: In a play test, the user can pick out every enemy type against the meadow at a glance.

## Assumptions

- Feature numbering: this is feature 020, on a branch the user creates.
- Art: the six CraftPix packs are already in `~/Downloads` (folders `craftpix-901235-2d-rpg-summer-tileset`, `craftpix-611011-2d-rpg-autumn-tileset`, `craftpix-781551-2d-rpg-tropical-tileset`, `craftpix-891123-2d-rpg-winter-tileset`, `craftpix-891134-2d-top-down-dungeon-tileset`, `craftpix-net-101210-skull-and-bone-rpg-icons`); slice A builds only from the Summer pack. All six use the CraftPix file licence.
- Scales (ground about 0.5×, props per piece under the 24 px cap), prop choices, densities, tints, vignette and pollen amounts are tuning values chosen by eye and set in data.
- The field stays one open 3000×3000 square for every stage; different sizes and shapes (rectangles, corridors) are a later feature.
- Saved data may be wiped (sole player, no migrations before beta); stage ids do not change anyway.
- Tall props such as trees and boulders are left for slice B, where they can become blocking obstacles.
- Out of scope: blocking obstacles (slice B), the art of the other four looks (slice C), stage art in the lobby stage select, music and sound, a graphics quality setting, different stage sizes or shapes.
- The user creates the branch and commits; commit messages are printed in chat.
