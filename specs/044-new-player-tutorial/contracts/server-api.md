# Contract: Server API (feature 044)

No new route. One new field in the player state, one new player action, one change inside run start.

## S1. `PlayerStateDto.tutorialStep`

Every answer that carries a `PlayerStateDto` (`GET /player/state`, `POST /player/actions`, run answers that carry the
state, `/dev/*`) includes `tutorialStep: "notStarted" | "tourDone" | "battleStarted" | "finished"`.

- A new account: `notStarted`.
- After `POST /dev/player/reset`: `notStarted` (the reset writes `startingValues()`).

## S2. Action `tutorial`

`POST /player/actions` with `action: { type: "tutorial", event }`, `event` one of `tourDone`, `finish`, `restart`.

| Case | Answer |
|---|---|
| A known event | 200, `result: { kind: "ok" }`, `state.tutorialStep` = `applyTutorialEvent(current, event)` (data-model section 1), `state.version` one higher, also when the step did not change |
| The same `requestId` again | 200, the stored result and the current state; nothing is applied twice (existing idempotency) |
| `event` missing, not a string, or longer than 64 characters | 400 `VALIDATION_FAILED` (DTO validation, like the other actions) |
| `event` a string that is no known event | 400 `INVALID_ACTION` ("Unknown tutorial event.") |
| A run is active on another device | 409 `RUN_ACTIVE` (existing rule for every action) |

Nothing but `tutorial_step` and `version` changes: no currency, item, XP, unlock or ledger entry (FR-039).

The action is throttled per account by the existing action throttle.

## S3. Run start

`POST /runs` (`RunsService.start`, which writes in its private `begin`), when it succeeds: if the account's step is `tourDone`, the same transaction sets it to `battleStarted`.
At any other step it is left alone. A refused start (`STAGE_LOCKED`, `HARD_LOCKED`, `RUN_ACTIVE`, ...) changes
nothing. Dev runs (`dev: true`) follow the same rule.

## S4. Migration

One migration (the next number after `0013`):

1. `ALTER TABLE "player_states" ADD COLUMN "tutorial_step" text DEFAULT 'notStarted' NOT NULL` and the check
   constraint `player_states_tutorial_step_check` on the four values.
2. Backfill (FR-037): every account with at least one run whose status is not `active` gets `tutorial_step =
   'finished'` and `version = version + 1`.

## S5. Pure rules shared with the client (`src/data/tutorial.rules.ts`)

```ts
export const TUTORIAL_STEPS: readonly TutorialStep[] // in order
export const isTutorialStep: (value: unknown) => value is TutorialStep
export const isTutorialEvent: (value: unknown) => value is TutorialEvent
/** S2's table. */
export const applyTutorialEvent: (step: TutorialStep, event: TutorialEvent) => TutorialStep
/** S3: `tourDone` becomes `battleStarted`; anything else is returned unchanged. */
export const tutorialStepAfterRunStart: (step: TutorialStep) => TutorialStep
/** The later of two steps in `TUTORIAL_STEPS` order; null counts as earliest. */
export const laterTutorialStep: (a: TutorialStep, b: TutorialStep | null) => TutorialStep
/** data-model section 4. */
export const tutorialPhase: (step: TutorialStep, hasActiveRun: boolean) => TutorialPhase
/** Letters on screen after `elapsedMs`: floor(elapsed x speed / 1000), within 0..length. */
export const visibleLetterCount: (elapsedMs: number, lettersPerSecond: number, length: number) => number
```

The module imports only `@/types/tutorial` (constitution I: `src/data` stays pure).

---

# Revision 1 (2026-12-06)

Still no new route and no new action type. One more field in the player state, two more events on the `tutorial`
action, one more migration. S3 (run start) is unchanged: a run start never touches the side tours.

## S1a. `PlayerStateDto.tutorialToursDone`

Every answer that carries a `PlayerStateDto` also includes `tutorialToursDone: TutorialTour[]` (`"skills"`,
`"blacksmith"`): the side tours this account has played to the end or skipped, in `TUTORIAL_TOURS` order, no
duplicates.

- A new account, and after `POST /dev/player/reset`: `[]`.
- Existing accounts after migration 0015: `[]` (no backfill, spec decision).

## S2a. Action `tutorial`, Revision 1 events

`event` one of `tourDone`, `finish`, `restart`, `skillsTourDone`, `blacksmithTourDone`. S2's table still holds, with:

| Event | `state.tutorialStep` | `state.tutorialToursDone` |
|---|---|---|
| `tourDone` | `applyTutorialEvent` (unchanged: `notStarted` becomes `tourDone`) | unchanged |
| `finish` | `finished` | unchanged |
| `restart` | `notStarted` | `[]` |
| `skillsTourDone` | unchanged | `skills` added (no-op when present) |
| `blacksmithTourDone` | unchanged | `blacksmith` added (no-op when present) |

- `state.version` is one higher after every accepted event, also when nothing changed (as in S2).
- The tour events are accepted at any step (the client only sends them after the first tutorial, but the server does
  not need to check it; they grant nothing).
- Nothing but `tutorial_step`, `tutorial_tours_done` and `version` changes; no ledger entry (FR-039).
- DTO validation is unchanged (`event` a string of at most 64 characters); an unknown string is still 400
  `INVALID_ACTION`.

## S5a. Pure rules, Revision 1 additions (`src/data/tutorial.rules.ts`)

```ts
/** The side tours in the order they are offered (Skills first). Frozen. */
export const TUTORIAL_TOURS: readonly TutorialTour[]
export const isTutorialTour: (value: unknown) => value is TutorialTour
/** The module-private TUTORIAL_EVENTS list (read by isTutorialEvent) gains "skillsTourDone" and
 *  "blacksmithTourDone". */
/** The event that marks each tour done. */
export const TOUR_DONE_EVENTS: Readonly<Record<TutorialTour, TutorialEvent>>
/** S2a's step column. `tourDone` is matched explicitly; the tour events return `step` unchanged. */
export const applyTutorialEvent: (step: TutorialStep, event: TutorialEvent) => TutorialStep
/** S2a's tours column: restart gives []; a tour event adds its tour; anything else returns the list unchanged.
 *  The result is always in TUTORIAL_TOURS order without duplicates. */
export const applyTutorialToursEvent: (toursDone: readonly TutorialTour[], event: TutorialEvent) => TutorialTour[]
/** Client read of the DTO field: not an array gives every tour (treated as done); otherwise the known tours, once
 *  each, in TUTORIAL_TOURS order. */
export const toursDoneFromDto: (value: unknown) => TutorialTour[]
/** The union of two lists, in TUTORIAL_TOURS order. */
export const mergeToursDone: (a: readonly TutorialTour[], b: readonly TutorialTour[]) => TutorialTour[]
/** True when any MATERIAL_IDS entry has a count above 0. */
export const hasUpgradeMaterial: (materials: MaterialCounts) => boolean
/** True when the selected hero's `passivePoints` is above 0 (a missing entry counts as 0). Other heroes' points do
 *  not count: the Skills screen shows the selected hero (coordinator D6). */
export const hasUnspentPassivePoint: (
  heroProgression: Partial<Record<string, { passivePoints: number }>>, selectedHeroId: string
) => boolean
/** The side tour a lobby visit should play: Skills if not done and the selected hero has a point, else Blacksmith if
 *  not done and a material is owned, else null. */
export const dueTutorialTour: (
  toursDone: readonly TutorialTour[], hasUnspentPoint: boolean, hasUpgradeMaterial: boolean
) => TutorialTour | null
/** The first tutorial's phase (tutorialPhase) when it is not "none"; otherwise the visit's tour phase
 *  ("skillsTour" / "blacksmithTour") while no run is active; otherwise "none". */
export const tutorialPhaseWithTour: (
  step: TutorialStep, hasActiveRun: boolean, visitTour: TutorialTour | null
) => TutorialPhase
```

The module imports types from `@/types/tutorial` and `@/types/material` (`MaterialCounts`) and the value
`MATERIAL_IDS` from `@/data/materials.config` (both folders are already copied to the server by `sync-shared.mjs`); it
stays pure. `hasUnspentPassivePoint` takes a structural shape, so it does not import `@/types/api`. The server uses
`applyTutorialEvent`, `applyTutorialToursEvent`, `isTutorialEvent` and `TUTORIAL_TOURS` (the check constraint).

## S6. Migration 0015

Generated with `npm --prefix server run db:generate` from `server/src/db/schema.ts` (0014 is already applied to the
dev database and is not edited):

1. `ALTER TABLE "player_states" ADD COLUMN "tutorial_tours_done" jsonb DEFAULT '[]'::jsonb NOT NULL`.
2. Check constraint `player_states_tutorial_tours_done_check`: `jsonb_typeof("tutorial_tours_done") = 'array' AND
   "tutorial_tours_done" <@ '["skills","blacksmith"]'::jsonb` (the list built from `TUTORIAL_TOURS`).
3. No backfill.

The journal and the `0015` snapshot under `server/drizzle/meta/` are the generator's output.
