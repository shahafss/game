import type * as Phaser from "phaser"
import { EFFECTS_ATLAS_KEY, SLASH_FRAMES } from "@/game/effects/effectAssets"
import { recolourAtlasCuts, type CutDestination } from "@/game/effects/recolourCanvas"
import { drawShadowDiscTexture } from "@/game/effects/shadowDiscTexture"
import { infernoRampColor } from "@/data/effectRecolour.rules"
import {
  INFERNO_EMBER_COLOR,
  INFERNO_EMBER_HALO_ALPHA,
  INFERNO_EMBER_HALO_SCALE,
  INFERNO_EMBER_MAX_RADIUS_PX,
  INFERNO_SHADOW_COLOR,
  INFERNO_SHADOW_TEXTURE_SIZE,
} from "@/data/effectArt.config"

// Feature 040 Revision 2 (spec FR-019a, research R20): the Trinity Slash "Inferno + ember sparks"
// textures, made in the game from today's art, so the effects atlas download does not grow. Built
// once per game on the first Cleave run; later runs find them and build nothing. Phaser-only, so it
// lives under src/game/.

/** Today's slash frames recoloured red-black with a hot white-yellow core, named as the atlas's. */
export const INFERNO_SLASH_TEXTURE_KEY = "slash_inferno"

/** A gold four-point star with a white centre and a soft gold halo. */
export const INFERNO_EMBER_TEXTURE_KEY = "slash_ember"

/** The soft dark-red disc on the ground inside the ring of slashes. */
export const INFERNO_SHADOW_TEXTURE_KEY = "slash_inferno_shadow"

/** Radius of the drawn star, px: twice the largest ember, so every ember is drawn scaled down. */
export const INFERNO_EMBER_TEXTURE_RADIUS_PX = INFERNO_EMBER_MAX_RADIUS_PX * 2

// The gap between two cuts in the row, px, so a frame never samples its neighbour's pixels.
const CUT_GAP_PX = 2

// Stacked discs that build the ember halo's falloff (more = a smoother edge).
const EMBER_HALO_RINGS = 12

// Half the base width of a star point, and the white centre's radius, as shares of the star radius
// (the Hunter's Volley sparkle's proportions).
const STAR_POINT_HALF_WIDTH = 0.22
const STAR_CORE_RATIO = 0.28

// The four star points: up, right, down, left (unit vectors, y down).
const STAR_POINT_DIRECTIONS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
]

/**
 * Builds the three inferno textures when missing. True when the inferno slash frames exist
 * afterwards; false when no canvas could be made or its pixels could not be read (an inferno slash
 * then plays today's fire frames). The ember and the shadow are drawn with Graphics, not into that
 * canvas, so they are made either way.
 */
export const ensureInfernoSlashTextures = (scene: Phaser.Scene): boolean => {
  if (!scene.textures.exists(INFERNO_EMBER_TEXTURE_KEY)) drawEmberTexture(scene)
  if (!scene.textures.exists(INFERNO_SHADOW_TEXTURE_KEY)) {
    drawShadowDiscTexture(
      scene,
      INFERNO_SHADOW_TEXTURE_KEY,
      INFERNO_SHADOW_COLOR,
      INFERNO_SHADOW_TEXTURE_SIZE
    )
  }
  return ensureInfernoSlashFrames(scene)
}

/**
 * Lays today's 12 trimmed slash cuts out in one canvas row, 2 px apart (about 1,774 × 246 px), and
 * recolours every pixel with `infernoRampColor`, alpha kept. Each frame gets its atlas name and is
 * trimmed to the atlas frame's source size (400 × 300) at the atlas trim offset, so a slash drawn
 * from it has the origin, `realWidth` and placement of today's slash (`writeSlashPlacement`).
 */
const ensureInfernoSlashFrames = (scene: Phaser.Scene): boolean => {
  if (scene.textures.exists(INFERNO_SLASH_TEXTURE_KEY)) return true
  const atlasFrames = SLASH_FRAMES.map((frameName) =>
    scene.textures.getFrame(EFFECTS_ATLAS_KEY, frameName)
  )
  const destinations: CutDestination[] = []
  let rowWidth = 0
  let rowHeight = 0
  for (let index = 0; index < atlasFrames.length; index++) {
    const frame = atlasFrames[index]
    if (index > 0) rowWidth += CUT_GAP_PX
    destinations.push({ x: rowWidth, y: 0 })
    rowWidth += frame.cutWidth
    rowHeight = Math.max(rowHeight, frame.cutHeight)
  }
  const canvas = recolourAtlasCuts(
    scene,
    INFERNO_SLASH_TEXTURE_KEY,
    rowWidth,
    rowHeight,
    atlasFrames,
    destinations,
    infernoRampColor
  )
  if (canvas === null) return false

  for (let index = 0; index < SLASH_FRAMES.length; index++) {
    const atlasFrame = atlasFrames[index]
    const frame = canvas.add(
      SLASH_FRAMES[index],
      0,
      destinations[index].x,
      0,
      atlasFrame.cutWidth,
      atlasFrame.cutHeight
    )
    frame?.setTrim(
      atlasFrame.realWidth,
      atlasFrame.realHeight,
      atlasFrame.x,
      atlasFrame.y,
      atlasFrame.cutWidth,
      atlasFrame.cutHeight
    )
  }
  canvas.refresh()
  return true
}

/**
 * The ember: a soft gold halo reaching `INFERNO_EMBER_HALO_SCALE` × the star radius, its alpha
 * falling off linearly from `INFERNO_EMBER_HALO_ALPHA` in the middle to 0 at the rim (stacked discs
 * from the rim in, each one's alpha chosen so the stack reaches the target alpha in the middle of
 * its band); over it four thin gold star points from the centre to the star radius and a white
 * centre.
 */
const drawEmberTexture = (scene: Phaser.Scene): void => {
  const starRadius = INFERNO_EMBER_TEXTURE_RADIUS_PX
  const haloRadius = starRadius * INFERNO_EMBER_HALO_SCALE
  const size = Math.ceil(haloRadius * 2)
  const centre = size / 2
  const graphics = scene.make.graphics({ x: 0, y: 0 }, false)

  // The alpha the discs drawn so far give a point inside all of them
  let stackedAlpha = 0
  for (let ring = 0; ring < EMBER_HALO_RINGS; ring++) {
    const bandMiddleDistance = 1 - (ring + 0.5) / EMBER_HALO_RINGS
    const targetAlpha = INFERNO_EMBER_HALO_ALPHA * (1 - bandMiddleDistance)
    const ringAlpha = 1 - (1 - targetAlpha) / (1 - stackedAlpha)
    graphics.fillStyle(INFERNO_EMBER_COLOR, ringAlpha)
    graphics.fillCircle(centre, centre, haloRadius * (1 - ring / EMBER_HALO_RINGS))
    stackedAlpha = targetAlpha
  }

  const pointHalfWidth = starRadius * STAR_POINT_HALF_WIDTH
  graphics.fillStyle(INFERNO_EMBER_COLOR, 1)
  for (const [directionX, directionY] of STAR_POINT_DIRECTIONS) {
    // The point's base crosses the centre at right angles to its direction
    const baseX = -directionY * pointHalfWidth
    const baseY = directionX * pointHalfWidth
    graphics.fillTriangle(
      centre + baseX,
      centre + baseY,
      centre - baseX,
      centre - baseY,
      centre + directionX * starRadius,
      centre + directionY * starRadius
    )
  }
  graphics.fillStyle(0xffffff, 1)
  graphics.fillCircle(centre, centre, starRadius * STAR_CORE_RATIO)
  graphics.generateTexture(INFERNO_EMBER_TEXTURE_KEY, size, size)
  graphics.destroy()
}
