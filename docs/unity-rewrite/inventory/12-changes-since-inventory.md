# 12 — Changes since the inventory

## Overview

This file is the delta log of `docs/unity-rewrite/architecture.md` section 10.5. The inventory (files 01 to 11) describes the browser game as of `5d6c15c` (2026-11-10). Every browser feature merged after that commit adds one entry here, written at its final gate. Each entry says what changed, which area files it affects, and whether the rules pack changed.

At each Unity milestone boundary, the entries that touch areas Unity has already built become a catch-up feature. Entries for areas not built yet are part of what those areas' features port.

Entry numbers in the form "06 #6" point to the Oddities list of that area file.

## Entries

### 033 Run end and run screens

Affects: 01-run-loop, 06-in-run-ui, 08-server-contract, 09-state-persistence.

- 01 O1 and 09 #4: both Surrender buttons report `surrender`, and the server treats a surrender exactly like a death (best stage time, rewards, items, a `run_end` ledger row; `run_surrender` is no longer written). Only the result badge differs.
- 08 (server contract): behaviour 76 and formula 34 no longer hold as written. The best stage time is "not on surrender", `bestStageTimeMs = surrender ? old : max(old, stageTimeMs)` and the `!surrender` ledger condition are gone: a surrender follows the death rules. The lines in `08-server-contract.md` are corrected.
- 06 #1: the result badge and title come from the server's outcome, with `⏳ SAVING` while saving and `🏳 SURRENDERED` for a surrender.
- 06 #2: the run screens (pause menu with its Surrender question, level-up, skill chest, "connection lost") close at any run end.
- 06 #3: the joystick works only in an unpaused run, not in the lobby or on pause screens.
- 06 #4: keyboard and joystick input are summed and clamped; opposite keys cancel.
- Bridge: `run:ended` carries `outcome` ("victory", "death" or "surrender") in place of `victory`, and there is a new `run:joystick-enabled { enabled }` event (a level, sent on every change and possibly twice).
- Rules pack: unchanged.

### 032 Small screen fixes

Affects: 06-in-run-ui, 07-meta-ui.

- 06 #6: the special skill's cooldown sweep starts at 12 o'clock and runs clockwise.
- 06 #7: the chest's Megas flash plays after the chest screen closes; queued flashes play in turn.
- 06 #16: Restart shows a busy state; Surrender asks once, and Escape closes that question instead of resuming. The outcome changed in feature 033.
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
