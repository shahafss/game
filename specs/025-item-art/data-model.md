# Data Model: Real Item Art (feature 025)

No server, database or player-state change. Everything below is client-side: shared pure types
and rules, the run's ephemeral drop state, and the local resume snapshot.

## ItemArtKey (`src/types/itemArt.ts`)

```ts
type ArmorLikeSlot = "helmet" | "armor" | "gloves" | "boots"
type ArmorIconKey = `${GearCharacterId}-${ArmorLikeSlot}`         // 36, e.g. "knight2-helmet"
type ItemArtKey =
  | ArmorIconKey
  | "dex_sword" | "dex_bow" | "dex_staff"                          // 3 weapons
  | "dex_ring" | "might_ring" | "reach_ring"
  | "dex_amulet" | "vitality_amulet" | "fury_amulet"               // 6 jewelry
  | MaterialId                                                     // 6 materials
  | "fallback"                                                     // 1
```

Rules (`src/itemArt/art.ts`, pure, imports only `@/data`, `@/types` and `@/heroArt/looks`):

- `itemArtKey(baseId, rarity)`: armor-like base → `${lookForItem(baseId, rarity)}-${slot}`;
  weapon, ring or amulet base → its base id when it is in `ITEM_ART_KEYS`; otherwise `fallback`.
- `materialArtKey(material)` → the material id.
- `ITEM_ART_KEYS: readonly ItemArtKey[]`: all 52, in a fixed order (the build's output list).
- `ICON_RIG_SLOTS: Record<ArmorLikeSlot, readonly RigSlot[]>`: armor `[Body, Left_Arm,
  Right_Arm]`, helmet `[Head, Face]`, gloves `[Left_Hand, Right_Hand]`, boots `[Left_Leg,
  Right_Leg]`. For every slot except helmet's `Face`, the set equals the rig slots that
  `looks.ts` fills from that equip slot (`GEAR_SLOT_OF_RIG_SLOT`), checked by a test (SC-002).

## GroundDropArt (`src/types/itemArt.ts`)

What a ground drop shows; sent to Vue with the tooltip.

```ts
type GroundDropArt =
  | { kind: "item"; baseId: string; rarity: Rarity }
  | { kind: "material"; material: MaterialId }
```

Rules (`src/itemArt/aura.ts`, pure):

- `groundArtKey(art)`: `itemArtKey` or `materialArtKey`.
- `auraColorOf(art): string | null` (CSS hex): item → `null` for common, else
  `rarityPalette[rarity].fg`; scroll → the same for `scrollRankRarity(material)` (Low → `null`);
  `enhancement_stone` → `materialPalette.enhancement_stone.fg` (`#7dd3fc`); `purity_stone` →
  `materialPalette.purity_stone.fg` (`#c4b5fd`).
- `auraColorNumberOf(art): number | null`: the same as a number (`0x7dd3fc`), for Phaser; the
  hex parsing is done once per colour at module load (a table), never per call.
- `groundLabelColor(art): string`: `auraColorOf(art) ?? rarityPalette.common.fg`.
- `groundLabelName(art): string`: `getItemBase(baseId)?.displayName ?? baseId`, or the material's
  `name` from `MATERIALS`.

## Shared tokens (`src/styles/tokens.ts`)

- New `materialPalette: Record<"enhancement_stone" | "purity_stone", { fg; bg; glow }>`, holding
  the values that are local constants in `MaterialTile.tsx` and `MaterialTooltip.tsx` today
  (`#7dd3fc`, `#c4b5fd` and their tile backgrounds). Both components read it instead.

## Config (`src/data/groundLoot.config.ts`)

| Constant | Value | Meaning |
|---|---|---|
| `LOOT_DISPLAY_PX` | 28 | Longest side of a drop on the ground, game px (FR-011) |
| `LOOT_TEXTURE_PX` | 56 | Atlas cell size (2×, R4) |
| `AURA_DISTANCE` | 4 | Glow distance in texture px (fixed at filter creation) |
| `AURA_SCALE` | 4 | Glow scale: 4 × 4 = 16 texture px = 8 game px (tuned by the user's play-test, T025; first value 0.75 = 1.5 game px, FR-013) |
| `AURA_STRENGTH` | 4 | Glow outer strength (constant, no pulse; tuned by the user's play-test, T025; first value 2) |
| `AURA_QUALITY` | 6 | Glow quality (fixed at creation, as `ITEM_GLOW_QUALITY`) |
| `LOOT_CULL_MARGIN_PX` | 32 | Drops further than this outside the camera view are hidden (R7) |
| `CLICK_HIT_RADIUS_PX` | 18 | Click reach around a drop's centre, a little more than the picture's 14 px half-size (FR-019) |
| `TOOLTIP_OFFSET_PX` | 22 | Label's bottom above the drop's centre |
| `CHEST_SPILL_REST_MS` | 1000 | A landed chest spill cannot be picked up by the pickup radius for this long, in game time (T031, FR-015 as changed 2026-11-04) |

## Material definition (`src/data/materials.config.ts`)

- The `icon` emoji field is removed from `MaterialDefinition` and the six entries (dead once the
  tiles and the tooltip show pictures; Constitution VI). Its users are `MaterialTile`,
  `MaterialTooltip` and `tests/unit/data/materials.spec.ts` (updated in the same task, with the
  reason). The server does not read it (checked by T012 with a grep of `server/src`).

## GearDrop (ephemeral run state, `src/game/entities/GearDrop.ts`)

New or changed fields:

| Field | Type | Meaning |
|---|---|---|
| `material` | `MaterialId \| null` | The material of a stone, Purity Stone or scroll drop (a scroll's rank is known from spawn, R8), or of a chest-spilled material; `null` for an item drop |
| `art` | `GroundDropArt` | Points at one of two objects the drop owns (`itemArt: { kind: "item" }`, `materialArt: { kind: "material" }`), whose fields are written at spawn; read by the tooltip, which copies it on open |
| `spawnSerial` | `number` | Increases on every `spawn`; the tooltip closes when it changes (pool re-use) |
| `glow` | `Phaser.Filters.Glow \| null` | Created once in the constructor; `color` and `active` set at spawn |
| `baseScale` | `number` | `LOOT_DISPLAY_PX / LOOT_TEXTURE_PX`; the collect flash scales from it |
| `restRemainingMs` | `number` | Set to `CHEST_SPILL_REST_MS` when a chest spill lands; counted down in `GearDropSystem.update` (game time); while above 0 the pickup radius skips the drop (the end-of-round pull and `collectAllNow` do not). 0 for kill drops and for restored spills (a resumed spill is pickable at once) |

`spawn(x, y, item, identity, material)` sets the texture to the loot atlas frame of
`groundArtKey(art)` (the `fallback` frame when missing), the scale to `baseScale`, the glow, and
starts the bob as today (5 px, 900 ms, FR-011). No tint (the picture is the art). The old gem and
stone textures, `RARITY_TINT` and `STONE_TINT` are removed when nothing else uses them (checked at
T016, swept again in T024).

State machine (unchanged): `spilling → grounded → pulled | victoryPulled → collected → released`. A chest spill now stays `grounded` after landing (FR-015 as changed 2026-11-04) instead of going straight to `pulled`.
Clickable states: `grounded`, `pulled`, `victoryPulled`, and only while visible (R11).

## Drop kinds and what a pickup reports

| Drop | `dropKind` | `item` | `material` | Pickup reports |
|---|---|---|---|---|
| Kill gear | `gear` | item | null | claim + item (as today) |
| Kill stone / Purity | `stone` / `purity` | null | `enhancement_stone` / `purity_stone` | claim + 1 material (as today) |
| Kill scroll | `scroll` | null | `scroll_<rank>` from `scrollRankOfDrop` | claim + 1 `scroll_<rank>` (same rank as today) |
| Chest item | `chestSpill` | item | null | item, no claim (as today) |
| Chest material **(new)** | `chestSpill` | null | material | **nothing** (granted by the chest report) |
| Dev item | `debug` | item | null | `debugItems` (as today) |

`collectAllNow` follows the same table (a chest material is skipped).

## Snapshot (local resume data, `src/types/save.ts`)

New `LootSnapshot` variant:

```ts
interface SpilledMaterialLootSnapshot {
  type: "spilledMaterial"
  material: MaterialId
  /** The chest the material came from (the drop's dropIndex). */
  chestIndex: number
  stageTimeMs: number
  x: number   // the landing point while it is still flying
  y: number
}
```

- Written by `buildHeartbeatSnapshot` from `GearDropSystem.forEachAliveSpilledMaterial`.
- Restored by `hydrateRunLoot` through `GearDropSystem.spawnSpilledMaterialFromSave`, as a
  `chestSpill` drop with that material (rests on the ground like any chest spill, FR-015 as changed
  2026-11-04; reports nothing).
- Regular scroll snapshots are unchanged (`ScrollLootSnapshot`): the rank is recomputed from the
  index on restore (R8).
- No migration (player data may be wiped): an older snapshot has no such entry.

## Ground tooltip (ephemeral, `GroundTooltipSystem`)

| Field | Meaning |
|---|---|
| `selected: GearDrop \| null` | The drop whose label is open (at most one, FR-021) |
| `selectedSerial: number` | Its `spawnSerial` when it was selected |
| `lastX, lastY` | Last emitted screen position (emit only on a change of at least 0.5 px) |
| `movedPayload` | The one reused `{ x, y }` object of `run:ground-tooltip-moved` |


Transitions: closed → (mouse click on a drop) → open(drop); open(A) → (click on B) → open(B);
open → (click on nothing, pickup, release or re-use of the drop, the drop culled off screen, pause, level-up,
run end, death, teardown) → closed.

## Build-side entities (`scripts/item-art/config.ts`)

- `ARMOR_ICONS`: 36 entries `{ key, look, slot, hero }` (hero = the theme's hero, whose Idle
  frame 0 poses the parts).
- `WEAPON_ICONS`: 3 entries `{ key, file }` (`src/assets/items/dex_*.png`).
- `JEWELRY_SOURCES` (6) and `GEM_SOURCES` (2): `{ key, packFolder, file }`, the user's choice
  (research R5): `dex_ring` 6.png, `might_ring` 10.png, `reach_ring` 11.png, `dex_amulet` 21.png,
  `vitality_amulet` 27.png, `fury_amulet` 32.png in `craftpix-net-991553-50-rpg-jewelry-icons`
  / `PNG/without background`; `enhancement_stone` 16.png, `purity_stone` 27.png in
  `craftpix-net-668473-rpg-gems-icons-pack` / `PNG`.
- `SCROLL_SOURCE`: one `{ packFolder: "craftpix-net-435936-scroll-rpg-icons", file:
  "PNG/shadow/10.png" }` and `SCROLL_RANK_TINT`: `scroll_low` none, `scroll_medium` `#5b92c4`,
  `scroll_high` `#a876d8`, `scroll_highest` `#e8a23a` (R6).
- `LOBBY_ICON_PX = 128`, `LOOT_TEXTURE_PX = 56`, `ICON_PADDING = 0.06` (fraction of the cell on each side; lobby only; the run atlas has none, `RUN_ICON_PADDING = 0`), `GLOVES_OVERLAP = 0.15`,
  `LOBBY_BUDGET_BYTES = 614_400`, `RUN_BUDGET_BYTES = 153_600`.
