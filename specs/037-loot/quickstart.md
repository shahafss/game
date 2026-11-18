# Quickstart: Loot (feature 037)

## Prerequisites

- Server running locally with Postgres and `DEV_TOOLS=1`; client `npm run dev`.
- Item art rebuilt once: `HERO_PACKS_DIR=~/Downloads npm run item-art:build` (needs both CraftPix packs in Downloads).

## Automated checks

- `npm run lint && npm run build && npm test`
- `npm run verify:server` (server tests cover piece claims, refusals, repeats, the time pin, the new claim key)
- `npm run test:e2e:ci` (`run-loot`, `run-end-flow`, `connection`, `multi-device`: chest pieces counted on pickup, lost at death, kept across a reload)

## Manual checks (dev run)

1. **Chest loot on pickup (US1, US2)**: start a dev run, spawn a boss chest (dev panel, "Spawn chest"), walk onto it, then walk away
   within a second (pieces rest 1 s, then the 80 px pickup radius pulls them). Pause: the loot list, gold and diamonds
   are unchanged. Gear, stones/scrolls, a gold pile and a pink diamond lie around it. Click the pile with the mouse:
   "Gold ×N". Walk to the gold pile only, pause: gold rose by the chest's gold (with the gold bonus).
2. **Death loses unpicked loot (FR-004)**: open another chest, walk away, pick up one piece, die (dev kill). The
   result screen and the inventory show exactly the picked piece from that chest.
3. **Reload (FR-006)**: open a chest, pick up one piece, reload, resume. The other pieces are back on the ground; the
   picked one is in the Resume dialog's list and not on the ground; picking the rest up counts each once.
4. **Victory (FR-005)**: kill the last boss with chest pieces on the ground: all are pulled in and the result lists
   them.
5. **Full ground (US3)**: fill the ground with 60 drops (dev loot spawns), kill enemies until one rolls a drop, and open
   a chest: pickup lines appear ("+ Plate Helm +3" in its rarity colour, "+ 184 Gold"), at most 4, fading in about 2 s; the pause list and
   the inventory after the run include them; no claim is refused.
6. **No change when not full (SC-006)**: a normal run shows no pickup lines.

7. **Kill coins (US4)**: kill grunts: about every tenth gold-giving kill drops a small coin pile where the enemy died.
   The gold counter does not move at the kill; the pile rests 1 s, flies to the hero, and the counter rises by its
   amount on arrival. A boss drops a pile with its gold. Die with a coin still flying: the result's kill gold leaves it
   out. Win: every coin is counted. Reload with a coin flying: the resumed gold already includes it. On a phone, a
   crowded fight keeps its frame rate (SC-008).
