# Data model: Basic-attack upgrade cards (feature 040)

## 1. Types (`src/types/skills.ts`)

```ts
export type BasicCardId = "cleave" | "multishot" | "chain_lightning"

export interface BasicCardDefinition {
  kind: "basic"
  cardKey: BasicCardId
  heroId: "warrior" | "archer" | "mage"
  title: string            // "Cleave" | "Multishot" | "Chain Lightning"
  megaName: string         // "Trinity Slash" (was "Whirlwind") | "Hunter's Volley" | "Void Storm"
  description: string      // one line for the pause / resume screens
  pairKey: "haste"         // unlocks level 5
  rarity: Rarity           // "epic"
  weight: number           // 15
  levelDescriptions: SkillLevelTexts // [0] = the plain attack, [4] = "MEGA <name>: ..."
}

export type SkillDefinition =
  | ActiveCardDefinition | PassiveCardDefinition | BasicCardDefinition | FallbackCardDefinition

export interface BasicAttackEffect { kind: "basic-attack"; cardKey: BasicCardId; level: number }
export type SkillEffect = ActiveSkillEffect | PassiveSkillEffect | BasicAttackEffect | FallbackEffect

export interface RunBuildSlot { cardKey: ActiveSkillId | BasicCardId | PassiveSkillId; level: number }
export interface RunBuild {
  actives: ReadonlyArray<RunBuildSlot>   // normal actives and the owned basic card, first-pick order, ≤ 6
  passives: ReadonlyArray<RunBuildSlot>
  basicCardKey: BasicCardId | null       // the run's card, owned or not (for Haste's two partners)
}
```

`SkillCard.skillKind` keeps its union; a basic card is sent as `"active"`.

The server copy of these files is refreshed by `server/scripts/sync-shared.mjs`.

## 2. Catalog (`src/data/skills.catalog.ts`)

Three `BasicCardDefinition` entries added to `SKILL_DEFINITIONS` (between actives and passives). Texts (start
values, the implementer may polish wording but not numbers):

| Key | Hero | Lv.1 | Lv.2 | Lv.3 | Lv.4 | Lv.5 (Mega) |
|---|---|---|---|---|---|---|
| `chain_lightning` | mage | Your staff bolt hits one enemy. | The bolt bounces to 1 more enemy. | The bolt bounces to 2 more enemies. | A second bolt strikes another enemy and bounces too. | MEGA Void Storm: 3 purple bolts, each bouncing 3 times. |
| `multishot` | archer | Your bow fires one arrow. | 2 arrows at different enemies. | 3 arrows at different enemies. | Arrows pierce 1 enemy. | MEGA Hunter's Volley: 5 golden arrows that pierce 3 enemies. |
| `cleave` | warrior | Your sword swings in front of you. | A wider, longer swing. | Also slash behind you. | Hits push enemies back more often. *(Revision 1; was "Longer reach and a harder push.")* | MEGA Trinity Slash: three slashes hit everything around you. *(Revision 2; was "Whirlwind")* |

New helpers:

- `isBasicCardId(id: string): id is BasicCardId`
- `getBasicCardDefinition(key: BasicCardId): BasicCardDefinition`

The `haste` passive keeps `pairKey: "wind_boomerang"`.

## 3. Shapes (`src/data/basicAttackCards.config.ts`, new)

```ts
export interface StaffShape { bolts: number; hitsPerBolt: number; tint: number | null }
export interface BowShape { arrows: number; piercing: number; tint: number | null }
export interface SwordShape { arcDeg: number; reachScale: number; backSlash: boolean; knockbackPx: number }

export const STAFF_SHAPES: readonly StaffShape[]  // index = level - 1, 5 frozen rows
export const BOW_SHAPES: readonly BowShape[]
export const SWORD_SHAPES: readonly SwordShape[]

export const VOID_STORM_TINT = 0xb066ff
export const HUNTERS_VOLLEY_TINT = 0xffd24a
export const ARROW_SIDE_STEP_DEG = 14
export const WHIRLWIND_SLASHES = 3
export const MAX_BOW_ARROWS = 5          // the per-shot target array size

export const basicCardFor: (heroId: string, weaponType: WeaponType) => BasicCardId | null
export const shapeLevel: (level: number) => number // clamps to 1..5
export const runBasicCardKey: (heroId: string, resumeWeaponType: WeaponType | null,
  startWeaponType: WeaponType | null) => BasicCardId | null // resume weapon wins, then start weapon, else "none"
```

Row values: see research R5. Level-1 rows equal today's attack; sword row 1 reads `arcDeg` and `knockback` from
`BASIC_ATTACK_CONFIG.sword` (one source for the plain attack).

`src/data/basicAttack.config.ts`: `bow.cooldownMs` 1000 → 1600, `bow.damageMultiplier` 1.0 → 1.9. `BasicAttackStats.count` and `piercing` are
removed (no reader left after the reworks).

`src/data/effectArt.config.ts`: `BEAM_POOL_SIZE` 16 → 32, `HALO_POOL_SIZE` 16 → 32, `SLASH_POOL_SIZE` 4 → 12.

## 4. Pure targeting rules (`src/data/basicAttackTargeting.rules.ts`, new)

```ts
export interface PointTarget { readonly alive: boolean; readonly sprite: { readonly x: number; readonly y: number } }

nearestTargetsInto<T extends PointTarget>(out: T[], originX, originY, enemies: readonly T[],
  bosses: readonly T[], rangeSq: number, count: number, exclude?: ReadonlySet<PointTarget>): number
nextChainTarget<T extends PointTarget>(fromX, fromY, enemies: readonly T[],
  exclude: ReadonlySet<PointTarget>, reachSq: number): T | null
arrowSideOffset(extraIndex: number, sideStepRad: number): number   // +1, −1, +2, −2 ... steps
cleaveHits(dx, dy, rangeSq, cosHalfArc, aimX, aimY, backSlash, fullCircle): boolean
```

All allocation-free; contracts in [contracts/basic-attack-rules.md](contracts/basic-attack-rules.md).

## 5. Offer rules (`src/data/skillOffers.rules.ts`)

- `cardLevelOf(levels, definition)`: `levels[key] ?? (kind === "basic" ? 1 : 0)`.
- Owned = `levels[key] !== undefined`. Active-slot count = owned actives + owned basic cards.
- `canOffer(levels, definition, basicCardKey)`; `rollOffer(levels, rng, basicCardKey, size?)`;
  `rollChestUpgrades(levels, rng, basicCardKey, count?)`; `nextCardFor(levels, cardKey)` (level via `cardLevelOf`,
  Mega for `"basic"` too).

State per run (in `LevelUpDirector`):

| State | Basic card entry | Slot used | Chest can upgrade | Offer shows |
|---|---|---|---|---|
| Not picked | absent (= Lv.1) | no | no | "Lv.2" if a slot is free |
| Picked 1–2 times | 2 or 3 | yes | yes | next level |
| Picked 3 times | 4 | yes | only with Haste | Mega if Haste owned |
| Picked 4 times | 5 (Mega) | yes | no | never |

## 6. Persistence

`activeUpgrades` (flat list, feature 038) holds the basic key once per pick. Replay: a basic key that is not the run's
`basicCardKey` is skipped; otherwise level = previous (or 1) + 1, capped at 5. `acquiredSkillsOf` adds the base level
for `"basic"`. No new save field; no server change.

## 7. Card icons (`src/assets/cardIcons/layout.ts`)

`CARD_ICON_KEYS` gains, after `fallback_gold`: `cleave`, `multishot`, `chain_lightning`, `cleave_mega`,
`multishot_mega`, `chain_lightning_mega` (27 keys). `CARD_ICON_ROWS` = 4; sheet 920 × 524; budget 131,072 bytes.

## Revision 1 (2026-11-23)

- `StaffShape.tint` → `look: "plain" | "void"`; `BowShape.tint` → `look: "plain" | "volley"`;
  `SwordShape.knockbackPx` → `pushChance: number` (0.30, 0.35, 0.40, 0.45, 0.50 by level, `MAX_PUSH_CHANCE = 0.5`); sword rows and
  reach per research R18. `VOID_STORM_TINT` and `HUNTERS_VOLLEY_TINT` are replaced by the look constants of R16/R17.
- `LightningEffects.playBeam(..., anchor?, look?)`, `playHalo(x, y, look?)`; 
  new `VolleyTrailEffects { attach(projectile): boolean }` on `AttackContext` (optional `volleyTrails`).
- `Projectile.fireCount` (incremented per `fire`); `ProjectileFireOptions.arrowLook?: "volley"`.
- New pure `src/data/effectRecolour.rules.ts`: `voidRampColor(r, g, b): number` (0–255 in, packed 0xRRGGBB out; no
  allocation per call; stops from `src/data/effectArt.config.ts`).
- `LightningPoolSizes` gains `beamShadows`, `haloShadows` (32/32 staff, 0/0 Void Blink).
- Look values (ramp stops, shadow and volley colours, sizes, alphas, cadence, pools, `VOLLEY_ARROW_SCALE`) live in
  `src/data/effectArt.config.ts`; `PendingShot.tint` and the arrow look's `tint` handling are removed.


## Revision 2 (2026-11-26)

- Catalog: Cleave `megaName: "Trinity Slash"`, level-5 text "MEGA Trinity Slash: three slashes hit everything around
  you."; `MEGA_OFFER_CHANCE = 0.8` beside `OFFER_SIZE` (`src/data/skills.catalog.ts`).
- `SwordShape` gains `look: "plain" | "inferno"` (rows 1–4 `"plain"`, row 5 `"inferno"`); `WHIRLWIND_SLASHES` →
  `TRINITY_SLASHES` (3); `ARROW_LANE_SPACING_PX = 24` and `ARROW_LANE_MIN_TARGET_PX = 24` (new); `HERO_ARROW_OFFSET_PX = 18`
  (moved from `ProjectileAttack.ts`, shared by `writeArrowLane` and arrow 0); `ARROW_SIDE_STEP_DEG = 16` (was 14); new
  `swordSlashPoolSizes(cardKey)` → `{ embers: 144, shadows: 12 }` for `cleave`, `{ embers: 0, shadows: 0 }` otherwise.
- `SwordSlashEffects.play(anchor, aimX, aimY, facing, range, arcDeg, look?: "plain" | "inferno")`.
- `src/data/effectRecolour.rules.ts`: `infernoRampColor(r, g, b): number` (same contract as `voidRampColor`; both use one
  private ramp function with number arguments).
- `src/data/effectArt.config.ts`: inferno ramp stops (`0x120000` / `0xff3a0a` at 0.55 / `0xfff2c0`, luminance
  0.25–0.95), ember values (colour `0xffc23a`, radius 5–10 px, 12 per slash, halo 1.3× at alpha 0.55, stagger 150 ms,
  fade 150 ms, distance 0.55–1.05 × reach), shadow values (colour `0x1a0000`, diameter 1.9 × reach, alpha 0.18), depths
  `INFERNO_SHADOW_DEPTH = 5`, `INFERNO_EMBER_DEPTH = 12.5`, pool sizes 144 / 12.
- New pure `writeArrowLane(...)` in `src/data/basicAttackTargeting.rules.ts` (R21), out-object `{ x, y, angle }`.
- Offer rule (`rollOffer`): with a Mega candidate, one extra draw decides (below 0.8) whether a Mega is placed first;
  otherwise the offer has no Mega, except that a Mega is always offered when no non-Mega card is offerable.

## Revision 3 (2026-11-29)

- `basicAttackCards.config.ts`: `ARROW_HOMING_DELAY_MS = 100`, `ARROW_HOMING_TURN_START_DEG_PER_S = 300`,
  `ARROW_HOMING_TURN_GROWTH_DEG_PER_S2 = 1200` (start values; R23's reach test is the contract).
- `basicAttackTargeting.rules.ts`: `lockedTargetIndex(arrowIndex, targetCount): number`;
  `steerArrow(dirX, dirY, x, y, targetX, targetY, flightMs, deltaMs, out: { x: number; y: number })` (unit direction).
- `src/game/util/math.ts`: exported `LockableTarget = Targetable & { readonly spawnCount: number }` (`Targetable`
  unchanged); `Enemy` / `Boss`: `spawnCount`, +1 per `spawn()`; `AttackContext.bosses.allBosses: readonly
  LockableTarget[]`.
- `ProjectileFireOptions`: `lockTarget?: LockableTarget | null`, `lockSpawnCount?: number`; `Projectile`: lock fields
  and `clearLock()`, cleared by `fire` without a lock, by `reset`, by RunScene on a hit on the locked target, and when
  the target is gone; `flightMs` reset by `fire`, advanced while locked.
- `VolleyTrailSystem` entries: a fixed ring of recent head positions sampled every `VOLLEY_TRAIL_LENGTH_PX /
  VOLLEY_TRAIL_PATH_SAMPLES` px of path; `VOLLEY_TRAIL_PATH_SAMPLES = 8` in `src/data/effectArt.config.ts`.
- `ProjectileAttack`'s `PendingShot`: `targets` (fixed `MAX_BOW_ARROWS` array of `LockableTarget | null`) and
  `targetSpawnCounts` (`Float64Array(MAX_BOW_ARROWS)`), beside today's target positions.
