# Research: Basic-attack upgrade cards (feature 040)

All decisions below were made from the code on `dev` at `edf4cc5` and the design agreed with the user on 2026-11-22.
No open questions remain.

## R1 — The card is a new definition kind, `"basic"`, counted as an active for slots

**Decision**: add `BasicCardDefinition` (`kind: "basic"`) to `SkillDefinition`, with its own id union
`BasicCardId = "cleave" | "multishot" | "chain_lightning"`, a `heroId`, `megaName`, `pairKey: "haste"`, `rarity:
"epic"`, `weight: 15` and five level texts (text 1 describes the plain attack). It is **not** an `ActiveSkillId`.
`skillOffers.rules.ts` counts owned `"basic"` cards together with owned actives against `ACTIVE_SLOTS`.

**Rationale**: an `ActiveSkillId` is something `ActiveSkillSystem` instantiates, cools down, saves cooldowns for
(feature 038 `activeCooldowns`) and shows on the cooldown HUD. The basic-attack card has none of that: it changes the
existing basic attack. A separate kind keeps `ActiveSkillSystem`, the cooldown snapshot and their tests untouched.

**Alternatives**: add the three keys to `ActiveSkillId` (rejected: every `ActiveSkillId` consumer would need a "not a
real active" branch); one key `"basic_attack"` with per-hero text (rejected: the icon, title, Mega name and level texts
differ per hero, so one definition per hero is simpler and matches the catalog).

## R2 — Level storage: absent = level 1, stored levels are 2..5

**Decision**: the run's level map (`RunSkillLevels`, `LevelUpDirector.pickedSkills`) holds a basic card only once it
is picked, at its real level 2..5. A missing entry means level 1 (the plain attack), which is **not owned**: it takes
no slot and a skill chest cannot upgrade it. A pure helper `cardLevelOf(levels, definition)` returns `levels[key] ??
(definition.kind === "basic" ? 1 : 0)`; `isOwned` stays `levels[key] !== undefined`. Every pick raises the level by 1,
so the first pick gives level 2 and the fourth gives the Mega.

The flat persisted list (`activeUpgrades`, feature 038) keeps "one entry per pick": a basic card at level 4 appears 3
times. Replay and `acquiredSkillsOf` add the implicit base level 1 for `"basic"` (`level = min(1 + count, 5)`).

**Rationale**: one rule ("each pick is +1 level, each pick is one list entry") for every kind; nothing in the save
format changes.

## R3 — Offer rules take the run's basic card as an input

**Decision**: `canOffer`, `rollOffer` and `rollChestUpgrades` take one more input, `basicCardKey: BasicCardId | null`:
the only basic card this run may give (null: none). A basic definition is offerable only when its key equals
`basicCardKey`. Other rules (level < 5, a free active slot for the first pick, Haste owned for level 5, chest =
owned only) are the existing ones. `nextCardFor` uses `cardLevelOf`, so the first offer is "Cleave Lv.2", and marks
level 5 as a Mega for `"basic"` as for `"active"`.

The weighted draw is unchanged; the card's weight 15 is data.

**Alternatives**: filter by hero inside the rules (rejected: the rules would need the hero and the weapon; one key or
null is all they need and keeps them hero-agnostic).

## R4 — Which card a run offers: `basicCardFor(heroId, weaponType)`

**Decision**: a pure function in the new `src/data/basicAttackCards.config.ts` returns the hero's card key when the
hero holds its class weapon (`WEAPON_TYPE_HERO` in `items.catalog.ts` maps a weapon type to its hero), and null for weaponType
`"none"` (fists) or a mismatch. `RunScene` computes it once from the loadout's hero id and the run's weapon type (the resume snapshot's
`equippedWeapon` when resuming, because the director is built before the saved weapon is restored) and passes it to
`LevelUpDirector` and `BasicAttackSystem`.

**Rationale**: spec FR-002 and the "no weapon" edge case; weapons are class-locked (feature 031) so a mismatch only
happens with debug data.

## R5 — Shapes are data, one frozen table per hero

**Decision**: `src/data/basicAttackCards.config.ts` holds, besides the three definitions' tuning, a frozen table per
hero indexed by level 1..5 (index 0 unused or level − 1):

| Level | Mage `bolts × hitsPerBolt` | Archer `arrows / pierce` | Warrior `arcDeg / reach× / back / push px` |
|---|---|---|---|
| 1 | 1 × 1 | 1 / 0 | 90 / 1.00 / no / 24 |
| 2 | 1 × 2 | 2 / 0 | 130 / 1.15 / no / 24 |
| 3 | 1 × 3 | 3 / 0 | 130 / 1.15 / yes / 24 |
| 4 | 2 × 3 | 3 / 1 | 130 / 1.35 / yes / 36 |
| 5 | 3 × 4, purple | 5 / 3, golden | 360 / 1.50 / — / 48 |

Plus `VOID_STORM_TINT` (purple, e.g. `0xb066ff`), `HUNTERS_VOLLEY_TINT` (golden, e.g. `0xffd24a`),
`ARROW_SIDE_STEP_DEG = 14`, `WHIRLWIND_SLASHES = 3`. Values decided by eye at the play check are allowed to change.

The level-1 row reproduces today's attack exactly (Mage 1 hit; Archer 1 arrow no pierce; Warrior 90° at the weapon's
reach with the 24 px push), so a run without the card plays as before (apart from the Archer's FR-016 change).

**Rationale**: Principle VI (tuning in `src/data/`), and a table lookup per attack allocates nothing.

## R6 — Targeting and hit tests move to pure rules (Principle IX)

**Decision**: new `src/data/basicAttackTargeting.rules.ts`, pure, over a structural target type
`{ readonly alive: boolean; readonly sprite: { readonly x: number; readonly y: number } }` (the same shape as
`Targetable` in `src/game/util/math.ts`, declared in `src/data` so the rules import nothing from `src/game`):

- `nearestTargetsInto(out, originX, originY, enemies, bosses, rangeSq, count, exclude?)`: fills `out` (cleared first)
  with up to `count` alive targets in range, nearest first, skipping `exclude`. No allocation (insertion into the
  caller's array, `count` ≤ 5).
- `nextChainTarget(fromX, fromY, enemies, exclude, reachSq)`: today's `pickNextChainTarget`, moved out of
  `HitscanLightning` (the feature touches it, so it moves, per Principle IX).
- `arrowSideOffset(extraIndex, sideStepRad)`: the angle offset of the k-th arrow without a target of its own, from
  arrow 0's aim: +1, −1, +2, −2 … steps (arrows with a target fly at it).
- `cleaveHits(dx, dy, rangeSq, cosHalfArc, aimX, aimY, backSlash, fullCircle)`: true when the offset is in range and inside the
  front arc, or inside the back arc when `backSlash`, or always when the arc is 360°. A target on top of the hero
  (distance < 1 px) is always hit, as today.

The strategies (`HitscanLightning`, `ProjectileAttack`, `MeleeCleave`) call these and only do the Phaser side
(damage application, effects, kill callbacks).

**Rationale**: constitution IX requires new targeting rules to be pure; it also makes the per-level hit counts
unit-testable without Phaser (SC-001).

## R7 — How the level reaches the attack

**Decision**: `LevelUpDirector` exposes `basicCardLevel: number` (1 until picked, then 2..5; restored by replay).
`BasicAttackContext` gets `cardLevel: () => number`, wired by `RunScene` to read it; `BasicAttackSystem` exposes it
on the (built-once) `AttackContext` as `cardLevel(): number` (clamped to 1..5, always 1 for fists), and each strategy
indexes its own frozen shape table (`STAFF_SHAPES[level - 1]` …), so nothing is allocated. With fists (`basicCardKey`
null) the level stays 1. The run's card key comes from a pure helper
`runBasicCardKey(heroId, resumeWeaponType, startWeaponType)` (the resume snapshot's weapon wins; plan review).

`LevelUpDirector` gets the run's `basicCardKey` as one more constructor input (an options object at the end, so the
long positional list does not grow further), uses it for `rollOffer`/`rollChestUpgrades`, accepts a basic pick or a
replayed key only when it equals `basicCardKey`, and emits `run:skill-mega` (weaponId = the card key) when it reaches
level 5, as actives do. The level-5 HUD flash therefore works without change.

**Alternatives**: a `setCardLevel` push into `BasicAttackSystem` (rejected: the director and the basic attack are
created at different points of `create()`; a read-through getter has no ordering trap).

## R8 — Mage: casts of several chains

**Decision**: one hit set for the whole cast. Bolt 0 starts at the nearest target (enemy or boss) in range; bolt
k > 0 starts at the nearest target in range not yet hit (`nearestTargetsInto(..., 1, hitSet)`); with none, the cast
ends. Each bolt then hops `hitsPerBolt − 1` times to the nearest un-hit enemy within 70% of the range (bosses are
never hopped to, as today). Each bolt's first beam starts at the staff crystal; only bolt 0's first beam follows the
staff (anchor), as today. Every hit rolls its own crit (036).

Purple: `LightningEffects.playBeam` and `playHalo` take an optional `tint` (0xRRGGBB). A plain multiply tint cannot
turn the cyan art purple (cyan × purple = blue; plan review W6), so the textures stay as they are (today's look, the halo's white
core included, for every untinted play and for Void Blink), and a tinted play uses a tint mode chosen by eye at the
play check (Phaser 4 `TintModes`, e.g. `FILL` at the entry's alpha, or `SCREEN`); untinted plays clear the tint and
reset the mode. `BEAM_POOL_SIZE` and `HALO_POOL_SIZE` rise 16 → 32 (a Void Storm
cast shows 12 beams and 12 halos; two overlapping casts at high attack speed would exhaust 16). A full pool still skips
only the visual.

## R9 — Archer: several targets, side offsets, pierce, golden arrows

**Decision**: at the attack, `ProjectileAttack` fills a fixed per-shot array (5 places) with the nearest targets'
positions (`nearestTargetsInto`, count = shape arrows) and stores arrows, pierce and the tint in the `PendingShot`. At
the release, arrow i < targetCount is aimed from the bow at target i's stored position; the rest use `arrowSideOffset`
around arrow 0's aim. Today's 14° fan for `count > 1` is replaced by this rule (the plain attack has 1 arrow, so
nothing visible changes without the card). Shield blocking is unchanged: `RunScene` already stops a projectile at a
shieldbearer's front before its pierce is counted.

Golden: the `"arrow"` look starts honouring `tint` (today it ignores it); untinted arrows clear the tint. The same
multiply risk as the lightning applies; the tint (and mode, if needed) is settled by eye at the play check.

Multi-hit (user, plan review): arrows of one volley are separate projectiles, so several can hit the same close
target, for example a lone boss in the arena. This is accepted as a close-range reward; no volley de-duplication.

`BasicAttackStats.count` and `piercing` lose their last readers after the Mage and Archer reworks and are removed
(Principle VI).
The projectile pool (capacity ≥ 1,024, grows in chunks) already covers 5 arrows per shot.

FR-016: `BASIC_ATTACK_CONFIG.bow` becomes `cooldownMs: 1600, damageMultiplier: 1.9` (×2.0 failed the grunt check's
2.0 s floor on stage 4 at 1.989 s; ×1.9 gives 2.028 s; user, plan review). `useEquippedWeapon` already
reads the config, so the run's weapon info follows; `combatBalance.rules.ts` too (its Archer test values are updated
in the same task, with the reason).

## R10 — Warrior: one loop, two arcs or a full circle

**Decision**: `MeleeCleave` (sword only) reads the shape row: reach = weapon range × `reachScale`, `arcDeg`,
`backSlash`, `knockbackPx`. One pass over enemies and one over bosses, each target tested once with `cleaveHits`, so
FR-018 (at most once per swing) holds by construction. The kill lists become members (today they are allocated per
swing; FR-024). Knockback uses the row's push distance; bosses are hit but never pushed, as today.

Visuals: the front slash as today; the back slash is a second `slashes.play` with the aim negated and the facing
flipped; the Whirlwind plays `WHIRLWIND_SLASHES` (3) slashes of 120° at the aim, +120° and +240°, fitted to the
Whirlwind's reach. `SLASH_POOL_SIZE` rises 4 → 12. The fists (`"none"`) ignore the card (always row 1).

Sword row 1 takes its arc and push from `BASIC_ATTACK_CONFIG.sword` (`arcDeg`, `knockback`) instead of repeating the
numbers, so the plain attack has one source.

## R11 — Haste shows two partners; the build knows the run's card

**Decision**: `RunBuild` gains `basicCardKey: BasicCardId | null` (the run's card, owned or not), and `actives` may
hold the basic card's slot once owned (`RunBuildSlot.cardKey` widens to `ActiveSkillId | BasicCardId |
PassiveSkillId`). `cardFace` replaces the single `pair` with `pairs: CardFacePair[]`: an active or basic card has its
one passive; Haste has Wind Boomerang plus `build.basicCardKey` when not null; other passives have their active;
Focus none. `megaNeeds` and the Mega look apply to `"basic"` like `"active"`. `LevelUpModal` renders the list (one or
two pair icons). `SkillCard.skillKind` stays `"active"` for a basic card (same UI); its effect is
`{ kind: "basic-attack", cardKey, level }`.

## R12 — Card icons: a fourth sheet row

**Decision**: six new keys appended to `CARD_ICON_KEYS` after the fallbacks: `cleave`, `multishot`,
`chain_lightning`, `cleave_mega`, `multishot_mega`, `chain_lightning_mega`. `CARD_ICON_ROWS` 3 → 4 (sheet 920 × 524),
the byte budget in `cardIconAssets.spec.ts` 102,400 → 131,072. Icons are picked from the same local CraftPix packs
(`$HOME/Downloads/craftpix-net-*`, read by `npm run card-art:build`) and listed in `SOURCES.md`; the implementer picks
a sword-sweep, a multi-arrow and a chain-lightning icon, and a stronger variant of each for the Megas, avoiding icons
already used. The user may swap any icon at the play check.

## R13 — Server and persistence

**Decision**: no server code change. The server stores `activeUpgrades` as strings and checks no card picks; the
level-up count only bounds fallback gold (`maxFallbackGold`), and a richer offer pool can only lower the real fallback
count. The shared copy (`server/src/shared`) is refreshed by `sync-shared.mjs`; `npm run verify:server` must pass
because the shared `@/data` and `@/types` files change.

A save from before the feature has no basic-card entries and resumes at level 1. Sole player: no migration.

## R14 — Balance sanity (no retune)

**Decision**: only the Archer's base changes (FR-016, bow 1600 ms / ×1.9). Measured with the real balance model
(plan review):

- The grunt time-to-kill check (mean of the three heroes at 00:00 within 2.0–3.0 s on every stage) goes from
  2.186–2.828 s to 2.028–2.6 s with ×1.9 (×2.0 would give 1.989 s on stage 4 and fail). The 03:00-vs-later check
  compares the same heroes, so it holds.
- The Archer's single-target damage per second rises 1.9 / 1.6 ≈ 1.19×. A level-1 Archer with its common weapon stays
  the lowest (about 47 against about 60 and 71). With stage gear it passes the Warrior on most stages (e.g. stage 10,
  about 155 against 145); the user accepted this until the balance feature (SC-003 restated).
- The Mage's and Warrior's cards add targets only (one hit set per cast, one test per target per swing). The Archer's
  volley can land several arrows on one close target (user's choice), so its boss damage at close range rises with
  the card; this is part of the play check (SC-004) and the balance feature.

## Revision 1 (2026-11-23, user play test T017)

The user's choices were made on rendered previews (`previews/void-storm-colours.png` B, `previews/hunters-volley-looks.png`
C); the preview renderer applied Phaser 4's tint maths (`ApplyTint.glsl`) to the real atlas frames, so the numbers below
are the ones in the previews. All are start values settled by eye at the next play check.

## R15 — Every Mage bolt follows the staff (FR-011a)

**Decision**: `HitscanLightning` passes the staff anchor to the first beam of **every** bolt (today only bolt 0's first
beam gets it). The anchor is the `Player` (a `BeamAnchor` the lightning system reads each frame), so this adds no
allocation; the later beams of each bolt (enemy → enemy) stay fixed, as today.

## R16 — Void Storm "Dark void" look (FR-012a)

**Decision**: a look name replaces the colour. `StaffShape.tint: number | null` becomes `look: "plain" | "void"`
(row 5 = `"void"`); `LightningEffects.playBeam(x1, y1, x2, y2, anchor?, look?)` and `playHalo(x, y, look?)` take the
look instead of a tint. `VOID_STORM_TINT`, `EFFECT_TINT_MODE` and `EFFECT_DEFAULT_TINT_MODE` lose their readers and are
removed (Principle VI); untinted plays keep `clearTint()` behaviour for pooled entries.

- **Recoloured frames without a bigger download**: the effects atlas is 505,942 of 524,288 budget bytes, so new
  baked frames do not fit. A new module `src/game/effects/voidLightningTextures.ts` exports
  `ensureVoidLightningTextures(scene)`, called from `LightningEffectSystem`'s constructor next to `ensureHaloTexture`
  (the atlas is loaded in `RunScene.preload`, and the system is built in `RunScene.create`); it returns at once when the
  textures exist, so the second instance (Void Blink) and later runs reuse them. It builds a canvas texture
  `lightning_void` of 462 × 429 px: six cells of 77 × 429 (the frames' untrimmed source size, `realWidth` ×
  `realHeight`); the atlas frames are trimmed (cut widths 53–77, x offsets 11–23), so each cut is drawn into its cell at
  its `spriteSourceSize` offset, and frames `0`..`5` are added at the full cell size. This keeps every void frame the
  same size and position as its atlas frame (the beam is scaled by `realWidth` with origin (0.5, 0)). Then every pixel
  goes through the pure gradient map `voidRampColor(r, g, b): number` in `src/data/effectRecolour.rules.ts` (0–255 in,
  packed 0xRRGGBB out, no allocation; luminance → dark → violet → pale, luminance window 0.30–0.95 as in the preview;
  alpha kept by the caller). One pass over about 200,000 pixels at the first run start, never per frame. A void beam
  uses the `lightning_void` frames; a plain beam switches back to the atlas frames.
- **Void halo**: a second generated texture `lightning_halo_void` (outer disc = `voidRampColor` of today's halo cyan,
  white core), built by `ensureVoidLightningTextures` too. The shadow texture `void_shadow` is built there as well.
- **Shadow**: one generated soft-ellipse texture (`void_shadow`, black-purple `0x14001f`, alpha falling off squared to
  the edge). Each void beam shows one shadow image under it (stretched along the beam: length + 20 px, 32 px wide,
  alpha 0.75) and each void halo one shadow disc (60 px, alpha 0.7). Fixed pools created with the system, sized by
  `LightningPoolSizes` (new fields `beamShadows`, `haloShadows`): 32 + 32 for the staff's instance (a Void Storm cast
  shows 12 + 12; two overlapping casts fit), 0 + 0 for Void Blink's instance (`VoidBlink.ts`, `{ beams: 6, halos: 0 }`).
  A full pool skips only the shadow. Shadow depth just under the halos.
- **Look values**: the ramp stops, the shadow colour, sizes and alphas live in `src/data/effectArt.config.ts`
  (`effectRecolour.rules.ts` imports the stops). Every cast passes its row's look explicitly (`"plain"` for levels 1–4);
  Void Blink passes nothing (= plain). `clearTint()` in Phaser 4.0.0 already resets the tint mode, so plain plays only
  clear the tint.
- Void Blink keeps calling the plain look.

## R17 — Hunter's Volley "Gold comet + sparkles" look (FR-015a)

**Decision**: `BowShape.tint: number | null` becomes `look: "plain" | "volley"` (row 5 = `"volley"`);
`HUNTERS_VOLLEY_TINT` is replaced by the look constants below. `ProjectileFireOptions` gains an optional
`arrowLook?: "volley"`. The arrow look's `tint` support from T010 loses its only caller and is removed with
`PendingShot.tint` and its tests (Principle VI; Arrow Storm fires untinted arrows; the dot look keeps its tint).

- **Arrow**: a volley arrow is filled gold (`setTint(0xffe27a)` + `setTintMode(FILL)`; a plain arrow clears tint and
  mode) and drawn `VOLLEY_ARROW_SCALE = 1.3` × the plain size; `hitHalfLength` / `hitHalfWidth` and the body radius keep
  the plain arrow's values (FR-015a: hit size unchanged).
- **Glow, trail, sparkles**: a new `VolleyTrailSystem` (`src/game/systems/VolleyTrailSystem.ts`) with three generated
  textures made once (soft gold ellipse; a tapered gradient strip gold `0xffd24a` at the head → orange `0xff9a1a`,
  transparent at the tail; a small 4-point star) and fixed pools: 32 glow images, 32 trail images, 128 sparkles. Sizing: an arrow lives up to 1,400 ms; a level-50
  Archer with Haste shoots about 3.3 volleys a second, so about 23 volley arrows can be in flight (32 leaves room for
  gear attack speed); a sparkle every 100 ms fading over 300 ms is about 3 live sparkles per arrow, so 32 arrows need
  96 (128 leaves room). The textures are built by the system's constructor (`ensureVolleyTextures`, once per game). On each
  volley arrow's fire, `ProjectileAttack` calls `ctx.volleyTrails?.attach(projectile)`; an entry stores the projectile
  and its fire generation (a counter `Projectile.fireCount` incremented in `fire`), and every frame copies the arrow's
  position and angle to its glow (72 × 28 px, alpha 0.56) and trail (90 px long behind the arrow, 12 px wide, alpha
  0.75, grows from 0 to full length over the first 90 px of flight). Every 100 ms of game time an entry drops one
  sparkle at a random point along its trail (fades over 300 ms; the position uses `Math.random()` with the
  `// visual-only random` marker of `tests/unit/ci/mathRandomAllowlist.spec.ts`, never the combat stream). An entry is released when its projectile is no longer
  alive or its generation changed (the pooled projectile was reused). Full pools skip only the visual. Glow and trail
  draw just under the arrows (depth 8); sparkles just over them. Normal blending (additive washes out on the bright
  meadow, seen in the first preview round). Updated with game time at `RunScene`'s main-loop and victory-collect effect update sites (where the lightning and
  slash systems update); not updated while dying (projectiles freeze then, so the trails freeze with them); hidden at
  both effect clear sites (run end and teardown). The look values (colours, sizes, alphas, cadence, pools, the 1.3
  scale) live in `src/data/effectArt.config.ts`.
- `AttackContext` gains optional `volleyTrails?: VolleyTrailEffects` (`attach(projectile): boolean`), wired once in
  `BasicAttackSystem`'s construction from `RunScene` like `slashes`.

## R18 — Warrior Cleave toned down, push by chance (FR-017a, FR-017b)

**Decision**: `SwordShape` becomes `{ arcDeg, reachScale, backSlash, pushChance }` (`knockbackPx` removed; the push
distance is always `BASIC_ATTACK_CONFIG.sword.knockback` = 24 px). Rows:

| Lv | arc | reach | back slash | push chance |
|----|-----|-------|------------|-------------|
| 1 | 90° (from config) | ×1.00 | no | 0.30 |
| 2 | 130° | ×1.15 | no | 0.35 |
| 3 | 130° | ×1.15 | yes | 0.40 |
| 4 | 130° | ×1.15 | yes | 0.45 |
| 5 | 360° | ×1.15 | no | 0.50 |

`MAX_PUSH_CHANCE = 0.5`; a test checks every row is ≤ it and rises by level. `MeleeCleave` rolls the push once per
enemy hit with `ctx.random()` **after** that enemy's crit roll: two draws per enemy hit (crit, then push), one per boss
(crit only). The feature-036 crit sequence tests in `MeleeCleave.spec.ts` (the "MeleeCleave crit rolls" block) are
updated for the interleaved draws, with the reason. The table is in `src/data`, the roll on the seeded combat stream
(Principle IX). It pushes
only when `roll < pushChance`; bosses are never rolled or pushed; the fists keep `stats.knockback` (0) and roll
nothing. Level 1 is the plain sword, so the Warrior without the card now pushes about 30% of hits (user chose 30 → 50% over
10 → 50% on 2026-11-23) (user: "currently
every hit has a push, lets make it chance to push which increases at every level").

Visuals: unchanged from T012 (front slash, back slash, three Whirlwind slashes, drawn as today); the Whirlwind's reach
drops to ×1.15, so its slashes are drawn smaller. (The user's "almost invisible" meant unbeatable, not hidden.)

Catalog: the Cleave level 4 text changes from "Longer reach and a harder push." to "Hits push enemies back more
often."; the others stay (level 2 "A wider, longer swing." still holds).

Balance: the grunt time-to-kill rule does not look at push, so FR-027 is unaffected.

## Revision 1, plan-review round 2 (2026-11-23): exact values and seams

- **Void ramp (R16)**: `t = clamp((L − 0.30) / 0.65, 0, 1)` with `L = 0.299 r + 0.587 g + 0.114 b` (0–1); stops dark
  `0x1a0030` at t = 0, violet `0x9b3dff` at t = 0.55, pale `0xf3e0ff` at t = 1, linear between. The void halo's outer
  disc is `voidRampColor` of `HALO_TINT` (0x6fd6ff); its core stays white. These are the preview-B values.
- **Shadows follow their beam**: a beam's shadow is re-placed and hidden together with its beam in `followAnchor`
  (anchored first beams move with the staff, R15) and when the beam is too short; every frame a shadow's alpha is its
  base alpha (0.75 beam, 0.7 halo) times its beam's or halo's current alpha, so it fades with it.
- **Depths** (constants in `src/data/effectArt.config.ts`, ordering asserted in
  `tests/unit/data/effectArtConfig.spec.ts`): `VOID_SHADOW_DEPTH = 9` (over enemies 6, under the hero 10, so the
  shadows never darken the Mage); `VOLLEY_TRAIL_DEPTH = 7` and `VOLLEY_GLOW_DEPTH = 7` (over enemies, under arrows 8);
  `VOLLEY_SPARKLE_DEPTH = 8.5`.
- **Volley values (R17, preview C)**: arrow fill `0xffe27a`; glow ellipse drawn 72 × 28 px, colour `0xffc23a`, alpha
  0.56; trail 90 px long, 12 px wide at the head tapering to 3 px, gold `0xffd24a` at the head → orange `0xff9a1a`,
  alpha 0.77 at the head → 0 at the tail; sparkle star radius 3–6 px (visual-only random), colour `0xfff0a0` with a
  white centre, fades over 300 ms.
- **Tint mode constant**: `EFFECT_TINT_MODE` is renamed `TINT_MODE_FILL = 1` and kept in `effectArt.config.ts` for the
  volley arrow (`Projectile.ts` imports Phaser as a type only); only `EFFECT_DEFAULT_TINT_MODE` and the beam/halo use
  are removed.
- **Recolour test seam and fallback**: `tests/helpers/phaserStub.ts` gains the canvas calls `ensureVoidLightningTextures`
  uses (`drawImage`, `getImageData`, `putImageData`, the canvas texture's `add` and `refresh`, the atlas
  `getSourceImage`). If `textures.createCanvas` returns null (or the context is missing), no void textures exist and a
  void play shows the plain cyan frames and halo (no error), and shadows still show.
- **Only the run that needs them**: `RunScene` builds the void shadow pools only when the run's card
  (`runBasicCardKey`) is `chain_lightning` (otherwise 0 + 0), and the `VolleyTrailSystem` only when it is `multishot`
  (otherwise `volleyTrails` is absent). The void textures are built on the first `chain_lightning` run.
- **Wiring**: `RunScene` passes the `VolleyTrailSystem` into the `BasicAttackSystem` context, updates it in the main loop
  and in `updateVictoryCollect` (not in `updateDying`) and calls its `clear()` at both effect clear sites, as for
  `lightning`; there is no other teardown.


## Revision 2 (2026-11-26, user play test T023)

The user picked from rendered previews (`previews/warrior-mega-slash-colours.png` round 1, A–G;
`previews/warrior-mega-slash-sparks.png` round 2, H–O): **L "Inferno + ember sparks"**. The previews used the real
`slash/3` and `slash/5` frames placed by `writeSlashPlacement` at reach 103.5 px and 120° per slash, with the luminance
ramp below. Values are start values; tuning by eye at the next play check (T030) only changes `src/data` constants.

## R19 — "Trinity Slash" name (FR-001a)

- Player text: `megaName: "Trinity Slash"`; level-5 text "MEGA Trinity Slash: three slashes hit everything around you."
  (`src/data/skills.catalog.ts`). `docs/vision.md` and `quickstart.md` follow.
- Code names follow the player name so the code reads like the game: `WHIRLWIND_SLASHES` → `TRINITY_SLASHES`
  (`basicAttackCards.config.ts`), `WHIRLWIND_SLASH_ARC_DEG` / `WHIRLWIND_STEP_*` → `TRINITY_*` (`MeleeCleave.ts`),
  comments and test names. Behaviour unchanged. Earlier spec/research sections keep "Whirlwind" as history.
- Alternatives rejected: keeping the code name "Whirlwind" (misleading once the player never sees it).

## R20 — "Trinity Slash" Inferno + ember sparks look (FR-019a)

- **Ramp** (pure, `src/data/effectRecolour.rules.ts`): `infernoRampColor(r, g, b)` with the R16 formula and its own
  stops: dark `0x120000` at t = 0, red `0xff3a0a` at t = 0.55, pale `0xfff2c0` at t = 1, luminance window 0.25–0.95.
  `voidRampColor` and `infernoRampColor` share one private ramp function taking numbers (no object per call); both
  return packed `0xRRGGBB`; alpha stays the caller's.
- **Texture** `slash_inferno` (new `src/game/effects/infernoSlashTextures.ts`, `ensureInfernoSlashTextures(scene)`):
  one canvas row of the 12 trimmed `slash/N` cuts read from the effects atlas, 2 px apart (size computed from the
  atlas frames: about 1,774 × 246 px today), every pixel recoloured with `infernoRampColor`. Frames get the atlas names `slash/0`…`slash/11` and each is
  trimmed (`Frame.setTrim`) to the atlas frame's source size (400 × 300) and `spriteSourceSize` offset, so origin,
  `realWidth` and `writeSlashPlacement` are unchanged. The recolour pass (read cut → recolour → write) is one helper
  shared with `ensureVoidLightningTextures`; a failure to read the pixels (no 2D context, or a `getImageData`
  SecurityError) is caught and leaves no texture, so the slash plays the plain fire look without error. Built once per
  game by `SwordSlashSystem`'s constructor, only when its ember or shadow pool size is above 0 (a `cleave` run), which
  stores an `infernoArtReady` flag (as R16's void textures and `LightningEffectSystem`).
- **Ember sparks**: a generated star texture `slash_ember` (gold `0xffc23a` star with a white centre and a soft gold
  halo at 1.3× its radius, alpha 0.55, in one texture). Each inferno slash shows 12 embers: each at a visual-only random
  angle inside the slash's own wedge (aim ± `arcDeg / 2`, 120° for Trinity Slash) and a random distance 0.55–1.05 × reach from the hero, drawn relative to
  the slash anchor (they follow the hero like the slash); radius 5–10 px (random); ember *i* appears `i / 12` × 150 ms after the
  slash shows (the first half of its 300 ms play) and fades from alpha 1 to 0 over 150 ms (ember and shadow clocks start when the slash shows, after
  the 40 ms wind-up, not at `play()`), so the last ember is gone (287.5 ms) by
  the time the slash ends (300 ms) and the slash entry's lifetime (`SLASH_DURATION_MS`) and `SLASH_POOL_SIZE` stay
  as they are. `Math.random()` only, each
  call with the visual-only allowlist marker; nothing draws from the combat stream.
- **Ground shadow**: a generated soft disc `slash_inferno_shadow` (colour `0x1a0000`, alpha falloff (1 − d)² as R16),
  one per inferno slash, centred on the anchor, diameter 2 × 0.95 × reach, alpha 0.18 fading linearly to 0 over the
  slash's play time (three overlapping slashes ≈ 0.45 as in the preview).
- **Depths** (constants in `src/data/effectArt.config.ts`, order asserted in `effectArtConfig.spec.ts`):
  `INFERNO_SHADOW_DEPTH = 5` (the ground layer of `CLEAVE_SHADOW_DEPTH`: under corpses 5.9, enemies 6 and the blood
  splashes 9, so it darkens the ground, not the enemies; it ties with chests and sits over pickups at 4,
  as Titan's Cleave's shadow does; noted for T030), `INFERNO_EMBER_DEPTH = 12.5` (over the slash 12,
  under damage numbers 22).
- **Pools** (Principle V): `SwordSlashSystem` takes optional pool sizes `{ embers, shadows }`: 144 / 12 for a `cleave`
  run (12 embers × 12 slashes, one shadow per slash of `SLASH_POOL_SIZE`), 0 / 0 otherwise (`swordSlashPoolSizes(cardKey)`
  in `src/data/basicAttackCards.config.ts`, sizes from `effectArt.config.ts`). All created in the constructor; a full pool skips only that ember or shadow.
- **Seam**: `SwordSlashEffects.play(anchor, aimX, aimY, facing, range, arcDeg, look?: "plain" | "inferno")`; the slash
  entry switches texture with the look (`slash_inferno` frames or the atlas frames; a reused entry never keeps the other
  look; without the inferno texture an inferno play shows the plain look). `SwordShape.look` (`"plain"` rows 1–4,
  `"inferno"` row 5); `MeleeCleave` passes the row's look on every slash (front, back and Trinity). Embers and the
  shadow are owned and released by the slash entry (released when it ends or on `clear()`), so no new RunScene update
  or clear site is needed: `SwordSlashSystem.update` / `clear` already run at the slash sites.
- Alternatives rejected: baking red frames into the atlas (atlas is at 505,942 of 524,288 bytes); tint modes (lose the
  white core, seen in Revision 1's purple fill); a separate ember system (extra RunScene wiring for visuals that live
  and die with a slash).

## R21 — Volley lanes (FR-015b)

- `ARROW_LANE_SPACING_PX = 24` (new; a start value: the volley glow is 28 px tall, so 24 px keeps the arrows and most
  of their glows apart), `ARROW_LANE_MIN_TARGET_PX = 24` (new) and `ARROW_SIDE_STEP_DEG` 14 → 16 in
  `basicAttackCards.config.ts`; all three are tunable at T030.
- New pure, allocation-free rule in `src/data/basicAttackTargeting.rules.ts` (Principle IX), tested in its rules spec:
  `writeArrowLane(arrowIndex, firstAngle, baseX, baseY, hasTarget, targetX, targetY, atBow, out)` writing `out.x`,
  `out.y` (fire point) and `out.angle`; `ProjectileAttack` only calls it. For arrow *k* ≥ 1, in this order:
  1. lane units `u = arrowSideOffset(k − 1, 1)` (+1, −1, +2, −2, …); lane point = base point (the bow point when
     `atBow`, else the hero position) + `u × ARROW_LANE_SPACING_PX` along the unit `(−sin, cos)` of `firstAngle`;
  2. angle: an arrow with its own target aims from its lane point to that target, unless the lane point is closer than
     `ARROW_LANE_MIN_TARGET_PX` to it, then `firstAngle`; an arrow without a target gets `firstAngle + u ×
     ARROW_SIDE_STEP_RAD`, so it always turns toward its own lane's side and farther lanes turn more (no untargeted
     arrow crosses arrow 0's path or another untargeted arrow's, whatever the number of targets);
  3. fire point = the lane point, plus `dir × HERO_ARROW_OFFSET_PX` only when not at the bow.
  Arrow 0 is unchanged; a 1-arrow shot is unchanged. With one target the untargeted angles are ±16°, ±32° as today's
  pattern (with the new step); with 2 or 4 targets they now follow their lanes (today's pairing by
  `arrowIndex − targetCount` is replaced; `ProjectileAttack.spec.ts` "two targets" test updated with the reason). The
  header comment's "14°" is updated.
- Accepted effect: side arrows pass farther from a lone close target (about 67 and 142 px at 150 px range, was about 36
  and 70 px), so fewer of them hit a lone boss; judged at T030 (superseded by R23: a lone boss takes every arrow).
- Applies to all multi-arrow shots (levels 2–5); the plain look and the volley look alike.

## R22 — Unlocked Megas offered 80% of the time (FR-005a)

- `MEGA_OFFER_CHANCE = 0.8` in `src/data/skills.catalog.ts` (beside `OFFER_SIZE`).
- `rollOffer`: from the offerable list (`canOffer`), the Mega candidates are the non-passive cards at level 4 (their
  pair owned, as `canOffer` already requires). With none, the roll is today's (no extra draw). With one or more: one
  `rng()` draw; below `MEGA_OFFER_CHANCE`, one Mega is sampled from the candidates by weight (one draw), placed first,
  and the other `size − 1` cards are sampled from the non-Mega offerable cards; otherwise all `size` cards are sampled
  from the non-Mega offerable cards. So `MEGA_OFFER_CHANCE` of such offers contain a Mega (one, first). When the non-Mega offerable list is empty, the
  draw is still made but the Mega branch is always taken (the Mega is offered rather than an all-fallback offer).
  Fallbacks fill as today. `rollChestUpgrades` is unchanged. The server does not roll offers (unchanged).
- Seeded order: offers use the level-up director's own seeded stream; the extra draw only happens while a Mega is
  available. Existing offer tests whose scripted streams include a Mega candidate are updated with the reason.

## Revision 3 (2026-11-29, user play check T030)

## R23 — Locked volley arrows that curve onto their enemy (FR-015c, FR-015d)

- **Which enemy each arrow is locked on** (pure rule in `basicAttackTargeting.rules.ts`, tested in its rules spec):
  `lockedTargetIndex(arrowIndex, targetCount)` = `arrowIndex` when `arrowIndex < targetCount`, else
  `(arrowIndex − targetCount) % targetCount` (targets nearest first). Examples: 1 target → all 0; 2 targets, 5 arrows →
  0, 1, 0, 1, 0; 3 targets, 3 arrows → 0, 1, 2.
- **Launch unchanged**: `writeArrowLane` (R21) still decides each arrow's fire point and launch angle; the lane rule,
  the 16° side step and arrow 0 stay as they are.
- **Shot storage**: `PendingShot` keeps, besides today's target positions (used for the launch angle), the target
  objects (`MAX_BOW_ARROWS` places, a fixed-size array reused, filled at the attack from `volleyTargets`) and each
  one's spawn count at the attack. No allocation per shot.
- **Spawn count (pool safety)**: `Enemy` and `Boss` get a `spawnCount` number, incremented in `spawn()`. Pooled
  enemies are reused, so a lock stores the target object and its `spawnCount`; the lock breaks when the target is not
  `alive` or its `spawnCount` changed (a reused slot is never chased). `TargetLike` / `Targetable` stay unchanged; a new
  exported `LockableTarget = Targetable & { readonly spawnCount: number }` in `src/game/util/math.ts` is what a lock
  holds. `Enemy` and `Boss` satisfy it; `AttackContext.bosses.allBosses` becomes `readonly LockableTarget[]` and
  `ProjectileAttack`'s `volleyTargets` / `NO_BOSSES` use it; `BasicAttackContext.bosses` in
  `src/game/systems/BasicAttackSystem.ts` gets the same type (it is passed straight into the `AttackContext`). Test doubles that feed the bow (`EnemyStub` in
  `tests/helpers/phaserStub.ts`, the boss lists in the attack and `BasicAttackSystem` specs) gain `spawnCount`.
- **Projectile**: `ProjectileFireOptions` gains an optional lock (`lockTarget?: LockableTarget | null`,
  `lockSpawnCount?: number`); `fire` stores it (absent/null clears an earlier lock, so a pooled arrow never inherits
  one) and resets `flightMs` to 0; `reset` clears it; a public `clearLock()` clears it. `update(deltaMs)` steers while
  locked: it advances `flightMs` (only for locked arrows; the boomerang path keeps advancing it as today, never both),
  reads the arrow's own physics body centre (`body.center`, because the sprite lags the body until Arcade's
  post-update) and the target's `sprite.x` / `sprite.y` (what the bow already aims at), calls the pure steering rule, and sets the body velocity,
  `dirX`/`dirY` (the arrow hit rectangle reads them) and the sprite rotation. Allocation-free (Principle V). RunScene's
  arrow hit paths (enemy and boss) call `clearLock()` on the hit that touches the locked target, so the arrow then
  flies straight; a hit on any other enemy keeps the lock. When the lock breaks (target dead or reused) the arrow keeps
  its current direction.
- **Volley trail follows the curve** (`src/game/systems/VolleyTrailSystem.ts`): today one streak sprite is laid from
  the arrow head backwards along `sprite.rotation` and sparkles sit on that straight line, so a turning arrow would
  swing its 90 px tail like a stick. Each trail entry gets a fixed ring of recent head positions (made with the
  entry, no allocation per frame), sampled by distance flown, not per frame: one sample every
  `VOLLEY_TRAIL_LENGTH_PX / VOLLEY_TRAIL_PATH_SAMPLES` px of path, with `VOLLEY_TRAIL_PATH_SAMPLES = 8` (new, in
  `src/data/effectArt.config.ts`; the ring holds `VOLLEY_TRAIL_PATH_SAMPLES + 1` samples plus the head, because the point exactly that far back falls between two samples), so the trail is the same at any frame
  rate. The streak is laid from the head to the recorded path point about
  `VOLLEY_TRAIL_LENGTH_PX` of path behind it (its angle and length from that chord, capped at today's length), and the
  sparkles sit on recorded path points. On a straight flight this draws exactly today's trail. Tests in
  `tests/unit/systems/VolleyTrailSystem.spec.ts` (they drive the arrow's path directly, not through the steering values):
  straight flight unchanged; the same trail at 16 ms and 33 ms steps; a turning arrow's streak points along the
  chord to its recent path, not along the arrow's rotation; sparkles on the recorded path; the ring is reset when a
  pooled arrow is attached again; no allocation in `update`.
- **Steering rule** (pure, allocation-free, in `src/data/basicAttackTargeting.rules.ts`): `steerArrow(dirX, dirY, x, y, targetX, targetY, flightMs, deltaMs, out)` writing the new unit
  direction into `out`. Before `ARROW_HOMING_DELAY_MS` of flight the direction is unchanged (the fan shows). After it,
  the direction turns toward the target by at most `turnRateDegPerS × deltaMs / 1000`, where `turnRateDegPerS =
  ARROW_HOMING_TURN_START_DEG_PER_S + ARROW_HOMING_TURN_GROWTH_DEG_PER_S2 × (flightMs − ARROW_HOMING_DELAY_MS) / 1000`
  (the turn tightens the longer the arrow flies, so it cannot circle its target for long). Start values in
  `basicAttackCards.config.ts`: delay 100 ms, start 300°/s, growth 1200°/s². Speed stays 540 px/s, range 1400 ms.
- **Reach guarantee (test)**: a stepped simulation in `tests/unit/data/basicAttackTargeting.spec.ts` (16 ms steps,
  and once with 33 ms and 100 ms steps, the frame cap) of 2-, 3- and 5-arrow shots from the bow and from the hero start,
  against one target placed at 40, 100, 200 and the bow's base range px from the hero in 16 directions, standing still
  and moving sideways at 160 px/s (the fastest base speed in `src/data/enemies.config.ts`, the swarmer; stage and time
  scaling are not covered), with target radius 18 px (standard) and 11 px (swarmer): every arrow comes within the arrow
  hit distance (target radius + 4.5 px) before its 1400 ms flight ends. If a start value fails this, the
  implementer adjusts the three steering values (and reports the values used); the test is the contract.
- **Known gaps (accepted)**: a picked enemy that dies in the 80 ms between the attack and the release gives its arrows
  no lock (they fly in the fan at nothing, FR-015d); a small enemy very close to the hero (about 40 px) makes the side
  arrows loop round (up to about 240°) before they hit it, landing about 0.6 s after release (judged at T033).
- **Unchanged**: 1-arrow shots (no lock passed), damage, pierce, crits, the looks, Storm/active projectiles (no lock),
  boomerang steering, the server.
- **Effect** (accepted): a lone boss takes every arrow of the shot; Archer boss damage rises sharply at Multishot 2+
  (balance feature next).
