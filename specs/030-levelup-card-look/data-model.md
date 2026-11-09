# Data Model: Level-Up Card Look

No persisted data changes. Two shared types are added, one field is removed, and the rest are
view models that live only in Vue.

## 1. RunBuild (shared type, `src/types/skills.ts`)

The player's owned skills in this run, sent with the level-up offer and the chest event.

```ts
interface RunBuildSlot {
  cardKey: ActiveSkillId | PassiveSkillId
  /** Current level, 1..5 (5 on an active = its Mega form). */
  level: number
}

interface RunBuild {
  /** Owned actives in first-pick order; at most ACTIVE_SLOTS (6). */
  actives: ReadonlyArray<RunBuildSlot>
  /** Owned passives in first-pick order; at most PASSIVE_SLOTS (6). */
  passives: ReadonlyArray<RunBuildSlot>
}
```

Rules:

- Built by `LevelUpDirector` from `pickedSkills` (insertion order = first pick; on a resumed run,
  the order of the saved upgrade list replayed by `replayUpgrades`). Fallback keys never appear.
- `run:levelup-offer`: the build before the pick. `run:skill-chest-opened`: the build after the
  chest's upgrades.
- A fresh object per emit (only at a level-up or chest), never mutated after the emit.

## 2. SkillCard (shared type, changed)

`pairedActiveTitle?: string` is removed (research R2). All other fields are unchanged:
`title` keeps its "Lv.N" suffix and Mega name (the rules module is not changed), but the card
face reads the base name from the catalog instead.

## 3. CardIconKey (Vue side, `src/assets/cardIcons/layout.ts`)

`CARD_ICON_KEYS`, in sheet order (21):

| Group | Keys |
|---|---|
| Actives (6) | `twin_fang`, `fireball`, `shuriken`, `toxic_pool`, `wind_boomerang`, `golden_ward` |
| Megas (6) | `twin_fang_mega`, `fireball_mega`, `shuriken_mega`, `toxic_pool_mega`, `wind_boomerang_mega`, `golden_ward_mega` |
| Passives (7) | `might`, `haste`, `swift_feet`, `vitality`, `critical_eye`, `deadly_strikes`, `focus` |
| Fallbacks (2) | `fallback_heal`, `fallback_gold` |

`type CardIconKey = (typeof CARD_ICON_KEYS)[number]`. Cell of key at index `i`:
column `i % 7`, row `floor(i / 7)`; pixel origin `(col × 132, row × 132)` (128 px cell + 4 px
gutter); sheet size `7 × 132 − 4` = 920 px wide, `3 × 132 − 4` = 392 px tall (7 × 3 = 21 cells).
The source file of each key is the spec's "Card icons" table (Megas map to their Mega name's
row, e.g. `fireball_mega` = Meteor Strike).

A unit test checks that `CARD_ICON_KEYS` equals the 6 active ids + their `_mega` keys + the 7
passive ids + the 2 fallback keys of the catalog, so a new skill cannot ship without an icon.

## 4. CardFace (Vue view model, `src/components/game/levelUp/cardFace.ts`)

`cardFace(card: SkillCard, build: RunBuild, mode: "offer" | "chest"): CardFace`

| Field | Type | Rule |
|---|---|---|
| `look` | `"skill" \| "mega" \| "fallback"` | `fallback` when `skillKind === "fallback"`; `mega` when `isMega`; else `skill` |
| `name` | string | catalog `title`; Mega: catalog `megaName`; fallback: catalog `title` |
| `subLine` | string \| null | Mega: "`<active title>` evolves"; else null |
| `iconKey` | CardIconKey | Mega: `<cardKey>_mega`; else `cardKey` |
| `frameColor` | string | Mega: `colors.gold` (FR-014 gold frame); else `rarityPalette[card.rarity].fg` |
| `text` | string | `card.description`; Mega: without the leading `MEGA <megaName>: ` |
| `pips` | `PipState[]` (`card.maxLevel` entries, 5) or `null` | null for fallback. `filled` for `i < level − 1`; at `i === level − 1`: `offered` (offer) / `gained` (chest); else `empty` |
| `isNew` | boolean | non-fallback and `card.level === 1` |
| `pair` | `{ iconKey, name, owned }` \| null | active → its passive; passive → its active; Focus and fallback → null. `owned` = paired key in `build` |
| `megaNeeds` | string \| null | active, `card.level === 4`, paired passive not in `build` → the passive's title |
| `footer` | `"pips" \| "reward"` | `reward` for fallback |

Pure: no Vue, no DOM; computed once per offer in a `computed()` (Principle V, no work in render).

## 5. BuildStripSlot (Vue view model, inside `BuildStrip.tsx`)

`{ cardKey, level, iconKey, isMega, offered }` for an owned skill, or `null` for an empty slot;
always 6 + 6 entries. `isMega` = active at level 5 (icon `<cardKey>_mega`, gold frame, FR-006).
`offered` = the cardKey appears in the current offer or chest (FR-005).

## 6. Modal state (inside `LevelUpModal.tsx`)

| State | Meaning |
|---|---|
| `hidden` | nothing rendered (`visible = false`) |
| `flash` | offer received, 250 ms timer running, nothing rendered (taps impossible) |
| `shown` (offer) | cards entering or idle, tappable |
| `picking` | first tap stored (`pickedCardId`), animation running, further taps ignored; after `PICK_ANIM_MS` → `hidden` + `cmd:select-levelup-card` |
| `shown` (chest) | cards not tappable; pips pop after the rise |
| `closing` (chest) | Continue tapped, exit fade; after `CHEST_EXIT_MS` → `hidden` + `cmd:close-skill-chest` |

Transitions: `run:levelup-offer` from any state → `flash` (clears the flash and pick timers;
replays the entry). It never clears the chest exit timer: once Continue is tapped,
`cmd:close-skill-chest` is always emitted (in the game no offer can arrive while the chest is
open, because `LevelUpDirector.addXp` ignores XP then; the rule keeps the close from being lost).
`run:skill-chest-opened` → `shown` (chest) at once, as today. Unmount clears all timers.

## 7. AcquiredSkill (Vue view model, `src/components/game/acquiredSkills/acquiredSkills.ts`, Revision 1)

| Field | Type | Rule |
|---|---|---|
| `cardKey` | `ActiveSkillId \| PassiveSkillId` | the skill |
| `kind` | `"active" \| "passive"` | from the catalog |
| `level` | `number` (1..5) | times the key was taken, capped at `MAX_SKILL_LEVEL` |
| `isMega` | `boolean` | `kind === "active" && level === 5` |
| `iconKey` | `CardIconKey` | `<id>_mega` for a Mega, else the key |
| `name` | `string` | `megaName` for a Mega, else `title` |
| `levelLabel` | `string` | `"Mega"` or `"Level N"` |
| `description` | `string` | `megaText(definition)` for a Mega, else catalog `description` |
| `frameColor` | `string` | `colors.gold` for a Mega, else `rarityPalette[rarity].fg` |

`acquiredSkillsOf(keys)`: keys in first-seen order; unknown and fallback keys skipped; actives first,
then passives. Pure (imports only `@/data/skills.catalog`, `@/styles/tokens`,
`@/assets/cardIcons/layout`, `@/types/*` and `megaText` from `cardFace.ts`).

`AcquiredSkillIcons` (`AcquiredSkillIcons.tsx`) imports `acquiredSkills.ts` (type), `@/components/game/levelUp/cardIcon` (sprite class and style), `reducedMotion` from `@/components/game/levelUp/levelUpMotion` and `@/styles/tokens`. State: `openKey: string | null` (one tooltip at a time; reset on unmount).
