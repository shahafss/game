# Contract: Blacksmith screen and option display (feature 011)

The test hooks and texts that unit and E2E tests rely on. Layout is for a 390×844 portrait viewport, touch-first (FR-018, Principle V).

## Navigation

| Tab id | Label | Icon | View |
|---|---|---|---|
| `blacksmith` | Blacksmith | 🔨 | `BlacksmithView` |
| `skills` (was `upgrades`) | Skills (was "Upgrades") | ⭐ | `SkillTreeView` (was `CharacterUpgradesView`) |

## `BlacksmithView`

- `data-testid="blacksmith-mode-switch"`: a two-button segmented control, `role="tablist"`, buttons `data-testid="mode-upgrade"` and `data-testid="mode-enhance"` with `aria-selected`. Default mode: Upgrade. The selected item stays selected when the mode changes.
- One `InventoryGrid` below the switch, the same in both modes. Tapping a tile selects it for the anvil and opens `ItemTooltip` with its Equip/Unequip button (`showEquipAction`); the transfer confirmation still applies. In Enhance mode amulet and ring tiles carry `data-enhanceable="false"` and are dimmed.
- **No Equip/Unequip button anywhere in the anvil panel.**

## Upgrade anvil (`UpgradeAnvil`, `data-testid="upgrade-anvil"`)

Unchanged hooks from 010: `anvil-cost-block`, `anvil-cost-gold`, `anvil-cost-diamonds`, `anvil-cost-scrolls`, `anvil-success`, `anvil-on-failure`, `anvil-missing`. Removed: `dismantle-scroll-chance`. Buttons: `upgrade-button` ("Upgrade" / "Max Level"), `dismantle-button` ("Dismantle"). Dismantling an item with options first opens a `ConfirmDialog` that lists the options and says "Its options are lost."; confirm dismantles once, cancel sends nothing. An item without options dismantles in one tap as in 010. Neither mentions scrolls or stones (user decision 2026-10-21, Phase C).

## Enhance anvil (`EnhanceAnvil`, `data-testid="enhance-anvil"`)

| Hook | Content |
|---|---|
| `enhance-item-options` | The selected item's options (one line each, `formatItemOption`), or "No options yet". |
| `enhance-stone-count` | "Enhancement Stones: N" |
| `enhance-purity-count` | "Purity Stones: N" |
| `enhance-count-chances` | "1 option 65% · 2 options 27% · 3 options 8%" |
| `enhance-option-list` | The 12 options with ranges and caps, e.g. "Attack +4–10% (max +30%)", and the line "Each option is equally likely (1 in 12, never twice on one item); values are random within the range." |
| `enhance-button` | "Enhance". Disabled with `enhance-blocked-reason`: "You need an Enhancement Stone." / "Jewelry can't be enhanced." / "Reset this item first." |
| `reset-button` | "Reset (Purity Stone)". Disabled with `reset-blocked-reason`: "You need a Purity Stone." / "This item has no options." Opens a `ConfirmDialog` that lists the options to be lost and says one Purity Stone is used. |
| `enhance-result` | After a roll: the new options revealed one by one (CSS transform/opacity), with `data-option-count`. |

Empty state: when no item in the grid can be enhanced (only jewelry and enhanced items), the anvil says "Nothing to enhance: jewelry can't take stones, and enhanced items need a reset first."

DEV-only buttons (`import.meta.env.DEV`): "+5 Stones", "+2 Purity".

## Option display elsewhere

- `ItemTile`: an enhanced item shows a small gem pip with the option count, `data-testid="item-option-pip"`, `data-option-count="1|2|3"`.
- `ItemCard` and `ItemTooltip`: an "Options" section, `data-testid="item-options"`, one line per option.
- Character screen (`CharacterStatsPanel`): the stat rows include the options (the breakdown's `fromOptions`), and a `data-testid="hero-effects"` list shows the non-zero effect totals (crit chance, crit damage, lifesteal, freeze, more gold, skill cooldown).
- `RunResultModal`: "Enhancement Stone ×N" (`run-result-stones`) and "Purity Stone ×N" (`run-result-purity`) when earned.

## Words (FR-017)

"Upgrade" appears only for +levels; "Enhance"/"Enhancement" only for stones and options. A unit test scans the Blacksmith components' rendered text in both modes for the wrong word in the wrong mode.
