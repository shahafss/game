# 12 — Changes since the inventory

## Overview

This file is the delta log of `docs/unity-rewrite/architecture.md` section 10.5. The inventory (files 01 to 11) describes the browser game as of `5d6c15c` (2026-11-10). Every browser feature merged after that commit adds one entry here, written at its final gate. Each entry says what changed, which area files it affects, and whether the rules pack changed.

At each Unity milestone boundary, the entries that touch areas Unity has already built become a catch-up feature. Entries for areas not built yet are part of what those areas' features port.

Entry numbers in the form "06 #6" point to the Oddities list of that area file.

## Entries

### 032 Small screen fixes

Affects: 06-in-run-ui, 07-meta-ui.

- 06 #6: the special skill's cooldown sweep starts at 12 o'clock and runs clockwise.
- 06 #7: the chest's Megas flash plays after the chest screen closes; queued flashes play in turn.
- 06 #16: Restart shows a busy state; Surrender asks once, and Escape closes that question instead of resuming. The outcome is unchanged until feature 033.
- 07 #6: one currency bar on the Blacksmith tab.
- 07 #8: upgrade and enhancement notices are shown above the anvil buttons. The "Cannot Upgrade" and "Dismantle Failed" pop-ups and the Enhance red line no longer repeat a text the notice shows.
- 07 #10: jewelry glow in the picker.
- 07 #13: the "Max level" header.
- 07 #16: the Frontier chip shows as active.
- 07 #17: scroll odds use the last stage shown in the Home carousel.
- 07 #19: the Resume dialog's buttons show a busy state.
- 07 Blacksmith layout below 54rem: the page scrolls, the inventory is frameless at the Character tab's tile size, and the item grid's 312 px box is the only inner scroller (not an oddity).
- Kept: 06 #12 (no button while results save).
- Rules pack: unchanged.
