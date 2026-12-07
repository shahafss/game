# Contract: balance rule functions (feature 041)

All functions are pure and deterministic, live in `src/data/`, and are read by the game and (through
`sync-shared`) the server. Signatures that exist today keep their parameters and return types.

## `src/data/enemies.config.ts`

- `REGULAR_STRENGTH_STEPS: readonly StrengthStep[]` — see data-model.md.
- `regularStrengthAt(stageNumber: number, stageTimeMs: number): StrengthStep` — the last row whose start time
  `Math.round(fromFraction x stageLengthMs(stageNumber))` is `<= stageTimeMs` (whole ms, no epsilon). Returns a shared frozen row (no allocation). Stage time
  below 0 gives the first row; at or past the stage length the last row.
- `scaleEnemyStats(archetype, stageTimeMs, stageNumber)` — unchanged signature.
  - Regular archetypes: `hp = round(base.hp x step.hp x stageHpScale(stage))`,
    `damage = round(base.damage x step.damage x stageDamageScale(stage))`.
  - `boss`, `elite`: exactly today's values (`TIME_HP_DAMAGE_RISE ** fraction`, `BOSS_HP_FACTOR`,
    `ELITE_BOSS_HP_SHARE`).
  - `moveSpeed`, `xpValue`, `goldValue`: exactly today's values for every archetype.
  - HP is at least 1 for every archetype, stage and time.
- `bossStats`, `restoredEnemyStats`, `stageHpScale`, `stageDamageScale`, `goldTimeScale`: unchanged.

## `src/data/spawnSchedule.rules.ts`

- `spawnRateAt(stageNumber, difficulty, stageTimeMs): number` — the knot rate (linear between knots) x
  `stageCountMultiplier` x `densityOf`. Never falls as stage time grows. Stage 1 normal: 0.7 for `t <= 30 s`, 2.0 at
  120 s, about 3.173 at 900 s. Past the stage length: the end rate.
- `scheduledSpawnsBy(stageNumber, difficulty, stageTimeMs): number` — `floor(integral of spawnRateAt over
  [0, stageTimeMs] + FLOOR_EPSILON)`, in closed form. An integer that never falls with time. Stage 1 normal: 21 at
  30 s, 142 at 120 s, 2160 at 900 s. For every stage and difficulty the value at the stage length equals today's.
  Past the stage length it keeps growing at the end rate (today's behaviour of growing past the end is kept).
- `BASE_SPAWN_RATE`, `SPAWN_RATE_GROWTH`: removed. `HARD_DENSITY`, `MAX_BATCH`, `compositionAt`, `pickArchetype`,
  `swarmerGroupSize`, `slotsPerDraw`: unchanged.

## `src/data/timeline.rules.ts`

- `FIRST_MINI_BOSS_MS = 180_000`.
- `stageTimeline(stageNumber, difficulty)` — the first `miniBoss` event starts at 180,000 ms on every stage and
  difficulty; later ones every `miniBossIntervalSec(stage)` seconds; a time inside a boss's quiet window moves to
  1 s after that boss, as today. Rush, ring and swarm events are unchanged.
- `miniBossIntervalSec`, `eventEnemiesBy`, `miniBossesBy`: unchanged signatures.

## `src/data/runLevel.rules.ts`

- `baseXpRequired(level: number): number` — `RUN_XP_BASE + RUN_XP_EARLY_STEP x (level - 1)` for
  `level <= RUN_XP_EARLY_LEVELS`; else the value at `RUN_XP_EARLY_LEVELS` plus
  `RUN_XP_STEP x (level - RUN_XP_EARLY_LEVELS)`. Strictly rising.
- `runXpRequired`, `carriedXp`, `isLevelUpDue`, `expectedStageXp`, `stageXpScale`: unchanged.

## `src/data/combatBalance.rules.ts`

- `arrivalRate(stageNumber, difficulty, stageTimeMs): number` — `spawnRateAt`.
- `killCapacity(heroId, power, stageNumber, stageTimeMs): number` —
  `heroCombatStats(heroId, power).attacksPerSecond / hitsToKill(heroId, power, "grunt", stageNumber, stageTimeMs)`.
- `balanceReport(stageNumbers, levelOfStage): string` — keeps today's sections and adds, per stage: a crowd section
  (per class at 0:30, 1:00, 2:00, 3:00, 6:00, 9:00, 12:00: arrival rate and kill capacity; band-geared power up to
  2:00, the reference card build of the minute from 3:00) and a step section (grunt HP, damage and hits per class
  for the band-geared hero in each of the six steps).
