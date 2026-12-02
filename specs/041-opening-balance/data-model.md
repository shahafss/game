# Data Model: Opening balance (feature 041)

No stored data changes. These are the frozen tables and constants of the rule modules.

## Strength step (`src/data/enemies.config.ts`)

| Field | Type | Meaning |
|---|---|---|
| `fromFraction` | number, 0 to 1 | Share of the stage length at which the step starts (inclusive) |
| `hp` | number > 0 | Factor on the stage's start HP of a regular archetype |
| `damage` | number > 0 | Factor on the stage's start damage of a regular archetype |

`REGULAR_STRENGTH_STEPS` (frozen, sorted by `fromFraction`, first row at 0):

| `fromFraction` | Stage time (15:00 stage) | `hp` | `damage` |
|---|---|---|---|
| 0 | 0:00 | 0.08 | 1 |
| 2/15 | 2:00 | 0.6 | 1.3 |
| 1/3 | 5:00 | 1.5 | 1.9 |
| 1/2 | 7:30 | 2.6 | 2.7 |
| 2/3 | 10:00 | 3.8 | 3.9 |
| 5/6 | 12:30 | 6.5 | 6.5 |

Rules: `hp` and `damage` strictly rise down the table; the last row is within 10% of `TIME_HP_DAMAGE_RISE` (6.9).
Regular archetype = every `EnemyArchetype` except `boss` and `elite`. `boss` and `elite` do not read the table. This is wider than the code's `RegularArchetype` type: it includes
`splitterCopy`; say so in the table's doc comment.

## Arrival-rate knot (`src/data/spawnSchedule.rules.ts`)

| Field | Type | Meaning |
|---|---|---|
| `fraction` | number, 0 to 1 | Share of the stage length |
| `rate` | number > 0 | Regular enemies a second on stage 1 normal at that time |

`SPAWN_RATE_KNOTS` (frozen): (0, 0.7), (1/30, 0.7), (2/15, 2.0), (1, end rate). The end rate is derived so the
integral over the stage is `FULL_STAGE_SPAWNS_STAGE_1 = 2160` (about 3.173). Rules: rates never fall; the rate
between knots is linear; rate x `stageCountMultiplier(stage)` x `densityOf(difficulty)` is the stage's rate.

## Run level curve (`src/data/runLevel.rules.ts`)

| Constant | Value | Meaning |
|---|---|---|
| `RUN_XP_BASE` | 6 | XP for level 1 → 2 before the stage scale |
| `RUN_XP_EARLY_STEP` | 8 | Added per level for levels 2 to 6 |
| `RUN_XP_EARLY_LEVELS` | 6 | Last level that uses the early step |
| `RUN_XP_STEP` | 27 (R4) | Added per level from level 7 on |

`baseXpRequired(l)` = `6 + 8 (l - 1)` for `l <= 6`, else `46 + 27 (l - 6)`. It rises with `l`.

## Timeline (`src/data/timeline.rules.ts`)

`FIRST_MINI_BOSS_MS = 180_000`: start time of the first mini-boss on every stage and difficulty.

## Balance model (`src/data/combatBalance.rules.ts`)

- **Arrival rate**: regular enemies a second at a stage time (the schedule only; events are not included).
- **Kill capacity**: `attacksPerSecond / hitsToKill(grunt at that stage time)` for a hero and power; one target per
  attack for every class.
