# UI contract: inventory tabs, material tiles and anvils (feature 012)

Phone viewport 390×844 first. Emotion object styles, `rem`, TSX `defineComponent`. Test ids are the hooks the unit and E2E tests use.

## `InventoryGrid` (Character screen and Blacksmith)

- The filter row (All / Weapon / Armor / Jewelry) is replaced by a two-button tab row:
  - `data-testid="inventory-tab-gear"` "Gear" (default, `aria-pressed="true"` when active)
  - `data-testid="inventory-tab-materials"` "Materials"
- **Gear tab**: every gear item, amulets and rings included; the sort select (power, level) shows here only. Equip, selection, In-Use badges, Blacksmith dimming (Enhance mode) work as before.
- **Materials tab**: `data-testid="inventory-materials"`, `MaterialTile`s from `toMaterialStacks(state.materials)` in fixed order (Low, Medium, High, Highest scroll, Enhancement Stone, Purity Stone). Empty: `data-testid="inventory-materials-empty"` "No materials yet. Scrolls and stones drop in runs."
- A material tile never emits `select` or `equip`; in the Blacksmith it never becomes the anvil's item (FR-010).

## `MaterialTile` (new)

- Same size and frame as `ItemTile`. `data-testid="material-tile"`, `data-material="<MaterialId>"`, `data-count="<1..5>"`.
- Shows the material's icon, short name ("Low", "Medium", "High", "Highest" under a scroll icon; "Stone", "Purity" for stones) and a count badge `×N`.
- Scroll border/text colour by rank: Low = common palette, Medium = rare, High = epic, Highest = legendary. Stones keep 011's stone colours.
- Tap → opens `MaterialTooltip` for that stack.

## `MaterialTooltip` (new)

`data-testid="material-tooltip"`. Contents:

| Line | Example |
|---|---|
| Name (+ rank) | "Medium Upgrade Scroll" |
| Count | "×2 in this stack · 7 owned" |
| Use | "Used for: upgrading rare items (1 per attempt at +1–5, 2 at +6–10, 3 at +11–15)" / Enhancement Stone: "Used for: giving gear 1–3 random options" / Purity Stone: "Used for: removing an item's options" |
| Sources | "Drops from: any enemy (rare) and boss chests; more on later stages, less far below your best stage" / stones: the same sources line without ranks |
| Rank odds (scrolls only) | `data-testid="material-rank-odds"`: "On <stage name>: Low 77% · Medium 14% · High 6.5% · Highest 2.2%" for the stage selected in the lobby (`state.selectedStage`), from `scrollRankOdds` (FR-005b); whole percent at 10% and above, one decimal below 10% |

One button, "Close". No Equip (FR-011). Closes on backdrop tap.

## `StageCard`

- When `materialFactor(stageNumberOf(stage.id), highestUnlockedStageNumber(state.unlockedStages)) < 1` for an unlocked stage: `data-testid="stage-material-factor"` "Material drops 75%" (rounded to whole percent; 56%, 42%, …, 10%). Nothing is shown at 100% or on locked stages (FR-005c).

## `CurrencyBar`

Gold and diamonds only; `data-testid="currency-rare-scrolls"` is removed (FR-012).

## `UpgradeAnvil`

- Cost chip `data-testid="anvil-cost-scrolls"`, always shown for an item below +15: "<Rank> scroll × N" (N = 1/2/3), with `data-testid="anvil-scroll-owned"` "You have K" (K = the player's count of that rank).
- Short: the attempt button is disabled and the reason names the rank: "Needs 1 more Medium scroll" / "Needs a Highest scroll" (US1 AC3).
- Odds (success, level drop) as in 010, shown before the button (FR-004).

## `EnhanceAnvil`

Text and test ids unchanged; counts read from `state.materials.enhancement_stone` / `purity_stone`.

## `RunResultModal`

Loot lists one line per scroll rank earned, in rank order ("Low scroll ×2", "Highest scroll ×1", `data-testid="result-scroll-<rank>"`), then "Enhancement Stone ×N" and "Purity Stone ×N" as in 011 (FR-007).

## Blacksmith dev button (development builds only)

The existing grant button grants 5 of each scroll rank and 2 of each stone.
