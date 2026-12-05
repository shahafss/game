# Data Model: Healing Pickups and Screen-Fair Combat

All shapes are plain TypeScript in `src/types/` (types) and `src/data/` (constants). Nothing here is player state;
nothing reaches the server.

## Types (`src/types/healing.ts`)

```ts
export type HealKind = "meat" | "elixir"

/** One timed entry of a stage's heal schedule (stage time in ms). */
export interface HealEntry {
  atMs: number
  kind: HealKind
}
```

`StageConfig` (`src/types/stages.ts`) gains:

```ts
  /** Timed healing of the stage, ordered by atMs (feature 043). The default list on every stage today. */
  healSchedule: readonly HealEntry[]
```

`LootSnapshot` (`src/types/save.ts`) gains a member:

```ts
export interface HealLootSnapshot {
  type: "heal"
  kind: HealKind
  x: number
  y: number
}
```

`ItemArtKey` (`src/types/itemArt.ts`) gains `"meat" | "elixir"`.

`ViewRect { left; top; right; bottom }` moves to `src/data/visibleView.rules.ts`; its importers import it from there (no re-export, constitution VI).

## Constants

`src/data/healing.config.ts`

| Name | Value | Meaning |
|---|---|---|
| `MEAT_HEAL_SHARE` | `FALLBACK_HEAL_SHARE` (0.3) | share of max HP a meat restores (FR-001, FR-003) |
| `DEFAULT_HEAL_SCHEDULE` | meat at 120 000, 240 000, 420 000, 540 000, 720 000, 840 000 ms | FR-004 |
| `HEAL_SCHEDULE_START_MS` | 120 000 | no healing before 2:00 (FR-005) |
| `HEAL_BOSS_QUIET_MS` | 20 000 (equal to `MINI_BOSS_QUIET_MS`, checked by a test; not imported, to avoid a cycle) | no entry in the 20 s before a boss or at it (FR-006) |
| `MAX_WAITING_MEAT` | 3 | FR-009 |
| `MAX_SCHEDULED_ELIXIRS` | 3 | keeps all pickups within the fixed slots |
| `HEAL_PICKUP_SLOTS` | 8 | 3 meats + 2 boss elixirs + 3 scheduled elixirs |
| `HEAL_TOUCH_RADIUS_PX` | 12 | pickup half size for the touch test |
| `HEAL_MIN_HERO_DIST_PX` | 100 | a meat never lands under the hero |
| `HEAL_FIELD_PAD_PX` | 48 | keep spots off the field edge |
| `HEAL_OBSTACLE_CLEARANCE_PX` | 28 | hero body + margin around obstacles |
| `HEAL_OBJECT_CLEARANCE_PX` | 40 | distance from other objects on the ground |
| `HEAL_PLACEMENT_TRIES` | 64 | rejection tries per meat |
| `ELIXIR_OFFSET_PX` | 48 | elixir at boss x - 48 (skill chest is at x + 48), else below or above the chest |
| `ELIXIR_HERO_CLEARANCE_PX` | 60 | an elixir spot this close to the hero is skipped for the next candidate |
| `HEAL_OBJECT_CAPACITY` | 160 | object points `collectObjects` may write (60 gear + 48 coin piles + chests + 8 heal slots, with margin); objects past it are not avoided |

`src/data/spawnPoints.rules.ts` / `eventShapes.rules.ts` / `arena.rules.ts` (which constant lives in which file: contracts/rules.md "Spawn details")

| Name | Value | Meaning |
|---|---|---|
| `SPAWN_OUTER_MARGIN_PX` | 100 | spawn area = view grown by this (FR-022) |
| `MIN_SPAWN_DIST_PX` | 220 (unchanged) | minimum distance from the hero |
| `SPAWN_AREA_TRIES` | 8 | regular spawn tries before the push fallback |
| `ON_SCREEN_SPAWN_SHARE` | 0.25 | share of regular, mini-boss and DEV spawns placed on screen (user confirms at the Phase B gate) |
| `FALLBACK_VIEW_WIDTH_PX` / `FALLBACK_VIEW_HEIGHT_PX` | 390 / 844 | stand-in view when the camera view is empty |
| `RING_VIEW_MARGIN_PX` | 40 | ring oval beyond the view's half sizes (replaces `RING_RADIUS_PX`) |
| `SWARM_CENTRE_OUTSIDE_PX` | 20 (was 100) | swarm disc spans 60 in to 100 out |
| `RUSH_PACKED_SPACING_PX` | 28 | spacing along and across rows when a rush does not fit one row |
| `BOSS_VIEW_INSET_PX` | 48 | the boss starts this far inside the view edge |
| `SPAWN_VIEW_MARGIN_PX` | removed | replaced by the area rule |

## Run state (ephemeral, in `HealPickupSystem`)

- `slots`: 8 sprites, each `{ active, kind, x, y }`.
- `cursor`: index of the next schedule entry; rebuilt from stage time on resume (`healCursorAt`).
- `waitingMeat`: count of active meat slots (derived, not stored separately).

## State transitions of a healing pickup

```text
(scheduled entry due, < 3 meats waiting) --drop--> on ground
(scheduled meat due, 3 meats waiting)    --skip--> (never exists)
(boss 1 or 2 killed)                     --drop--> on ground (elixir)
on ground --hero touches--> consumed (heal, possibly 0)
on ground --victory / run end--> gone (not pulled)
on ground --save--> snapshot loot {type:"heal"} --resume--> on ground
```
