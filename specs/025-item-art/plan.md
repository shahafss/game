# Implementation Plan: Real Item Art in the Inventory and on the Ground

**Branch**: none yet (the user creates it; `.specify/feature.json` points to `specs/025-item-art`) | **Date**: 2026-11-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/025-item-art/spec.md`

## Summary

Every picture gets one **art key** (research R1): `<look>-<slot>` for the 36 armor-like icons
(`knight2-helmet`), the base id for the 3 weapons and 6 rings and amulets, the material id for the
2 stones and 4 scroll ranks, and `fallback`. A pure shared module `src/itemArt/` maps an item
(base, rarity) or a material to its key, using feature 017's look mapping, so an armor-like icon is
by construction the look the hero shows at that rarity, and gives each ground drop its aura colour
and label.

A new hand-run build `scripts/item-art/` composes the armor-like icons from the full-resolution
hero part PNGs, posed by the committed hero rigs (Idle frame 0, `composePart`): armor = body and
both arms, helmet = head with the theme hero's face (hidden under the closed visor), gloves = the
two hands side by side, boots = the two legs. It adds the weapon PNGs, the jewelry, gem and scroll
pack pictures (the user's picks, research R5) and a drawn fallback, and writes 52 lobby icons
(128 px WebP, ≤ 600 KB) and one run loot atlas (56 px cells for a 28 px drop, ≤ 150 KB).

In the run, each pooled `GearDrop` shows its atlas frame at 28 game px, keeps its 5 px bob, and
has one Phaser 4 Glow filter made once and set per spawn (colour, on/off; no pulse). A scroll's
rank is computed at spawn with the exact pickup formula (`scrollRankOfDrop`), so the claim and the
server are unchanged. Boss and mini-boss chests also spill their stones and scroll as visual-only
`chestSpill` drops that report nothing on pickup (the chest report still grants them once), saved
in the resume snapshot as a new `spilledMaterial` entry. A new `GroundTooltipSystem` turns a mouse
click (never a touch: on phones a touch is only movement) into a pick of the nearest drop within 18 px and tells Vue through three new
bridge events; a new `GroundTooltip` component draws the name in the aura colour, follows the drop
and stays on screen; pickups, pauses, level-ups, the run's end and a click on empty ground close it.

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict), Node 22 (the build uses Node's type stripping)

**Primary Dependencies**: Vue 3 (TSX) + `@emotion/css`; Phaser 4.0.0 (WebGL, Glow filter); Vite
(`import.meta.glob`); `sharp` (build only, already a dev dependency). No new dependency.

**Storage**: none on the server. Committed build output in `src/assets/items/`; the local resume
snapshot (`MidRunSnapshot.loot`) gets one new entry type (no migration, data may be wiped).

**Testing**: Vitest (happy-dom) for the pure rules, the build's pure parts and config, the asset
budgets, the systems with Phaser mocks, and the components; Cypress (390×844) for the lobby
pictures and the ground tooltip (mouse).

**Target Platform**: mobile-first web client (portrait phone, iPhone 11 as the reference), desktop
browsers.

**Project Type**: web game (client; the server project is untouched).

**Performance Goals**: normal play (about 10 drops on screen) at the same frame rate on the
iPhone 11 as before (FR-025, SC-008); no allocation per frame in the drop and tooltip updates
(Constitution V).

**Constraints**: run loot art ≤ 150 KB, lobby pictures ≤ 600 KB (FR-024); rewards, claims, drop
rules and the server unchanged (FR-012, FR-016, SC-009); tooltip only through the bridge (FR-023);
the live Glow filter with no fallback (user's choice).

**Scale/Scope**: 52 pictures; client: 1 new shared module (`src/itemArt/`, 2 files), 1 new type
file, 1 new config file, 1 new Phaser system, 1 pure pick helper, 1 new Vue component; edits to
`GearDrop`, `GearDropSystem`, `BossDirector`, `RunScene`, the snapshot builder and hydrator,
`events.ts`, `save.ts`, `materialDrops.rules.ts`, `materials.config.ts`, `tokens.ts`,
`src/assets/items/index.ts`, `src/heroArt/assets.ts`, `looks.ts` (one export), `ItemTile`,
`PaperDollView`, `MaterialTile`, `MaterialTooltip`, `Battlefield`, `SpecialSkillSystem` (two read-only fields), ESLint and
the boundary guard. Build: 1 new script folder (4–5 files) and an npm script. Docs: `SOURCES.md`, the step 9 line
of `docs/vision.md`.

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I Bridge-only | The tooltip crosses only through three new `run:ground-tooltip-*` events declared in `BridgeEventMap`. `src/itemArt/` is shared and pure, with the same ESLint and boundary-guard block as `src/heroArt/` (T003). `src/data` additions (`scrollRankOfDrop`, one config file) stay pure (no styles, no Phaser) and reach the server through `sync-shared.mjs` unused. | ✅ |
| II Server-owned state | No change to what the server grants. The scroll rank shown is computed with the server's own formula and the claim is unchanged; chest materials are still granted by the chest claim, and their spilled drops report nothing. The new snapshot entry is resume data only (local storage holds what is needed to resume). | ✅ |
| III Test-first | Every task starts with a failing test (rules, build parts, config cross-checks, budgets on committed files, drop system with mocks, chest spill and snapshot round trip, click rule, tooltip system, components, E2E). Tests that encode the emoji icons or the gem textures are updated in the task that changes them, with the reason. Tasks touching `src/data` also run `npm run verify:server`. | ✅ |
| IV Style | TSX `defineComponent`, no directives, emotion objects at the bottom, `rem` except the dynamic `translate3d` position (allowed inline), no `any`, `import type`. | ✅ |
| V Mobile/perf | The drop update and the tooltip follow are allocation-free (one reused payload, scratch points, one filter per pooled drop made at construction). Off-screen drops are hidden so their Glow never runs (R7). The label moves with `translate3d`; the art keys are computed at spawn or in `computed`, never per frame or in a render body. Every `bridge.on` and Phaser input handler has its cleanup. | ✅ |
| VI Simplicity | No new dependency. Reuses the hero build's atlas packer, raw reader, WebP settings and `composePart`; the drop pool, the chest spill path and the snapshot iterators. Dead code is removed: `ITEM_IMAGES`, `dex_vest.png`, the SVG item icons, the gem/stone textures and tints, the emoji `icon` field. | ✅ |
| VII Security | No secrets, accounts or server endpoints. The packs stay outside the repository (licence: no sharing of source files). | ✅ |
| VIII Fair economy | Nothing is sold or converted; rewards and the ledger are unchanged (SC-009). | ✅ |
| IX Portable run logic | The one new rule that touches gameplay data, the scroll rank at spawn, is a pure function in `src/data/` equal to the server's draw; the run seed stays the only randomness. Click picking is presentation, kept as a pure helper anyway. | ✅ |

Post-design re-check: unchanged, all ✅. No Complexity Tracking entry.

## Decisions the plan settles (research)

| Topic | Decision | Research |
|---|---|---|
| Icon identity | One art key per picture, 52 in all | R1 |
| Armor-like icons | Hero parts posed by the theme hero's Idle frame 0 via `composePart`; armor = Body + both arms; helmet = Head + the hero's Face_01 (none under `knight3`); gloves = both hands side by side (15 % overlap); boots = both legs in rig pose | R2 |
| Lobby format | 52 WebP files, 128 × 128, `import.meta.glob`; ≈ 260–420 KB of 600 | R3 |
| Run atlas | One atlas, 56 px cells with no padding (2× of 28 game px), drawn at 0.5 scale; ≈ 50–90 KB of 150 | R4 |
| Jewelry, gems, scrolls | The user's picks: rings 6/10/11, amulets 21/27/32 (catalog order), stones 16 (Enhancement) and 27 (Purity), one scroll (10) tinted per rank | R5, R6 |
| Aura | One Glow filter per pooled drop, made once; `color` and `active` set at spawn; distance 4 × scale 4 = 16 texture px = 8 game px (tuned in the T025 play-test; first 0.75 = 1.5 game px); no tween; off-screen drops hidden | R7 |
| Scroll rank | `scrollRankOfDrop(seed, index, stage)` at spawn = the pickup and server formula | R8 |
| Chest materials | Visual-only `chestSpill` drops spawned before the chest report, reporting nothing; new `spilledMaterial` snapshot entry | R9 |
| Input | Mouse clicks only (`pointerdown`, `!pointer.wasTouch`, left button); touches never open a tooltip and the joystick is unchanged; a Void Blink aim is never a tooltip click | R10 |
| Hit area | Nearest drop centre within 18 px; ties → the one drawn on top; flying spills and culled drops not clickable | R11 |
| Tooltip | Vue label driven by `run:ground-tooltip-opened/moved/closed` (`moved` from the scene's `render` event, after the camera follow); 22 px above the drop, clamped, flips below at the top; closes on pickup/re-use (checked on both update paths), the drop going off screen, empty click, any pause reason, end, death, teardown | R12 |
| Fallback | One drawn `fallback` picture in both outputs; old SVG fallbacks removed | R13 |
| Places with pictures | Inventory tiles, paper-doll slots, equip picker, material tile and tooltip; run results (text + emoji) and admin lists (text) unchanged (user, 2026-11-04) | R14 |

## Project Structure

### Documentation (this feature)

```text
specs/025-item-art/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R16
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── item-art-module.md
│   ├── build-script.md
│   └── bridge-events.md
├── checklists/
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
scripts/item-art/                 # NEW: hand-run build (never in CI)
├── build.ts                      # reads packs + committed rigs, writes icons and atlas
├── config.ts                     # art key list, ARMOR_ICONS, sources, sizes, budgets, input check
├── layout.ts                     # pure: iconLayout(), gloves side-by-side rule
└── fit.ts                        # pure: fitBox()

scripts/stage-art/inlineLimit.ts  # EDIT (T011, from the T008–T010 review): Vite's inline rule also
                                  # keeps src/assets/items/icons/*.webp as files (28 icons were
                                  # inlined as base64, ~108 KB in the main bundle); test in
                                  # tests/unit/stageArt/inlineLimit.spec.ts

src/itemArt/                      # NEW: shared pure module (Phaser + Vue)
├── art.ts                        # ITEM_ART_KEYS, ICON_RIG_SLOTS, itemArtKey, materialArtKey
└── aura.ts                       # groundArtKey, auraColorOf(+Number), groundLabelColor/Name

src/types/itemArt.ts              # NEW: ItemArtKey, ArmorLikeSlot, GroundDropArt
src/types/events.ts               # + run:ground-tooltip-opened / -moved / -closed
src/types/save.ts                 # + SpilledMaterialLootSnapshot in LootSnapshot
src/data/groundLoot.config.ts     # NEW: sizes, aura, click and tooltip constants
src/data/materialDrops.rules.ts   # + scrollRankOfDrop
src/data/materials.config.ts      # − icon emoji field
src/styles/tokens.ts              # + materialPalette
src/heroArt/looks.ts              # export LOOKS_WITHOUT_FACE (read by tests and the layout check)
src/heroArt/assets.ts             # weapons from WEAPON_IMAGES

src/assets/items/
├── index.ts                      # ITEM_ICON_URLS, itemIconUrl, LOOT_ATLAS_URLS, WEAPON_IMAGES
├── SOURCES.md                    # NEW, by hand (FR-009)
├── icons/*.webp                  # NEW, 52 build outputs
├── loot-atlas.webp|json          # NEW, build outputs
├── dex_sword.png, dex_bow.png, dex_staff.png   # unchanged (held weapons)
└── dex_vest.png                  # DELETED

src/game/entities/GearDrop.ts     # picture, scale, Glow, material, art, spawnSerial
src/game/systems/GearDropSystem.ts# rank at spawn, material spills, culling, iterators, collect rules
src/game/systems/BossDirector.ts  # spill chest materials before the report
src/game/systems/GroundTooltipSystem.ts  # NEW: mouse click → pick → bridge events, follow, close
src/game/systems/SpecialSkillSystem.ts   # + isAimingBlink, blinkAimDownTime (a Blink aim opens no tooltip)
src/game/util/groundPick.ts       # NEW, pure: pickGroundDrop
src/game/util/buildHeartbeatSnapshot.ts  # + spilledMaterial entries
src/game/util/hydrateRunLoot.ts   # + spilledMaterial restore
src/game/scenes/RunScene.ts       # preload atlas, wire spill option, tooltip system, close on pause/end

src/components/game/GroundTooltip.tsx    # NEW: the name label
src/components/game/Battlefield.tsx      # mounts GroundTooltip
src/components/meta/ItemTile.tsx         # new pictures + fallback
src/components/meta/PaperDollView.tsx    # equip picker pictures
src/components/meta/MaterialTile.tsx     # picture instead of emoji, materialPalette
src/components/meta/MaterialTooltip.tsx  # picture instead of emoji, materialPalette
src/components/icons/items/       # DELETED (SVG fallbacks, R13)

eslint.config.js, tests/unit/ci/boundaryGuard.spec.ts   # src/itemArt boundary block
package.json                      # + "item-art:build"

tests/unit/itemArt/               # NEW: art, aura, build config, layout, fit, assets budget
tests/unit/...                    # updated: GearDropSystem, BossDirector, snapshot, hydrate, tiles
cypress/e2e/                      # lobby pictures, ground tooltip (mouse)
```

**Structure Decision**: the existing single client project. Shared pure code follows the
`src/heroArt/` pattern (`src/itemArt/`), the build follows `scripts/hero-art/`, Phaser behaviour
lives in a focused system (`GroundTooltipSystem`), constants in `src/data/`.

## Phasing (for tasks.md)

1. **Setup**: types, configs, shared module skeleton rules, boundary block, npm script.
2. **Foundational (blocks all stories)**: the art key rules (SC-002), the build and its pure parts,
   the user's picture picks (recorded in T005), the first build run and the committed assets with
   their budget test, `SOURCES.md`, the asset URL module.
3. **US1 (P1) lobby**: tiles, equip picker, material tile and tooltip; dead-code removal.
4. **US2 (P1) ground loot**: aura rules, atlas loading, `GearDrop` picture/scale/glow, scroll rank
   at spawn, culling, chest material spill and snapshot, dev drops.
5. **US3 (P2) tooltip**: mouse-only click and picking, `GroundTooltipSystem`, bridge events,
   `GroundTooltip`.
6. **Polish**: E2E, verification gates, the user's play-test (aura thickness by eye, iPhone 11
   frame rate).

## User decisions at the Phase B gate (2026-11-04)

1. Jewelry: rings 6.png, 10.png, 11.png and amulets 21.png, 27.png, 32.png of the jewelry pack
   (mapped in catalog order: Dexterity, Might, Reach; Dexterity, Vitality, Fury).
2. Stones: Enhancement Stone 16.png, Purity Stone 27.png of the gems pack.
3. Scrolls: one picture (`PNG/shadow/10.png` of the scroll pack) tinted per rank.
4. No pictures in the run results or the admin panel.
5. Frame rate: with about 10 drops on screen (rare) up to about 10 fps less is fine; measured in
   the play-test, the live glow stays.
6. A click while the Void Blink is aiming opens no tooltip.
7. No ground tooltips on touch screens: on a computer the mouse opens them, on a phone a touch is
   only movement (spec US3, FR-017–FR-019, SC-005 updated).

## Complexity Tracking

No violations.
