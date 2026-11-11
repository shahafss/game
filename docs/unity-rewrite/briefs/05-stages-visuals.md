# Brief 05: Stages and visuals

Source: `docs/unity-rewrite/inventory/05-stages-visuals.md` (section letters refer to it).

## Systems and how they connect

**Pure rules and data.** The server gets copies through sync-shared, but enforces only stage unlocks.
- *Stages* (A): 50 stages from 5 themes. Stage n uses look `(n−1) % 5` and tier `floor((n−1)/5)`, lasts 15 min, and has bosses at 1/3, 2/3 and the end.
- *Look resolution* (B): stage → look, tier and art. 10 tiers are lerped per look (tint, vignette alpha). The cold boot uses a fallback look with no art.
- *Prop and obstacle layouts* (F, G): seeded grid placement. Both need frame sizes from the built props atlas.
- *Obstacle collision* (I): rounded rectangles on a static grid, with push-out, swept move and drop-point resolution. **This is gameplay:** the hero, enemies, all drop systems, chests and the Void Blink landing use it. Projectiles ignore obstacles.
- *Hero look mapping* (L): which of 12 art characters fills each of the 9 rig slots.
- *Rig maths* (M): shared by the run, the lobby and the bake script.
- *Item art keys and aura colours* (T), and the card-sheet layout (U).

**Drawing (Phaser, RunScene).**
- `StageLookSystem` builds everything in its constructor: ground and edge → torches → obstacle layout → props → obstacles → particles → vignette. It exposes the collision field, the arena link and the camera margin.
- `ArenaSystem` closes and opens obstacles inside the boss arena. They stop blocking and fade out; when they come back, loot is pushed out of them.
- `Player` → `HeroRig`, `WeaponSwing`, `HeroItemGlow`, and the aura sprite.
- Effect pools (R): beam, halo, blood, fire slash and arrow, called by attack strategies. Skill art (S): see brief 02.
- `HitEffects` (V) is gameplay (lifesteal and freeze), not visuals.

**Lobby (Vue canvas 2D, outside Phaser)** (Q):
- One loader fetches the lobby atlas, parts, rigs and weapon PNGs once.
- The same rig maths draws with fractional-frame blending and canvas-blur glow rings.
- The Character screen animates at 0.75× with a random blink. The carousel shows still Idle frames.

## Hero rig

- **Source and bake:** CraftPix chibi packs authored in Spriter (`.scml`, bones and sprite parts). An offline bake samples them at 15 fps into one `HeroRigFile` v3 JSON per hero.
- **Rig file:** 9 fixed slots: Body, Head, Face, both arms, both hands, both legs. Per clip, flat per-frame × slot arrays hold x, y, angle, scale, alpha and **draw order** (−1 = hidden), plus a face index per frame. The file also has the anchor and bounds.
- **Clips:**
  - Every hero: Idle, IdleBlinking (lobby only), Walk, Run (unused), and Died (500 ms, played once).
  - Warrior adds JumpStart and JumpLoop; archer adds Throwing; mage has none.
- **Parts:** `parts.json` gives the placement (offset, angle, scale, top-left pivot) for each of the 12 characters and 9 slots. 87 frames are packed twice: a 512² run atlas and a 2048² lobby atlas. Source canvases go up to 600²; the hero draws about 48 px tall in the run.
- **Composition at runtime:**
  - Compose each bone with its slot's placement, then stable-sort the slots by the baked order.
  - An armor-glow copy (Body and both arms) is inserted before Head/Face, and the weapon sprite is always last.
  - Facing mirrors the parts container; the physics container never flips.
- **Gear changes parts:**
  - Helmet, armor (Body and arms), gloves and boots each pick a character: plate→knight, leather→archer, cloth→shaman, with the rank from rarity.
  - Empty slots use per-hero base or bare characters.
  - The face is always the hero's own, and is hidden under the knight3 visor.
- **Held weapon:** a separate 256² PNG on the Right_Hand bone. The arm and hand hold a "still pose" relative to Body. The beam and arrow start points are read back for attacks.
- **Heroes differ only in:** the base, bare and face characters, the skill clips, and the weapon. The warrior and mage share one skeleton.

## Data shapes and sizes

- **Stage record:** {id, number, name, description, lengthMs, lookId}. It can be generated or baked.
- **Look record:**
  - Tints and edge width.
  - Weighted prop pieces (9–14) and obstacle pieces (9–12), each obstacle with a rounded-rect shape. **Piece order matters.**
  - 50 props and 32 obstacles; spawn-clear radius.
  - Particle kind, count and colour; vignette and shadow colours.
  - Torches (crypt only).
- **Stage art per look:** a 128² ground tile, a 64 px edge strip and a small props atlas (≤ 512 px, 19–34 frames).
- **Other atlases:**

  | Atlas | Size | Frames |
  |---|---|---|
  | Effects | 1024×2048 | 69 |
  | Skills | 2048×1024 | 94 |
  | Loot | 512² | 52 at 56 px |
  | Lobby icons | 128² each | 52 |
  | Card sheet | 920×392 | 21 |

- **Budgets** (WebP plus gzipped JSON):

  | Output | Budget | Use |
  |---|---|---|
  | Hero | 1 MB | 40% |
  | Effects | 512 KB | **97%** |
  | Skills | 512 KB | 83% |
  | Each look | 512 KB | about 5% |

  This area's art totals about 2 MB.

## Art build pipeline

The scripts run offline, by hand, on Node with `sharp`. The raw packs live outside the repo, in folders set by environment variables.

- `hero-art:build`: `.scml` → rigs, parts, and the run and lobby atlases. It has its own Spriter parser and sampler.
- `item-art:build`: armor icons posed from hero parts; weapons from the `dex_*.png` files; other icons from packs. Outputs are 128 px lobby WebPs and the 56 px loot atlas.
- `effect-art:build` and `skill-art:build`: resize and trim. The skills build also does checkerboard cut-out, hue shift, masks and glow.
- `stage-art:build`: ground, edge strips and the props atlas.
- `card-art:build`: one extruded sheet.

All of them use a shelf packer onto one power-of-two page of at most 2048, Phaser JSON-hash output, and write nothing when over budget.

**Made at runtime (procedural):** vignette, obstacle shadow, particle dot and leaf, `glow_mask` (aura), lightning halo, and the fallback stone tile.

## Draw order

From back to front:

| Depth | Layer |
|---|---|
| −100 | ground |
| −90 | props |
| −80 | edge |
| −78 | torches |
| −75 | shadows |
| −70 | obstacles |
| 4 | drops |
| 6 | enemies |
| 7 | boss |
| 8 | arrow |
| 9 | blood |
| 10 | hero |
| 11 | halo |
| 12 | beam and slash |
| 20 | particles (world space) |
| 21 | vignette (screen space) |

**Nothing sorts by y.** All scenery sits under all actors.

## Ordering and timing rules

- **Layouts are seeded per stage, not per run.**
  - Seeds: `deriveSeed(LAYOUT_BASE_SEED, "layout|obstacles|pollen:<lookId>:<n>")` with sfc32. The derive must match bit for bit (section "RNG used by the layouts").
  - Rejected candidates still consume their draws.
  - Nothing is saved, so every device sees the same stage.
- **Load order:** there is no boot scene.
  - RunScene `preload` loads hero, effects, skills, loot, **only the starting look's** stage art, weapons and orcs.
  - `create` then runs: procedural textures → stage look → player → effect pools → wiring obstacles to consumers → run start, which may restore a closed arena instantly.
  - A failed stage-art load silently gives stone ground with **no obstacles, so no collision**.
- **Clocks:** effects, particles, torches and fades step on the game delta. The swing, glow and aura run on tweens. Scenery does not update while the hero dies.

## Performance limits

- Particles: at most 48, wrapped around the camera view.
- Fixed effect pools: beams 16, halos 16, blood 32, slashes 4. A new effect is skipped when its pool is full.
- Props are one static GPU layer.
- The collision grid is static: one cell read, at most 2 passes.
- The glow filter runs per item.
- Pages are at most 2048².

## Platform assumptions

- **No zoom and no device-pixel-ratio handling:** 1 world px = 1 CSS px, and the view equals the viewport.
- The art is sized for that scale. The 3000² field fits a phone view many times over.
- Only the lobby canvas uses DPR, capped at 3.
- The game is designed portrait-first.

## Oddity decisions touching this area

- **#2:** the swing, glow and aura tweens, and the scenery while dying, follow the chosen clock. Putting them on the game clock fixes the Blink sword/slash desync.
- **#7:** the deterministic layouts already recreate a stage on resume. Keep the push-out for a hero saved inside a rock, and the instant arena close.
- **#10:** draw at full device resolution, with the view size tied to the screen. This needs a world-units-to-screen policy that is separate from pixel density, and sharper run atlases. The raw packs and the lobby atlas have the detail.
- **#13:** spawns use the same world bounds.
- **#16:** the `dex_*` weapon art and Lior's dagger icons may be replaced, so the pipeline must allow swapping art without code changes.
- **#17:** the slash fit (117 px versus a 90 px reach) and the bow's palm cover stay as data for play-test tuning.

## Open points for the architect

1. **Rig route:**
   - Option A: import the baked tables and drive 9 sprites, keeping the look swap, still pose and per-frame order.
   - Option B: re-author the rig as Unity animation.

   Either way, the lobby needs the same renderer, for example in a RenderTexture.
2. **Pipeline:** keep the Node scripts as an offline feed, or port them to editor importers. With ASTC/ETC/BC compression, decide whether WebP and the byte budgets still matter.
3. **Shared pure code:** stages, looks, layouts, collision and RNG must stay identical to the TypeScript and the server. Golden-vector tests over all 50 stages would check this.
4. **PC and 4K:** a 1:1 view of a 4K screen is wider than the whole field, and the hero would be tiny. Phones at DPR 3 have the opposite problem. The plan must set a zoom, or a minimum and maximum view, per platform.
5. **Glow:** one outline shader for the run and the lobby. Today they differ.
6. **Loading:** Addressables per look, or everything built in.
7. **Depth:** keep fixed layers, or add y-sorting.
8. **Fallback path:** whether to keep it, since it removes collision.
9. **Dead items to drop:** the Run clip, the segment-walk code, the unused files and the additive beam branch.
