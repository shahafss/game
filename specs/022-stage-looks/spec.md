# Feature Specification: Stage Art, Slice C — The Other Four Stage Looks

**Feature Branch**: none of its own. All stage art slices go into one PR, so this feature works on the current branch (today `020-021-stage-art`, to be renamed by the user).

**Created**: 2026-11-02

**Status**: Draft

**Input**: User description: "Stage art, slice C (feature 022): the other four stage looks. Builds on feature 020 (slice A: stage-art pipeline, look data, Sunlit Meadow ground/edge/props/pollen/vignette/tier tint) and feature 021 (slice B: blocking obstacles on the Sunlit Meadow, enemy steering, arena fade, drops outside, DEV outlines). Stages cycle through five themes (stage 1 meadow, 2 autumn, 3 jungle, 4 frost, 5 crypt, 6 meadow ...); today stages of themes 2-5 draw the fallback look (no art). Give each of the four remaining looks its full art, the same layers the meadow has: tileable ground, themed edge strip outside the field, walk-over props (low pieces only, same 24 px cap), blocking obstacles (short pieces, same rules and collision as slice B), ambient particles, vignette, and tier I/X mood endpoints (gentle shift, mood stays). Looks and packs (all CraftPix vector, already downloaded, same family as the meadow): 2 Autumn Forest (611011), 3 Emerald Jungle (781551, Tropical), 4 Frostpeak Pass (891123, Winter), 5 Dark Crypt (891134, Top Down Dungeon, plus 101210 Skull and Bone RPG Icons). Same rules as slices A and B: smooth/vector style only, 512 KB budget per look, only the current stage's look is loaded, seeded deterministic resume-safe layout, no per-frame allocation, no visible fps drop (within 3 fps) at 3,000 enemies on an iPhone 11, readability of enemies and drops on each ground. Projectiles and attacks are never blocked by obstacles. Out of scope: lobby stage-select art, music, graphics quality setting, different stage sizes or shapes, animated scenery (unless clarified), tall 3/4 pieces such as trees and houses as obstacles."

Pack check (2026-11-02, previews of the packs in `~/Downloads`):

- **Autumn (611011), Tropical (781551) and Winter (891123)** have the Summer pack's layout: a seamless 256 px ground (`bg`), 18 `land_*` tiles including cliff edges (for the themed edge), and `greenery_*`, `stones_*`, `tree_*` and `decor_*` pieces in the same 3/4 vector style. Each has short solid pieces like the meadow's (boulders, rock piles, stumps, barrels or logs) and tall ones that are not used (trees, palms, moai statues, houses, huge boulders).
- Autumn's ground is a yellow-olive grass with orange and red trees. Tropical's is a deep, saturated green (the green enemies' readability risk is highest here). Winter's is near-white snow, so white or pale drops, gems and effects risk getting lost on it.
- **Dungeon (891134)** is different: one dark stone floor tile (`land`), stone wall pieces (`wall_*`, `bricks_*`), no land edge tiles, and many `decor_*` pieces (crates, barrels, chests, columns, acid pools, gold piles, cracks, cobwebs, a fire animation for torches). **Skull and Bone icons (101210)** are 48 item icons (skulls, bones), drawn as icons rather than as floor pieces.

## Clarifications

### Session 2026-11-02

- Q1: How do the new looks' ambient particles behave? → A: B, they also move per look: autumn leaves drift down and sway, jungle fireflies drift and pulse in brightness, snow falls on the frost look, and dust hangs and drifts slowly in the crypt. The meadow's pollen stays as it is.
- Q2: The dungeon pack has no land edge tiles; what is the crypt's edge? → A: B, a stone wall strip made from the pack's wall pieces, with lit torches every so often that use the pack's fire animation. The torches are the only animated scenery in the game.

### Session 2026-11-02 (Phase B gate)

- Q: How are stages 2–5 and 46–50 reached for the manual checks? → A: they are already unlocked on the user's dev account; no DEV unlock is added.
- Q: Torches on all four crypt walls or only some sides? → A: all four walls (upright torches on every side).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Every theme has its own look (Priority: P1)

A player who reaches stage 2, 3, 4 or 5 (and every later stage of those themes) sees a place that matches the theme's name: an autumn forest floor with fallen leaves, a jungle, a snowy pass, a dark crypt. Each looks as finished as the Sunlit Meadow: its own ground, a themed border around the field, scattered walk-over pieces, a soft vignette and ambient particles. The five looks together read as a journey from bright to dark.

**Why this priority**: today four of the five themes still draw the plain fallback ground, so most stages look unfinished. This is the point of the slice.

**Independent Test**: start stages 2, 3, 4 and 5 (DEV stage select) and compare each with the fallback look of today and with stage 1.

**Acceptance Scenarios**:

1. **Given** a stage of theme 2, 3, 4 or 5, **When** the run starts, **Then** it draws that theme's ground, edge, walk-over props, particles and vignette, and no part of the fallback look shows.
2. **Given** stages 1 to 5 played in order, **When** the player compares them, **Then** each is clearly a different place, and they go from the bright meadow to the dark crypt.
3. **Given** two stages of the same theme at tier I and tier X (for example stages 2 and 47), **When** compared, **Then** tier X is gently duskier, the field and its pieces are the same kind, and the mood stays recognisably the same look.
4. **Given** any of the four looks, **When** the player walks to the field's border, **Then** a themed edge (cliffs, a hedge of the theme, or a crypt wall) is drawn outside the field and the camera never shows empty space beyond it.

---

### User Story 2 - Every theme has its own obstacles (Priority: P1)

On every stage of the four themes, short, solid pieces that belong to the theme (autumn stumps and rocks, jungle rocks and logs, snowy rocks, crypt crates, barrels and broken columns) lie on the field and block the hero and enemies exactly as the meadow's do: the hero stops or slides, enemies steer around, shots fly over, nothing ever covers an actor, the boss arena fades the ones it covers, and drops land outside them.

**Why this priority**: slice B made obstacles part of the meadow's play; without them the other themes would play differently from stage 1.

**Independent Test**: on stages 2 to 5, walk into obstacles from several sides, kite a crowd around them, shoot over them, fight a boss whose arena covers some; DEV outlines on.

**Acceptance Scenarios**:

1. **Given** a stage of theme 2–5, **When** the run starts, **Then** obstacles of that theme lie on the field, the same number on every stage and tier of the look.
2. **Given** the hero or an enemy moving into any of these obstacles, **When** it reaches it, **Then** it behaves exactly as on the meadow (stop, slide, steer around, never overlap).
3. **Given** any of these looks, **When** the player looks at the field, **Then** they can tell by kind what blocks: the theme's walk-over pieces (plants, leaves, puddles, cracks, small bones) never block, and its obstacles carry the stronger ground shadow.

---

### User Story 3 - Enemies, drops and effects stay easy to read on every ground (Priority: P2)

On the saturated jungle green, the near-white snow and the dark crypt floor, the player still picks out every enemy, gem, chest, gear drop and damage number at a glance, as on the meadow.

**Why this priority**: a nice-looking stage that hides the danger or the loot is worse than the plain one.

**Independent Test**: on each of stages 2 to 5, spawn a debug crowd of every enemy type and drop gems, a chest and gear; check by eye on a phone.

**Acceptance Scenarios**:

1. **Given** the jungle look, **When** green enemies cross it, **Then** they stand out from the ground as clearly as on the meadow.
2. **Given** the frost look, **When** gems, pale drops, white damage numbers or light effects appear, **Then** they stay clearly visible on the snow.
3. **Given** the crypt look, **When** dark enemies cross it, **Then** they stay clearly visible on the dark floor.

---

### User Story 4 - Loading and frame rate stay as they are (Priority: P2)

Starting any stage takes as long as starting the meadow, and the game runs as smoothly on every look as on the meadow, also with a full crowd.

**Why this priority**: the game is played on phones; a look must never cost play quality.

**Independent Test**: iPhone 11, debug crowd 3,000 on stages 2 to 5, compared with stage 1.

**Acceptance Scenarios**:

1. **Given** any stage, **When** it starts, **Then** only that stage's look is downloaded, never the other looks.
2. **Given** 3,000 enemies on a stage of each new look on an iPhone 11, **When** compared with stage 1 of the same build, **Then** the frame rate is within 3 fps.

### Edge Cases

- A stage resumed after a reload shows the exact same props and obstacles as before the reload.
- A look's art fails to load: the stage falls back to the fallback look without obstacles, as slice A does, and stays playable.
- The boss arena on any new look closes over obstacles: they fade out and stop blocking, then come back, as on the meadow.
- The run start point and the E2E reference point stay free of obstacles on every look.
- A look whose pack has fewer suitable short pieces than the meadow still has enough variety that the field does not look repetitive; a piece may be used more often.
- The crypt has no land edge tiles: its edge is made from its wall pieces, with animated torches (Q2).
- Falling particles (leaves, snow) that leave the view reappear on the other side, as the meadow's pollen does; they never pile up or stop.
- Theme names stay as they are today (Autumn Forest, Emerald Jungle, Frostpeak Pass, Dark Crypt); renaming them is data only and not part of this feature.

## Requirements *(mandatory)*

### Functional Requirements

**Looks**

- **FR-001**: Each of the four looks (Autumn Forest, Emerald Jungle, Frostpeak Pass, Dark Crypt) MUST get the full set of layers the Sunlit Meadow has: a tileable ground, a themed edge strip outside the field (camera limits as on the meadow), walk-over props, blocking obstacles, ambient particles, a vignette and tier I / tier X mood endpoints.
- **FR-002**: Each look MUST be built only from its own pack (the crypt also from the Skull and Bone icons), in the smooth vector style of the meadow; no pixel art and no pieces from another theme's pack.
- **FR-003**: Walk-over props MUST be low pieces only, under the same height cap as the meadow's props, and MUST NOT block; they MUST NOT include any kind of piece that is an obstacle in the same look.
- **FR-004**: The tier shift MUST stay gentle on every look, as on the meadow: tiers change only the colour mood and the vignette, never the number or kinds of props, obstacles or particles.
- **FR-005**: The ambient particles MUST suit the look and move in its own way (Q1): on the autumn look, leaves drift down and sway; on the jungle look, fireflies drift and pulse in brightness; on the frost look, snow falls; on the crypt look, dust hangs and drifts slowly. Particles stay faint background (never mistaken for gems, drops or enemy shots), stay world-anchored as the meadow's pollen does, and keep the same count on every tier. The meadow's pollen does not change.
- **FR-006**: The crypt's edge MUST be a stone wall strip built from the dungeon pack's wall pieces, with lit torches at intervals along it that play the pack's fire animation (Q2). The torches are part of the edge only (never inside the field), are drawn outside the field, and never block or light anything.
- **FR-007**: No look piece may be animated except the particles (FR-005) and the crypt's edge torches (FR-006); ground, props and obstacles stay still.

**Obstacles**

- **FR-008**: Each look MUST carry blocking obstacles made from its pack's short, solid pieces, under the same height and size rules as the meadow's (never taller than about two thirds of the hero, drawn under every actor). Tall pieces (trees, palms, statues, houses, huge boulders, tall walls) MUST NOT be used as obstacles.
- **FR-009**: All slice B obstacle rules MUST apply unchanged on every look: blocking shapes per piece, push-out and slide for the hero, push-out, slide and steering for enemies, no projectile or attack blocked, spawns and drops outside obstacles, the boss arena fades and unblocks the obstacles it covers, the start point and E2E reference point stay clear, gaps wide enough for the hero and the largest enemy, and the DEV outline toggle shows them.
- **FR-010**: Each look's obstacles MUST have the clearly stronger ground shadow of slice B, in a colour that suits the look's ground.
- **FR-011**: The number of obstacles MUST be the same on every stage and tier of a look; it MAY differ between looks.

**Layout and loading**

- **FR-012**: The prop and obstacle layout of every stage MUST be derived only from the stage and its look's data, deterministic and identical on resume, using the same pure layout rules as slices A and B, with no engine dependency.
- **FR-013**: The meadow's layout, art and play MUST NOT change: every meadow stage gives the same props and obstacles as before this feature.
- **FR-014**: Only the current stage's look MUST be downloaded; each look's art download (ground, edge, props and obstacles together) MUST stay at most 512 KB.
- **FR-015**: Each look's art MUST be built by the existing stage art build script from its pack, with its sources and licence recorded as for the meadow.
- **FR-016**: The fallback look MUST stay for a look whose art fails to load, as in slice A. After this feature every theme has art, so the fallback is used only on a load failure.

**Readability**

- **FR-017**: Every enemy type, gem, chest, gear drop, damage number and hit effect MUST stay clearly distinguishable on every look's ground; each ground MAY be muted or tinted for this, as the meadow's is.
- **FR-018**: Readability MUST be reached by changing the look (ground tint, prop tint, vignette), never by changing enemies, drops or effects.

**Performance**

- **FR-019**: With 3,000 enemies on an iPhone 11, every new look's frame rate MUST stay within about 3 fps of the meadow's in the same build.
- **FR-020**: After a stage is set up, drawing and particles of every look MUST create no objects per frame, as on the meadow.

### Key Entities

- **Look**: one of the five stage looks; after this feature all five have art: ground, edge, props, obstacles, particles, vignette, tier endpoints.
- **Look art**: a look's built pictures and their data (ground and prop tints, edge width, prop and obstacle pieces with weights, counts, start-clear radius, particle and vignette colours).
- **Obstacle piece**: a solid piece of a look with its blocking shape, as in slice B.
- **Particle style**: how a look's ambient particles look and move (Q1): falling and swaying leaves, pulsing fireflies, falling snow, hanging dust, or the meadow's drifting pollen.
- **Edge torch**: an animated torch on the crypt's edge wall (Q2), decoration only.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Every stage of the 50 draws its theme's own look; no stage draws the fallback look when its art loads.
- **SC-002**: Every one of the four new looks passes the slice B obstacle tests: over the layouts of every stage of the look, no start point, spawn point or drop lies inside an obstacle; hero and enemies never overlap one; a lone enemy behind each obstacle reaches the hero within the slice B time limit.
- **SC-003**: Playing or resuming the same stage 10 times gives the identical layout every time, for every look; meadow stages give the same layout as before this feature.
- **SC-004**: Each look's art download stays at most 512 KB, and starting a stage downloads only its own look.
- **SC-005**: With 3,000 enemies on stages 2, 3, 4 and 5 on an iPhone 11, the frame rate of each is within 3 fps of stage 1 in the same build.
- **SC-006**: In a play test on a phone, the user finds every enemy type and every drop kind easy to see on all four new looks, and can tell at a glance what blocks.
- **SC-007**: In a play test, the user agrees that stages 1 to 5 read as one art family going from bright to dark, and that each look matches its theme's name.
- **SC-008**: The crypt's torches and every look's particles keep moving the whole stage, with no extra frame-rate cost beyond SC-005.

## Assumptions

- The four packs are the ones already downloaded to `~/Downloads` and checked in the slice A discussion; their CraftPix licence allows use in the game, as for the Summer pack.
- The packs' short solid pieces are enough for each look's obstacles; where one has few, a piece is used more often. The exact pieces, scales, shapes, weights and counts are chosen in planning and tuned by eye with the user, as on the meadow.
- The crypt may use small skull and bone icons as walk-over floor scatter, scaled down to the prop height cap; whether they look right is part of the by-eye tuning.
- Water, lakes, rivers, cliffs inside the field and acid pools that damage are not used inside the field (no terrain that changes play other than obstacles); acid or puddle pictures may appear as harmless walk-over props.
- Each look's ground tint, prop tint, vignette colour and tier endpoints start from the meadow's rules and are tuned by eye; the meadow's values do not change.
- Gameplay outside obstacles (projectiles, attacks, damage, rewards, bosses, stage time) is unchanged.
- Out of scope: lobby stage-select art, music and sound, a graphics quality setting, different stage sizes or shapes, theme renames, tall 3/4 pieces as obstacles, terrain that slows or damages.
