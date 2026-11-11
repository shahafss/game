# Data Model: Class-Locked Equipment (feature 031)

No database or save change. No player-state migration (sole player; data may be wiped). Every
entity below is derived from the item catalog at run time.

## Item class (derived, existing)

| Field | Source | Values |
|---|---|---|
| class hero of a base | `getItemClassHero(baseId)` in `src/data/items.catalog.ts` | `"warrior"`, `"mage"`, `"archer"` or `undefined` |

- Weapons: `WEAPON_TYPE_HERO[weaponType]` — sword → warrior, staff → mage, bow → archer;
  weaponType `none` → `undefined`.
- Armor, helmet, gloves, boots: `GEAR_THEME_HERO[theme]` — plate → warrior, cloth → mage,
  leather → archer.
- Amulets, rings, unknown bases: `undefined` (classless).
- `CLASS_SLOTS` (moved here from the removed `classSet.rules.ts`):
  `["weapon", "armor", "helmet", "gloves", "boots"]` — the slots whose bases have a class. Read by
  `ENHANCEABLE_SLOTS` and the hero aura; unchanged values.

## Equip eligibility (new, pure)

`canHeroEquip(heroId: string, baseId: string): boolean` in `src/data/equipment.rules.ts`.

| Item class | Hero | Result |
|---|---|---|
| `undefined` | any | `true` |
| equals `heroId` | that hero | `true` |
| another hero | — | `false` |

Rules:
- Used for new equips only. Unequip is never checked (FR-007).
- An already-worn wrong-class item (legacy) stays worn, counts for stats and the run as today,
  and can be unequipped (FR-008).
- `applyEquip` / `applyUnequip` are unchanged (FR-012).

Picker helper (pure, unit-tested): `pickerItemsFor(slotItems, heroId, equippedId)` → the slot
items the hero can equip, plus the worn item even if wrong-class; order as given.

## Class-mismatch refusal (new)

| Part | Value |
|---|---|
| `ApiErrorCode` | `"ITEM_WRONG_CLASS"` (`src/types/api.ts`) |
| HTTP status | 409 |
| Server text (never shown) | "The item belongs to another class." |
| Generic player text | "This hero can't wear that item." (`playerMessageFor("ITEM_WRONG_CLASS")`) |
| Class player text | `wrongClassMessage(heroName)` → "Only the Archer can wear this." |
| Tooltip line | `getClassLockLine(baseId, heroId)` → "Can be equipped by Archer only" (undefined when eligible) |
| Notice scope | `equipment` (same area as other equipment refusals) |

## Item class line (extended)

`getGearThemeLine(baseId)` in `src/components/meta/gearThemeLine.ts`:

| Base | Line |
|---|---|
| plate/cloth/leather armor-like | "Plate · Warrior gear", "Cloth · Mage gear", "Leather · Archer gear" (unchanged) |
| sword / staff / bow weapon | "Sword · Warrior weapon", "Staff · Mage weapon", "Bow · Archer weapon" (new) |
| amulet, ring, weaponType `none`, unknown | `undefined` |

## Removed

| Removed | Where | Replacement |
|---|---|---|
| `CLASS_SET_SLOTS`, `CLASS_SET_TIERS`, `countClassSetPieces`, `classSetBonusFor`, `nextTierIn`, `nextClassSetTier` | `src/data/classSet.rules.ts` (file deleted) | `CLASS_SLOTS` in `items.catalog.ts` for the two non-set users |
| set bonus in stats; `scaleItemStats(item, bonus)` second parameter; `StatsContext.heroId` | `src/data/characterStats.rules.ts` | plain sum of items |
| `useClassSetCount` | `src/composables/useCharacterStats.ts` | — |
| `formatClassSetLine`, `formatClassSetTiers`, `ClassSetLine` | `classSetLine.ts`, `ClassSetLineRow.tsx` (deleted) | — |
| `ClassMatchBadge`, `matchLabelFor`, `classMatch` prop | `ItemTile.tsx`, `PaperDollView.tsx` (slots and picker), `InventoryGrid.tsx` (`showClassMatch`), `CharacterView.tsx` | — |
| hero–weapon synergy | `src/game/systems/HeroWeaponSynergy.ts` (deleted), its call/log in `BasicAttackSystem.ts` | — |
| bridge event `run:weapons-changed` | `src/types/events.ts`, `LevelUpDirector.emitWeaponsChanged()` | — (only the removed Skill Bar listened, US5) |

## Changed constant (FR-013, D1-A)

| Constant | Was | Becomes |
|---|---|---|
| `ENEMY_HP_MULTIPLIER` (`src/data/enemies.config.ts`) | 24.08 | ≈ 0.8 × 24.08 (≈ 19.2), exact value from the time-to-kill search in T014 |
