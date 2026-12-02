import type * as Phaser from "phaser"

// Feature 040 (Revision 1 research R16, Revision 2 research R20): the soft ground shadow disc shared
// by the Void Storm shadow and the Trinity Slash ground shadow, so neither look's texture module
// depends on the other's. Phaser-only, so it lives under src/game/.

// Concentric discs that build the shadow's falloff (more rings = a smoother edge).
const SHADOW_RINGS = 16

/**
 * Draws into the texture `key` (`size` × `size` px) a soft disc of `color` whose alpha falls off
 * squared to the edge: (1 - distance)², distance 0 at the centre and 1 at the rim. Drawn as stacked
 * discs from the rim in; each disc's alpha is chosen so the stack reaches the target alpha in the
 * middle of its band.
 */
export const drawShadowDiscTexture = (
  scene: Phaser.Scene,
  key: string,
  color: number,
  size: number
): void => {
  const radius = size / 2
  const graphics = scene.make.graphics({ x: 0, y: 0 }, false)
  // The alpha the discs drawn so far give a point inside all of them
  let stackedAlpha = 0
  for (let ring = 0; ring < SHADOW_RINGS; ring++) {
    const bandMiddleDistance = 1 - (ring + 0.5) / SHADOW_RINGS
    const targetAlpha = (1 - bandMiddleDistance) ** 2
    const ringAlpha = 1 - (1 - targetAlpha) / (1 - stackedAlpha)
    graphics.fillStyle(color, ringAlpha)
    graphics.fillCircle(radius, radius, radius * (1 - ring / SHADOW_RINGS))
    stackedAlpha = targetAlpha
  }
  graphics.generateTexture(key, size, size)
  graphics.destroy()
}
