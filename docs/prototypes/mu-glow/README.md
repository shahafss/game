# MU-style upgrade glow prototype

A throwaway prototype for the visual polish milestone (`docs/vision.md` §8, roadmap step 9), made on 2026-10-21 after feature 010. It shows the richer hero item glow the user liked, on the real `dex_sword.png` at +13 and +15. Not part of the game build.

- `mu-glow.gif`: the recorded 2.4 s loop.
- `mu.html`: the page that draws it, with the real Phaser 4 filters (Phaser from `node_modules`).

## Layers (all made in code, no extra assets)

| Layer | How | Planned from |
|---|---|---|
| Outline | `filters.internal.addGlow` on the sprite, as in feature 010 | +6 |
| Soft halo | a copy of the sprite, tint mode FILL in the step colour, ADD blend, `addBlur`; +15 adds a wider gold ring | about +9 |
| Flowing energy | a tileable canvas texture of blurred strokes, scrolled each frame; applied with `addBlend(..., MULTIPLY)` on a tinted ADD copy, so it stays inside the item's shape | about +11 |
| Shine sweep | `Phaser.Actions.AddEffectShine` | about +11 |
| Sparks | a canvas-drawn star, ADD blend, drifting up and fading (use Phaser particles in the real build) | +14 and +15 |

## Run it

From the repo root, after `npm install`:

```bash
python3 -m http.server 8765
```

Then open `http://localhost:8765/docs/prototypes/mu-glow/mu.html`. Add `?capture` to stop the live animation; the GIF was made by calling `scene.pose(t)` and `game.step()` for 72 frames at 30 fps and encoding them with ffmpeg.

## Open points for the real feature

- Measure fps again on the iPhone 11 (Hard mode); this stacks more filter passes than 010's single outline.
- The run's armor is drawn from primitives, so it needs a render-to-texture copy for the halo and the energy.
- The Character screen needs a CSS version (wider drop-shadow, `mask-image` with a moving background, small animated sparks).
- Pair it with a low/high graphics setting; low keeps only the outline.
