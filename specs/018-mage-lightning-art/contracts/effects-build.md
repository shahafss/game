# Contract: the effects art build (`npm run effect-art:build`)

Run by hand, never in CI. The only code that reads the explosion pack or writes
`src/assets/effects/`.

## Command

```bash
npm run effect-art:build                      # packs dir = $HOME/Downloads
EFFECT_PACKS_DIR=/path/to/packs npm run effect-art:build
```

`package.json`: `"effect-art:build": "node scripts/effect-art/build.ts"`.

## Inputs

- `EFFECT_PACKS_DIR` (optional; default `$HOME/Downloads`; if neither is set → error).
- `EFFECTS` in `scripts/effect-art/config.ts`: the list of `EffectDefinition`s
  ([data-model.md](../data-model.md)). Feature 018 ships one entry:
  `{ key: "lightning", packFolder: "craftpix-net-840730-free-animated-explosion-sprite-pack",
  frameDir: "PNG/Explosion_7/3", frames: ["Explosion_2_1.png", …, "Explosion_2_6.png"], scale: 0.7 }`.

## Pure check (unit-tested)

```ts
checkEffectInputs(env: Record<string, string | undefined>, exists: (path: string) => boolean):
  | { ok: true; packsDir: string; framePaths: Record<string, string[]> }  // key → absolute paths
  | { ok: false; error: string }   // one line per missing pack folder / frame file
```

A missing pack folder is reported once, not once per frame.

## Steps

1. `checkEffectInputs`; on error print it, exit 1, write nothing.
2. For each frame: resize uniformly by the effect's `scale` (lanczos3), trim to the alpha box
   (`alphaBox` from `scripts/hero-art/raw.ts`); a fully transparent frame is an error.
3. `packAtlas(entries, ATLAS_MAX_SIZE, "effects-atlas")`, composite with sharp, WebP with
   `WEBP_OPTIONS`; JSON via `toPhaserJsonHash("effects-atlas.webp", page, entries, scale)` with the effect's build
   scale (0.7; informational, the game sizes beams from `BEAM_WIDTH_PX` and the distance).
4. Report page size, frame count, WebP bytes, gzipped JSON bytes, total vs 262,144.
5. Over budget → `OVER BUDGET` message, exit 2, write nothing. Otherwise write
   `effects-atlas.webp` and `effects-atlas.json` (SOURCES.md is hand-written, not generated).

## Outputs (committed)

`src/assets/effects/effects-atlas.webp`, `src/assets/effects/effects-atlas.json`,
`src/assets/effects/SOURCES.md`. Re-running with the same pack gives byte-identical files.
