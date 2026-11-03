# Feature Specification: Stage Art, Slice B — Blocking Obstacles on the Sunlit Meadow

**Feature Branch**: `021-meadow-obstacles` (to be created by the user)

**Created**: 2026-11-02

**Status**: Draft

**Input**: User description: "Stage art slice B (feature 021): blocking obstacles on the Sunlit Meadow. Static tall props (trees, boulders, upright objects from the CraftPix Summer pack, which slice A excluded) become blocking obstacles on every Sunlit Meadow stage. Simple push-out/slide collision for the hero and enemies, no pathfinding. Spawns and drops skip obstacles. The boss arena clears or avoids them. Seeded per-stage layout, deterministic and resume-safe, pure rules (Principle IX). No fps drop at 3,000 enemies on an iPhone 11, no per-frame allocation. Builds on feature 020." Agreed design input from the pre-Phase A discussion (2026-11-01, memory note `project_next_feature_020_stage_art.md`): obstacles are static colliders with simple push-out/slide, no pathfinding; spawns and drops skip them; the arena clears or avoids them; the layout is seeded per stage. Clarification Q1 (below) replaced the tall pieces with short ones.

Pack check (2026-11-02, `~/Downloads/craftpix-901235-2d-rpg-summer-tileset/PNG`): the tall pieces (trees `tree_1`–`tree_12`, the big boulder `stones_1`, upright objects such as the scarecrow, signpost, lamp post, fence and well, and the houses) are 2–3 times the hero's height at 3/4 view and would cover actors; they are not used (Q1). The pack has no boxes or crates. Its short, solid pieces are: the rock pile (`stones_2`), the boulders (`stones_4`, `stones_6`, and the smaller `stones_3`, `stones_5`, `stones_7`), the barrel (`decor_10`) and the tree stumps (`tree_13`–`tree_15`). At about 0.4× of the pack size they are 24–60 px wide and 24–50 px tall, around the hero's size or smaller.

## Clarifications

### Session 2026-11-02

- Q: When the hero or an enemy stands behind a tall obstacle, how are they drawn? → A: no obstacle may ever cover the hero or an enemy. Obstacles are short, box-like pieces (rocks, a barrel, stumps), not tall pieces in 3/4 depth; trees, the big boulder, upright objects and houses are not used. Obstacles are always drawn under every actor.
- Q: Slice A's walk-over props include small stones and stumps; how does the player tell what blocks? → A: by kind, plus a stronger shadow. Every rock, stump and barrel blocks; the walk-over props keep only plants, mushrooms and mud puddles (the stones and stumps leave the prop set). Obstacles also get a clearly stronger ground shadow than the props.
- Q: What happens to obstacles inside the boss arena when it closes? → A: the obstacles inside the arena circle fade out and stop blocking while the arena is closed, and fade back in and block again when it opens.
- Q: Do obstacles block projectiles? → A: yes, every projectile, the hero's and the enemies'. **Replaced on 2026-11-02 after the T020 play-test (below).**

### Session 2026-11-02 (T020 play-test)

- Q4 reversed by the user: obstacles block no projectile and no attack. Hero arrows (including piercing ones), skill projectiles, enemy bolts and the staff's lightning all fly over obstacles; melee (sword, bare hands) and area attacks were already unblocked. The obstacle impact effect is dropped.
- Q: Enemies get stuck behind obstacles (they walk straight at the hero and only slide when they meet a rock at an angle). How should they get past? → A: steer around: an enemy pressing into an obstacle slides sideways along its edge towards the side nearer the hero, so it goes around instead of stopping. No pathfinding; it must hold at 3,000 enemies.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The meadow has rocks and other solid pieces the player must move around (Priority: P1)

A player starts a Sunlit Meadow stage. Scattered over the field lie short, solid pieces: rock piles, boulders, barrels and stumps. When the hero runs into one, the hero stops against it or slides along it instead of passing over it. Enemies chasing the hero also bump into obstacles and steer around them, so the player can use them to break up a crowd, but never to trap an enemy for good. Shots and attacks fly over obstacles. Nothing ever hides the hero or an enemy.

**Why this priority**: it is the point of the slice: obstacles make a stage a place with terrain.

**Independent Test**: start stage 1, walk into several obstacles from different sides, kite a crowd around a rock pile; compare with stage 1 before this feature (no obstacles).

**Acceptance Scenarios**:

1. **Given** a Sunlit Meadow stage, **When** the run starts, **Then** short obstacles (rock piles, boulders, barrels, stumps) lie on the field in addition to the walk-over props.
2. **Given** the hero moving straight into an obstacle, **When** the hero reaches it, **Then** the hero stops at it and never overlaps its blocking shape.
3. **Given** the hero moving into an obstacle at an angle, **When** the hero touches it, **Then** the hero slides along it in the direction of the move and keeps going once past it.
4. **Given** enemies chasing the hero with an obstacle in between, **When** they reach it, **Then** they steer around it (sliding along its edge towards the side nearer the hero, even when they meet it head-on) and keep chasing; no enemy ends up inside an obstacle or stays stuck behind it.
5. **Given** a crowd pressed against an obstacle by the crowd behind it, **When** the crowd keeps pushing, **Then** no enemy is pushed into or through the obstacle.
6. **Given** the hero or an enemy next to an obstacle, **When** it is drawn, **Then** the actor is drawn over the obstacle and is never covered by it.
7. **Given** an arrow, a skill projectile or an enemy bolt flying towards an obstacle, **When** it reaches it, **Then** it flies over it as if the obstacle were not there and hits what lies behind it.
8. **Given** the staff's lightning, a sword swing or a bare-hands attack aimed at an enemy behind an obstacle, **When** it strikes, **Then** it hits the enemy as if the obstacle were not there.

---

### User Story 2 - Obstacles never ruin a fight (Priority: P1)

Obstacles add terrain but never make a run unfair or broken: the hero never starts inside or boxed in by obstacles, enemies never spawn inside one, drops never land where they cannot be picked up, and boss fights stay fair.

**Why this priority**: blocking terrain without these rules produces stuck enemies, lost loot and unwinnable spots; that would be worse than no obstacles.

**Independent Test**: play several meadow stages to a boss, kill enemies next to obstacles, open chests next to obstacles, and check the start area and the arena.

**Acceptance Scenarios**:

1. **Given** any meadow stage, **When** the run starts, **Then** the area around the hero's start point is free of obstacles.
2. **Given** an enemy, swarm or rush spawning where an obstacle lies, **When** it appears, **Then** it appears outside every obstacle.
3. **Given** an enemy killed next to or against an obstacle, **When** its gem, chest or gear drop falls, **Then** the drop lies outside every obstacle and the hero can walk to it and pick it up.
4. **Given** a boss phase starting near obstacles, **When** the arena closes, **Then** the obstacles inside the arena circle fade out and stop blocking, so the boss fight is on open ground.
5. **Given** the arena opening after a boss fight, **When** the obstacles inside it fade back in, **Then** they block again, and anyone or any drop standing where one returns is moved just outside it.
6. **Given** any two obstacles, **When** the layout is built, **Then** the gap between them is wide enough for the hero and the largest regular enemy to pass, so no closed pockets trap anyone.

---

### User Story 3 - Each meadow stage keeps its own obstacle layout (Priority: P1)

The obstacles of a stage lie in the same places every time the stage is played, after a resume, and on every device; different meadow stages have different obstacle layouts.

**Why this priority**: a stable layout makes the terrain learnable, keeps a resumed run consistent, and lets server-run play use the same terrain later (Principle IX).

**Independent Test**: play stage 1 twice and resume a stage 1 run; play stage 6 and compare.

**Acceptance Scenarios**:

1. **Given** the same stage, **When** it is played again or a saved run is resumed, **Then** every obstacle lies in the same place with the same art, size and blocking shape.
2. **Given** two different meadow stages, **When** they are played, **Then** their obstacle layouts differ.
3. **Given** a layout, **When** it is built, **Then** it depends only on the stage and the look's data.
4. **Given** a resumed run, **When** the hero's saved position would be inside an obstacle, **Then** the hero is placed just outside it.

---

### User Story 4 - The player can tell what blocks (Priority: P2)

At a glance the player can tell a blocking obstacle from a walk-over prop, so the hero never stops against something that looked like decoration, or avoids something that could be walked over.

**Why this priority**: slice A scattered small stones and stumps as walk-over props; if obstacles looked like them, blocking would feel random (Clarification Q2).

**Independent Test**: show the user a meadow screen with props and obstacles and ask which pieces block; walk into each kind.

**Acceptance Scenarios**:

1. **Given** a meadow screen, **When** the player looks at it, **Then** every rock, stump and barrel blocks and every plant, mushroom and puddle can be walked over.
2. **Given** an obstacle next to a walk-over prop, **When** the player looks at them, **Then** the obstacle's ground shadow is clearly stronger than the prop's.

---

### User Story 5 - No slowdown (Priority: P1)

With 3,000 enemies on a meadow stage with obstacles, the game runs as smoothly on an iPhone 11 as the slice A build.

**Why this priority**: the constitution's mobile-first rule; collision against obstacles runs for every enemy every frame.

**Independent Test**: run stage 1 with the debug crowd at 3,000 enemies on an iPhone 11 and compare the frame rate with the slice A build.

**Acceptance Scenarios**:

1. **Given** a meadow stage with 3,000 enemies and its obstacles, **When** the player moves around, **Then** the frame rate is within about 3 fps of the slice A build in the same situation.
2. **Given** a run in progress, **When** the game runs, **Then** obstacle drawing and collision create no new objects per frame after the stage is set up.

---

### Edge Cases

- A dashing or knocked-back enemy, or the hero during a skill that moves it, meets an obstacle: it stops at or slides along it; it never ends up inside or on the far side of an obstacle.
- A lone enemy meets an obstacle head-on, exactly between it and the hero: it still picks a side and goes around; it never stays stuck.
- An enemy is wedged between an obstacle and a dense crowd: it may slow down while the crowd flows around (no pathfinding); it is never pushed inside.
- An obstacle lies near the field edge: the hero can still reach every part of the field outside the obstacles (no sealed corners).
- A swarm or rush pattern (ring, line) crosses obstacles: only the members that would land inside one are moved out.
- A drop scatters (several gems or a chest burst) next to an obstacle: every piece lands outside it.
- The hero shoots at an enemy behind a rock: the shot flies over the rock and hits the enemy.
- A shaman fires at the hero standing behind a rock: the bolt flies over the rock and hits the hero.
- The magnet or victory collect pulls gems towards the hero across an obstacle: gems fly over obstacles (drops are not projectiles).
- The hero, a boss drop or the victory chest is where an arena obstacle returns: it is moved just outside the obstacle.
- A stage of a look without art (themes 2–5) or the fallback look: no obstacles, gameplay exactly as today.
- The look's art fails to load: the stage falls back to the fallback look without obstacles, and the run still starts.
- The scene restarts or a new run starts: the previous stage's obstacles are removed and the new stage's are built.
- A walk-over prop would lie on or right next to an obstacle: it is placed elsewhere so the two do not visually clash.

## Requirements *(mandatory)*

### Obstacle pieces

- **FR-001**: Every Sunlit Meadow stage MUST carry blocking obstacles made from the Summer pack's short, solid pieces: the rock pile (`stones_2`), boulders (`stones_3`–`stones_7`), the barrel (`decor_10`) and tree stumps (`tree_13`–`tree_15`). Trees (`tree_1`–`tree_12`), the big boulder (`stones_1`), upright objects (scarecrow, banner, notice board, lamp post, gate, signpost, doghouse, standing stone, fence, lantern post, well) and houses MUST NOT be used.
- **FR-002**: Obstacles MUST be short: each is drawn at a scale chosen by eye so that it is no taller than about two thirds of the hero's on-screen height (32 px) and looks solid next to the 48 px hero; scales are data.
- **FR-003**: Each obstacle piece MUST have a blocking shape that matches the solid part of its picture (its outline on the ground, without the soft shadow), set per piece in data.
- **FR-004**: Obstacles MUST lie only inside the field, never in the edge strip, and MUST NOT stop the hero from reaching any part of the field outside them.

### Collision

- **FR-005**: The hero MUST NOT overlap any obstacle's blocking shape. Moving into one, the hero stops at it; moving at an angle, the hero slides along it (the part of the move along the obstacle is kept). There is no pathfinding.
- **FR-006**: Enemies (every type, at every size, including elites) MUST NOT overlap any obstacle. Crowd pressure, knockback and dashes MUST NOT push an enemy into or through an obstacle. An enemy that presses into an obstacle MUST steer around it: it moves sideways along the obstacle's edge towards the side nearer the hero (also when it meets the obstacle head-on) and resumes chasing once past, so a lone enemy never stays stuck behind an obstacle. A dense crowd may slow down around an obstacle. There is no pathfinding, and the steering MUST stay within the performance budget (FR-021, FR-022).
- **FR-007**: The obstacle rules (layout, blocking shapes, push-out, slide and steering) MUST be pure logic with no engine dependency, so they can later run on the server (Principle IX).
- **FR-008**: Obstacles MUST NOT block any projectile or attack (Q4 reversed, 2026-11-02): bow arrows (including piercing ones), skill projectiles, enemy bolts, the staff's lightning, the sword's swing, bare-hands attacks, area skills and the bomber's blast behave exactly as before this feature. Auto-aim keeps picking the nearest enemy as today. There is no obstacle impact effect.

### Drawing

- **FR-009**: Obstacles MUST always be drawn under every hero, enemy, boss, drop, projectile, effect, damage number and the arena wall, and over the ground, the edge and the walk-over props. No obstacle may ever cover an actor. They take the look's tier tint like the props.
- **FR-010**: The player MUST be able to tell what blocks by its kind: every rock, stump and barrel on the meadow blocks, and every walk-over prop is a plant, a mushroom or a mud puddle. The slice A stones and stumps (`stones_2`–`stones_7`, `tree_13`–`tree_15`) MUST be removed from the walk-over prop set. Every obstacle MUST also cast a ground shadow that is clearly stronger (darker or larger) than the props' shadows.
- **FR-011**: Every enemy type MUST stay clearly distinguishable against obstacles.

### Spawning, drops and the arena

- **FR-012**: When the boss arena closes, every obstacle that overlaps the arena circle MUST fade out and stop blocking; when the arena opens again, those obstacles MUST fade back in and block again. While they are faded out they are not drawn and nothing collides with them (the boss fight plays on open ground, as today). When they come back, any hero, enemy or drop that is inside one MUST be moved to the nearest free point. Obstacles outside the circle are unaffected.
- **FR-013**: Spawns MUST skip obstacles: no enemy, swarm member, rush member, split copy or boss may appear inside an obstacle; one that would is moved to the nearest free point. The hero's start point MUST have an obstacle-free area around it, sized in data.
- **FR-014**: Drops (gems, chests, gear, materials) MUST land outside every obstacle; a drop that would land inside one is moved to the nearest free point. Drops being pulled to the hero (magnet, victory collect) fly over obstacles.

### Layout

- **FR-015**: A stage's obstacle layout MUST be derived only from the stage and its look's data, so the same stage always gives the same layout on every run, resume and device; different meadow stages MUST give different layouts. Nothing about the layout is saved.
- **FR-016**: Obstacles MUST NOT overlap each other, and the gap between any two obstacles (and between an obstacle and the field edge) MUST be wide enough for the hero and the largest regular enemy to pass, so no closed pockets form. Small groups (for example two or three rocks together) are allowed when these gaps hold.
- **FR-017**: The number of obstacles MUST be the same on every meadow stage and every tier (tiers shift only the colour mood, as in slice A); the count is data, chosen by eye with the user.
- **FR-018**: Walk-over props MUST NOT be placed on or right next to an obstacle. The prop layout of each stage MAY change because of this and because of the smaller prop set (FR-010); pinned layout tests are updated with the reason. The prop count per stage stays 50.

### Art pipeline and budget

- **FR-019**: The obstacle art MUST be built by the existing stage art build script from the Summer pack, into the meadow look's output, counted in the same 512 KB per-look budget, with no image page larger than 2048 px; the build MUST fail when the budget is exceeded. `SOURCES.md` MUST list the new pieces.
- **FR-020**: Looks without art (themes 2–5) and the fallback look MUST have no obstacles, and their gameplay MUST be exactly as today.

### Performance

- **FR-021**: With 3,000 enemies on an iPhone 11, the frame rate on a meadow stage with obstacles MUST stay within about 3 fps of the slice A build in the same situation.
- **FR-022**: After a stage is set up, obstacle drawing and collision MUST create no objects per frame; the per-frame collision cost of an actor far from every obstacle MUST NOT grow with the number of obstacles on the field.

### Key Entities

- **Obstacle piece**: a short art piece of a look with its build scale and its blocking shape (relative to the picture), plus how often it appears.
- **Obstacle layout**: the obstacles placed on a stage's field, derived from the stage and its look; never saved. Also the source of the free areas that props, spawns and drops respect.
- **Look art** (existing, feature 020): gains the obstacle pieces, the obstacle count and the start-area clearance.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Every Sunlit Meadow stage shows obstacles; stages of themes 2–5 look and play as before this feature.
- **SC-002**: In automated tests, over 10,000 simulated steps of the hero and of enemies pushed against obstacles from every direction, no walker ever ends a step inside an obstacle.
- **SC-009**: In automated tests, a lone enemy placed directly behind each obstacle piece of the stage-1 layout, with the hero straight ahead on the far side, gets past the obstacle and reaches the hero within a few seconds of chase time (limit set in the plan); none stays stuck.
- **SC-003**: Playing or resuming the same stage 10 times gives the identical obstacle layout every time; stages 1 and 6 differ.
- **SC-004**: Over every meadow stage's layout, no spawn point, start point or drop position used in tests lies inside an obstacle, and every pair of obstacles leaves at least the required gap.
- **SC-005**: With 3,000 enemies on stage 1 on an iPhone 11, the frame rate is within 3 fps of the slice A build.
- **SC-006**: The meadow look's art download (props and obstacles together) stays at most 512 KB.
- **SC-007**: In a play test, the user can tell at a glance which pieces block, never loses sight of the hero or an enemy because of an obstacle, and no fight feels stuck or unfair because of them.
- **SC-008**: In automated tests, every projectile, enemy bolt and lightning strike behaves the same with and without obstacles on the field.

## Assumptions

- Feature numbering: this is feature 021, on a branch the user creates.
- The count of obstacles, their scales, blocking shapes, pick weights, the start-area clearance and the minimum gap are tuning values chosen by eye with the user and set in data.
- The field stays one open 3000×3000 square; obstacles are the only terrain.
- Gameplay outside walking (projectiles, attacks, damage values, auto-aim, rewards, stage time, bosses' attacks) is unchanged; boss fights play on open ground as today (FR-012).
- Saved data may be wiped (sole player); nothing about obstacles is saved.
- Out of scope: tall pieces drawn in 3/4 depth (trees, upright objects, houses), obstacles on the other four looks (slice C), pathfinding, destructible obstacles, obstacles that slow or damage, water or cliffs inside the field, different stage sizes or shapes, lobby stage art.
- The user creates the branch and commits; commit messages are printed in chat.
