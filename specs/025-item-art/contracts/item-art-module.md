# Contract: shared item art module (`src/itemArt/`) and asset URLs

`src/itemArt/` is shared by Phaser (ground drops) and Vue (tiles, tooltip label), like
`src/heroArt/`. It is pure: no `vue`/`@vue/*`, no `phaser`, no composables, components,
`src/game/`, `src/api`, `App`, and no browser globals. Allowed imports: `@/types/*`, `@/data/*`,
`@/heroArt/looks`, `@/styles/tokens`, relative files and asset URLs. ESLint
(`eslint.config.js`) and `tests/unit/ci/boundaryGuard.spec.ts` get the same block as
`src/heroArt` (T003).

## `src/itemArt/art.ts`

```ts
export const ITEM_ART_KEYS: readonly ItemArtKey[]            // 52, fixed order
export const ICON_RIG_SLOTS: Readonly<Record<ArmorLikeSlot, readonly RigSlot[]>>
export function itemArtKey(baseId: string, rarity: Rarity): ItemArtKey
export function materialArtKey(material: MaterialId): ItemArtKey
export function isItemArtKey(value: string): value is ItemArtKey
```

Guarantees:
- `itemArtKey` never throws; an unknown base, or a weapon, ring or amulet base with no key, gives
  `"fallback"`.
- For each of the 12 armor-like bases and each rarity, `itemArtKey(base, rarity)` equals
  `` `${lookForItem(base, rarity)}-${base.slot}` `` (SC-002): common and uncommon share a key, rare
  has its own, epic and legendary share one (FR-002, FR-003).
- The 6 jewelry keys are the same at every rarity and all different (FR-005).
- Called only when a drop spawns or a tile's item changes (in a `computed`), never per frame.

## `src/itemArt/aura.ts`

```ts
export function groundArtKey(art: GroundDropArt): ItemArtKey
export function auraColorOf(art: GroundDropArt): string | null
export function auraColorNumberOf(art: GroundDropArt): number | null
export function groundLabelColor(art: GroundDropArt): string
export function groundLabelName(art: GroundDropArt): string
```

Guarantees (FR-013, FR-017): common items and Low scrolls → `null` aura and the common colour
`#b5a992` as label colour; uncommon `#6ea74a`, rare `#5b92c4`, epic `#a876d8`, legendary
`#e8a23a`; Medium/High/Highest scrolls the colour of their rank's rarity; Enhancement Stone
`#7dd3fc`; Purity Stone `#c4b5fd`. `auraColorNumberOf` reads a table built once at module load.

## `src/assets/items/index.ts` (asset URLs)

```ts
/** Lobby icon URL of every art key (Vite glob of ./icons/*.webp, eager, ?url). */
export const ITEM_ICON_URLS: Readonly<Partial<Record<ItemArtKey, string>>>
/** The lobby icon URL of a key, or the fallback icon URL when the key has no file. */
export function itemIconUrl(key: ItemArtKey): string
/** The run's loot atlas. */
export const LOOT_ATLAS_URLS: { image: string; json: string }
/** The held weapon pictures (unchanged files; used by src/heroArt/assets.ts). */
export const WEAPON_IMAGES: Readonly<Record<"dex_sword" | "dex_bow" | "dex_staff", string>>
```

- `ITEM_IMAGES` is removed; its two users switch: `src/heroArt/assets.ts` reads `WEAPON_IMAGES`,
  `ItemTile` and `PaperDollView` read `itemIconUrl(itemArtKey(...))`.
- `dex_vest.png` is deleted (FR-004).
- Phaser texture key of the atlas: `LOOT_ATLAS_KEY = "item_loot"` (in `src/game/`), loaded in
  `RunScene.preload` like the effects atlas.

## Lobby components

| Component | Change |
|---|---|
| `ItemTile` | `<img src={itemIconUrl(key)}>` with `key = itemArtKey(baseId, rarity)` in a `computed`; on error the fallback URL (one retry, then stay); the SVG/`SlotIcon` fallback branch is removed (R13) |
| `PaperDollView` equip picker | same picture as `ItemTile` for each row |
| `MaterialTile` | `<img>` of `materialArtKey(material)` instead of the emoji; colours from `materialPalette` / the rank's rarity as today |
| `MaterialTooltip` | the title's emoji becomes a small `<img>` of the same picture |
| `RunResultModal`, `AdminView` | unchanged (text and emoji; R14, the user chose no pictures) |

Each picture keeps an empty `alt=""` (decorative; the name is next to it or in the tooltip), and
the four scroll ranks stay distinguishable by picture (FR-007).
