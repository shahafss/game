# Contract: UI changes (feature 014)

Mobile first (390 × 844), touch targets ≥ 2.75 rem, emotion object styles.

## Item options (ItemCard, ItemTooltip, EnhanceAnvil, UpgradeAnvil dismantle confirm)

- Two groups, drop options first:
  - "Drop options" heading, ◆ mark, `data-testid="item-drop-options"`
  - stone options as today, ✧ mark, `data-testid="item-options"`
- `ItemTile`: the option badge counts both groups (`aria-label="N options"`) and shows ◆ when the item has drop options (`data-testid="tile-drop-options"`).

## Enhance view

- The selected item's two groups, labelled.
- "Possible options": kinds that are already drop options on the item are greyed out (`data-excluded="true"`), with the line "Drop options stay; a stone never rolls an option the item already has."
- Info line under the 65/27/8% chances: "Boss chest gear has a 3% chance to come with 1–3 drop options." (`data-testid="drop-option-chance"`)
- An item with only drop options can be enhanced (button enabled); Reset is disabled ("This item has no stone options").
- Reset confirmation lists only the stone options and adds "Drop options are kept."

## Dismantle confirmation

Lists both groups (`dismantle-confirm-drop-options`, `dismantle-confirm-options`). An item with only drop options also asks for confirmation.

## Skills screen (SkillTreeView)

- Header: the selected hero's unspent points, "N points" (`data-testid="hero-passive-points"`).
- Canvas 300 × ~760, scrolls vertically inside the view: root, 3 branch columns, 6 specialization columns; branch and specialization names above their columns.
- Each node: icon button with "rank/max" under it (`data-rank`, `data-max-rank`). States: maxed, can rank up, waiting for parent, fork-locked (greyed + lock, tooltip "Locked: you chose <sibling branch>"), not enough points.
- Tapping a node shows its per-rank effect, its total at the current rank and a "+1 rank" button.
- The first rank of a fork's child asks for confirmation: "Choosing <branch> locks <other branch(es)> for this hero. There is no reset."

## Stage card

Under the existing material line, one row per hero (`data-testid="stage-hero-xp-<heroId>"`): hero name, a ✓ when that hero has cleared the stage, and "XP N%".

## Run result modal

- XP line: "+640 XP" and, when the factor is below 1, "(56%)".
- When levels were gained: "Level 6 → 8 · +2 passive points".

## Lobby / character

Anything that showed the shared `passivePoints` now shows the selected hero's `heroProgression[hero].passivePoints`.
