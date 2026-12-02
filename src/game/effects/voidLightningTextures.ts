import type * as Phaser from "phaser"
import { EFFECTS_ATLAS_KEY, LIGHTNING_FRAMES } from "@/game/effects/effectAssets"
import { recolourAtlasCuts } from "@/game/effects/recolourCanvas"
import { drawShadowDiscTexture } from "@/game/effects/shadowDiscTexture"
import { voidRampColor } from "@/data/effectRecolour.rules"
import {
  HALO_CORE_ALPHA,
  HALO_CORE_RATIO,
  HALO_OUTER_ALPHA,
  HALO_RADIUS_PX,
  HALO_TINT,
  VOID_SHADOW_COLOR,
  VOID_SHADOW_TEXTURE_SIZE,
} from "@/data/effectArt.config"

// Feature 040 Revision 1 (spec FR-012a, research R16 and "plan-review round 2"): the Void Storm
// "Dark void" textures, made in the game from today's art, so the effects atlas download does not
// grow. Built once per game by the staff's LightningEffectSystem on a Chain Lightning run; later
// runs find them and build nothing. Phaser-only, so it lives under src/game/.

/** The recoloured lightning: six cells of the atlas frames' untrimmed size, frames "0".."5". */
export const VOID_LIGHTNING_TEXTURE_KEY = "lightning_void"

/** The violet impact halo with a white core. */
export const VOID_HALO_TEXTURE_KEY = "lightning_halo_void"

/** The soft black-purple disc under every void beam (stretched) and halo. */
export const VOID_SHADOW_TEXTURE_KEY = "void_shadow"

/** The frame names of `lightning_void`, one per atlas lightning frame, built once. */
export const VOID_LIGHTNING_FRAMES: readonly string[] = LIGHTNING_FRAMES.map((_frame, index) =>
  String(index)
)

const HALO_TEXTURE_SIZE = HALO_RADIUS_PX * 2

/**
 * Draws a lightning impact halo (an outer disc and a white core) into the texture `key`. Shared by
 * today's cyan halo and the void halo, so both keep the same size and core.
 */
export const drawLightningHaloTexture = (
  scene: Phaser.Scene,
  key: string,
  outerColor: number
): void => {
  const graphics = scene.make.graphics({ x: 0, y: 0 }, false)
  graphics.fillStyle(outerColor, HALO_OUTER_ALPHA)
  graphics.fillCircle(HALO_RADIUS_PX, HALO_RADIUS_PX, HALO_RADIUS_PX)
  graphics.fillStyle(0xffffff, HALO_CORE_ALPHA)
  graphics.fillCircle(HALO_RADIUS_PX, HALO_RADIUS_PX, HALO_RADIUS_PX * HALO_CORE_RATIO)
  graphics.generateTexture(key, HALO_TEXTURE_SIZE, HALO_TEXTURE_SIZE)
  graphics.destroy()
}

/**
 * Builds the three void textures when missing. True when the void lightning frames and the void
 * halo exist afterwards; false when no canvas could be made or its pixels could not be read (a
 * void play then shows today's cyan frames and halo). The shadow is drawn with Graphics, not into
 * that canvas, so it is made either way.
 */
export const ensureVoidLightningTextures = (scene: Phaser.Scene): boolean => {
  ensureShadowTexture(scene)
  if (!ensureVoidLightningFrames(scene)) return false
  if (!scene.textures.exists(VOID_HALO_TEXTURE_KEY)) {
    drawLightningHaloTexture(scene, VOID_HALO_TEXTURE_KEY, voidColorOf(HALO_TINT))
  }
  return true
}

// The ramp colour of a packed 0xRRGGBB colour.
const voidColorOf = (color: number): number =>
  voidRampColor((color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff)

/**
 * Copies today's lightning frames into one canvas, a cell per frame at the frames' untrimmed size
 * (`realWidth` × `realHeight`), each trimmed cut at its trim offset, so a void frame has the size
 * and position of its atlas frame (the beam is scaled by `realWidth`, origin (0.5, 0)). Every
 * pixel goes through `voidRampColor`, alpha kept (the shared recolour pass, feature 040 Revision
 * 2). One pass over about 200,000 pixels.
 */
const ensureVoidLightningFrames = (scene: Phaser.Scene): boolean => {
  if (scene.textures.exists(VOID_LIGHTNING_TEXTURE_KEY)) return true
  const atlasFrames = LIGHTNING_FRAMES.map((frameName) =>
    scene.textures.getFrame(EFFECTS_ATLAS_KEY, frameName)
  )
  const cellWidth = atlasFrames[0].realWidth
  const cellHeight = atlasFrames[0].realHeight
  const destinations = atlasFrames.map((frame, index) => ({
    x: index * cellWidth + frame.x,
    y: frame.y,
  }))
  const canvas = recolourAtlasCuts(
    scene,
    VOID_LIGHTNING_TEXTURE_KEY,
    cellWidth * LIGHTNING_FRAMES.length,
    cellHeight,
    atlasFrames,
    destinations,
    voidRampColor
  )
  if (canvas === null) return false

  for (let index = 0; index < VOID_LIGHTNING_FRAMES.length; index++) {
    canvas.add(VOID_LIGHTNING_FRAMES[index], 0, index * cellWidth, 0, cellWidth, cellHeight)
  }
  canvas.refresh()
  return true
}

const ensureShadowTexture = (scene: Phaser.Scene): void => {
  if (scene.textures.exists(VOID_SHADOW_TEXTURE_KEY)) return
  drawShadowDiscTexture(scene, VOID_SHADOW_TEXTURE_KEY, VOID_SHADOW_COLOR, VOID_SHADOW_TEXTURE_SIZE)
}
