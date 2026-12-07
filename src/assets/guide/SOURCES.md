# Guide art sources

The new-player tutorial guide's picture (feature 044, Revision 1) is a sprite strip, `guide-sprite.webp`: the
"Flying Monster - 01" creature's idle blinking animation, 18 frames side by side, played as a loop.

## Pack

Flying Monster 2D Character Sprites (`craftpix-781198-flying-monster-2d-character-sprites`, CraftPix id 781198),
creature "Flying Monster - 01".

## Source files

`PNG/Flying Monster - 01/PNG Sequences/Idle Blinking/Idle Blinking_000.png` ... `Idle Blinking_017.png`
(600 x 380 each).

## Build

18 frames, scale 0.4 (each frame 600 x 380 becomes 240 x 152), composited left to right onto a transparent
4320 x 152 canvas and written as WebP (quality 80, alpha quality 90, effort 6, about 82 KB). The exact command,
run once from the repository root (no script is committed; `GUIDE_PACK_DIR` defaults to
`$HOME/Downloads/craftpix-781198-flying-monster-2d-character-sprites`):

```sh
node -e '
const sharp = require("sharp")
const path = require("path")
const pack = process.env.GUIDE_PACK_DIR || path.join(process.env.HOME, "Downloads/craftpix-781198-flying-monster-2d-character-sprites")
const dir = path.join(pack, "PNG/Flying Monster - 01/PNG Sequences/Idle Blinking")
;(async () => {
  const frames = []
  for (let i = 0; i < 18; i++) {
    const name = `Idle Blinking_${String(i).padStart(3, "0")}.png`
    const data = await sharp(path.join(dir, name)).resize(240, 152).png().toBuffer()
    frames.push({ input: data, left: i * 240, top: 0 })
  }
  await sharp({ create: { width: 4320, height: 152, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(frames)
    .webp({ quality: 80, alphaQuality: 90, effort: 6 })
    .toFile("src/assets/guide/guide-sprite.webp")
})()
'
```

The frame size, the frame count and the loop time are `GUIDE_SPRITE` in `src/data/tutorial.config.ts`;
`tests/unit/components/tutorial/guidePicture.spec.ts` checks the strip against them.

## What is committed

Only the strip `guide-sprite.webp`. The raw pack is kept outside
the repository and is never copied into it.

## Licence

CraftPix file licence (https://craftpix.net/file-licenses/); the pack's `TXT/license.txt` only points to that
page. In short, the files may be used in the buyer's own projects, including commercial ones, but not
redistributed or resold as assets. The same licence covers the hero and effects art.
