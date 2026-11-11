# Contract: UI test hooks (feature 031)

## New

| Hook | Where | Meaning |
|---|---|---|
| `data-testid="item-class-lock"` | `ItemTooltip` (inventory tooltip on Character and Blacksmith) | The red "Can be equipped by <Hero> only" line, rendered **instead of** the Equip button |
| `data-testid="picker-empty-class"` | `SlotPickerModal` in `PaperDollView` | Empty state "No <plural> this hero can wear." when the slot has items but none fit the shown hero |
| `data-testid="hud-mega-flash"` | `HudLayer` | The Mega screen flash overlay (kept by US5; hook added so its test can find it) |

## Unchanged and still used

| Hook | Meaning |
|---|---|
| `data-testid="item-theme"` | Class line in `ItemTooltip` / `ItemCard`; now also for weapons ("Sword · Warrior weapon") |
| Equip / "✓ Unequip" button in `ItemTooltip` | Shown when the shown hero can equip the item, or already wears it |
| `data-testid="picker-item-icon"` | One per listed picker row |

## Removed (assertions on them must go)

| Hook | Was |
|---|---|
| `data-testid="class-match"` | ★ own-class marker on tiles, paper doll slots and picker rows |
| `data-testid="class-set-row"` | "Plate Set N/5" line under the paper doll |
| any hook inside `ClassSetLineRow` (set chart) | set bonus chart |
| `data-testid="hud-skill-pip"` and the "DEV STATS" text in the HUD | Skill Bar pips and the DEV STATS panel (US5) |
