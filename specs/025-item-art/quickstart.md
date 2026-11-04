# Quickstart: validating feature 025 (item art)

## Prerequisites

- The five hero packs already used by the hero build, plus the three new CraftPix packs (50 RPG
  Jewelry Icons, RPG Gems Icons Pack, Scroll RPG Icons), unzipped in `~/Downloads`; the source
  table in `scripts/item-art/config.ts` holds the user's picks (research R5).
- `npm install` done; Postgres for the dev server as usual (README).

## 1. Build the art (by hand)

```bash
HERO_PACKS_DIR=~/Downloads npm run item-art:build -- --preview
```

Expected: a size report with the lobby total ≤ 600 KB and the run total ≤ 150 KB, "wrote 52 icons and the loot atlas", and the path of a contact sheet. Open the sheet: 36 armor-like pictures (each look's
helmet with the hero's face, except the closed Templar visor, armor with both arms, the pair of
gloves side by side, the pair of legs), 3 weapons, 6 jewelry, 2 stones, 4 scroll ranks that can
be told apart, 1 fallback.

## 2. Automated checks

```bash
npm run lint && npm run build && npm test
```

```bash
npm run verify:server
```

Covers (among others): the art key rules and SC-002 (every armor-like base and rarity uses the
look the hero shows), the build config against the client keys, the asset budgets on the committed
files, the aura and label colours, `scrollRankOfDrop` equal to the old pickup roll, the chest
material spill and its snapshot round trip, the mouse-only click rule and the drop picking, the tooltip system's
open, follow and close rules, the tooltip component, and the lobby tiles. `verify:server` proves
the server still passes with the touched `src/data` files (no server code changes).

```bash
npm run test:e2e:ci
```

With the E2E server running as in README.md#e2e-tests.

## 3. Lobby (US1)

Use the admin panel (feature 024) to grant one item of every base at common, rare and epic, and
some of every material. Open the inventory, the equip picker and a material tooltip.

- Every tile shows a picture; the rare and the epic copy of a base differ; the Vest of Dexterity
  is leather, not grey plate; the rings and amulets each have their own picture; weapons look as
  before; stones and scrolls show pictures, the four ranks distinguishable.
- Equip a rare Plate Helm on the Warrior: the helm on the hero is the helm in the tile.

## 4. Run (US2)

Start a dev run (`npm run dev`), open the dev controls.

- Spawn gear drops (several kills or the dev loot buttons), stones, Purity Stones and scrolls. Each
  shows its picture at about half the hero's height, floats gently, and has a thin steady outline:
  none for common items and Low scrolls, green, blue, purple, orange by rarity, light blue for the
  stone, lilac for Purity.
- Pick up a scroll: the result screen and the inventory show the rank the ground picture showed.
- Spawn a chest and open it: its items, stones and scroll fly out, then come to the hero; the
  result counts each material once.
- Reload the page during a run with drops (and a chest spill in the air) on the ground and resume:
  the same pictures, auras and scroll ranks come back; nothing is granted twice.

## 5. Tooltip (US3), on a computer

- Click a drop: a label with its name in its aura colour appears above it; the run keeps going.
- Click another drop: the label moves to it. Click empty ground: it closes.
- Walk (keyboard) into a labelled drop: the label closes as it is picked up.
- Pause, or reach a level-up, with a label open: it closes.
- As the Mage, start the Void Blink and click a drop: the Blink aims there, no label.
- On a phone-sized touch screen: touch and drag over drops; no label ever opens and the hero moves
  as today.

## 6. iPhone 11 (SC-008, the user's check)

Play a normal round with about 10 drops on screen: the frame rate is at most about 10 fps below
the build before this feature (the dev performance overlay); fewer drops: no visible change.
