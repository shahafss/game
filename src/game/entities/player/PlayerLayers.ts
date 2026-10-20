import type * as Phaser from "phaser"
import type { Rarity } from "@/types/item"

export type LayerKind = "boots" | "armor" | "body" | "head"

export interface LayerLocal {
  x: number
  y: number
  rotation: number
  scaleX: number
  scaleY: number
}

const RARITY_TINT: Record<Rarity, number> = {
  common: 0xb5a992,
  uncommon: 0x6ea74a,
  rare: 0x5b92c4,
  epic: 0xa876d8,
  legendary: 0xe8a23a,
}

const IRON_TINT = 0x7c7f85
const LEATHER_TINT = 0x5a3a1e
const FLESH_TINT = 0xd9a47a
const TUNIC_TINT = 0x8a1c1c

const MAGE_ROBE = 0x3d1a6e
const MAGE_ACCENT = 0x7b3dbf
const MAGE_HAT = 0x1a0a38

const ARCHER_TUNIC = 0x3a2010
const ARCHER_LEATHER = 0x5c3a1e
const ARCHER_HOOD = 0x2a4a2a

export const tintForRarity = (rarity: Rarity | null): number =>
  rarity ? RARITY_TINT[rarity] : IRON_TINT

export interface PlayerLayer {
  readonly kind: LayerKind
  readonly children: Phaser.GameObjects.GameObject[]
  readonly restX: number
  readonly restY: number
  readonly restRotation: number
  applyTransform(local: LayerLocal): void
  setTint(color: number): void
  setVisible(visible: boolean): void
}

const asDisplayObject = (
  obj: Phaser.GameObjects.GameObject
): Phaser.GameObjects.Components.Transform & Phaser.GameObjects.Components.Visible => {
  return obj as unknown as Phaser.GameObjects.Components.Transform &
    Phaser.GameObjects.Components.Visible
}

const setFill = (obj: Phaser.GameObjects.GameObject, color: number): void => {
  const shape = obj as unknown as { fillColor?: number }
  if (typeof shape.fillColor === "number") {
    shape.fillColor = color
  }
}

const makeLayer = (
  kind: LayerKind,
  restX: number,
  restY: number,
  restRotation: number,
  children: Phaser.GameObjects.GameObject[],
  tintTargets: Phaser.GameObjects.GameObject[]
): PlayerLayer => {
  return {
    kind,
    children,
    restX,
    restY,
    restRotation,
    applyTransform(local) {
      for (let i = 0; i < children.length; i++) {
        const child = asDisplayObject(children[i])
        const baseX = (child as unknown as { __baseX: number }).__baseX
        const baseY = (child as unknown as { __baseY: number }).__baseY
        const baseRot = (child as unknown as { __baseRot: number }).__baseRot
        child.x = baseX + restX + local.x
        child.y = baseY + restY + local.y
        ;(child as unknown as { rotation: number }).rotation =
          baseRot + restRotation + local.rotation
      }
    },
    setTint(color) {
      for (const target of tintTargets) setFill(target, color)
    },
    setVisible(visible) {
      for (let i = 0; i < children.length; i++) {
        asDisplayObject(children[i]).visible = visible
      }
    },
  }
}

const pinBase = (
  obj: Phaser.GameObjects.GameObject,
  x: number,
  y: number,
  rot = 0
): Phaser.GameObjects.GameObject => {
  ;(obj as unknown as { __baseX: number }).__baseX = x
  ;(obj as unknown as { __baseY: number }).__baseY = y
  ;(obj as unknown as { __baseRot: number }).__baseRot = rot
  return obj
}

/** Half the size of the box, centred on the layer's origin, that holds every child. */
export interface LayerHalfExtent {
  halfWidth: number
  halfHeight: number
}

interface SizedChild {
  width: number
  height: number
  __baseX: number
  __baseY: number
}

/**
 * The half extent, about the origin, of a layer's children at their pinned rest positions. The
 * children's own width and height are used (Rectangle and Polygon shapes both have them), so the
 * result follows each hero's art without a per-hero table. It does not include the stroke or the
 * animator's bob and sway; the caller adds that margin.
 */
export const getLayerHalfExtent = (layer: PlayerLayer): LayerHalfExtent => {
  let halfWidth = 0
  let halfHeight = 0
  for (let index = 0; index < layer.children.length; index++) {
    const child = layer.children[index] as unknown as SizedChild
    halfWidth = Math.max(halfWidth, Math.abs(child.__baseX + layer.restX) + child.width / 2)
    halfHeight = Math.max(halfHeight, Math.abs(child.__baseY + layer.restY) + child.height / 2)
  }
  return { halfWidth, halfHeight }
}

export interface BuiltLayers {
  boots: PlayerLayer
  armor: PlayerLayer
  body: PlayerLayer
  head: PlayerLayer
  all: PlayerLayer[]
}

const buildWarriorLayers = (scene: Phaser.Scene): BuiltLayers => {
  const bootsLeft = pinBase(
    scene.add.rectangle(0, 0, 8, 6, IRON_TINT).setStrokeStyle(1, 0x2b2b2b),
    -5,
    18
  )
  const bootsRight = pinBase(
    scene.add.rectangle(0, 0, 8, 6, IRON_TINT).setStrokeStyle(1, 0x2b2b2b),
    5,
    18
  )
  const boots = makeLayer("boots", 0, 0, 0, [bootsLeft, bootsRight], [bootsLeft, bootsRight])

  const bodyTorso = pinBase(
    scene.add.rectangle(0, 0, 22, 26, TUNIC_TINT).setStrokeStyle(1, 0x2b0e0e),
    0,
    2
  )
  const bodyBelt = pinBase(scene.add.rectangle(0, 0, 24, 3, LEATHER_TINT), 0, 13)
  const bodyFace = pinBase(
    scene.add.circle(0, 0, 8, FLESH_TINT).setStrokeStyle(1, 0x2b0e0e),
    0,
    -14
  )
  const body = makeLayer("body", 0, 0, 0, [bodyTorso, bodyBelt, bodyFace], [bodyTorso])

  const armorChest = pinBase(
    scene.add.rectangle(0, 0, 20, 14, IRON_TINT).setStrokeStyle(1, 0x1a1a1a),
    0,
    -2
  )
  const armorPauldronL = pinBase(
    scene.add.polygon(0, 0, [-6, -3, 6, -3, 4, 3, -4, 3], IRON_TINT).setStrokeStyle(1, 0x1a1a1a),
    -10,
    -6
  )
  const armorPauldronR = pinBase(
    scene.add.polygon(0, 0, [-6, -3, 6, -3, 4, 3, -4, 3], IRON_TINT).setStrokeStyle(1, 0x1a1a1a),
    10,
    -6
  )
  const armor = makeLayer(
    "armor",
    0,
    0,
    0,
    [armorChest, armorPauldronL, armorPauldronR],
    [armorChest, armorPauldronL, armorPauldronR]
  )

  const headHelm = pinBase(
    scene.add.polygon(0, 0, [-8, 2, 8, 2, 6, -6, -6, -6], IRON_TINT).setStrokeStyle(1, 0x1a1a1a),
    0,
    -18
  )
  const head = makeLayer("head", 0, 0, 0, [headHelm], [headHelm])

  const all: PlayerLayer[] = [boots, body, armor, head]
  return { boots, armor, body, head, all }
}

const buildMageLayers = (scene: Phaser.Scene): BuiltLayers => {
  const mageBootLeft = pinBase(
    scene.add.rectangle(0, 0, 6, 6, MAGE_ROBE).setStrokeStyle(1, 0x1a0a38),
    -4,
    18
  )
  const mageBootRight = pinBase(
    scene.add.rectangle(0, 0, 6, 6, MAGE_ROBE).setStrokeStyle(1, 0x1a0a38),
    4,
    18
  )
  const boots = makeLayer(
    "boots",
    0,
    0,
    0,
    [mageBootLeft, mageBootRight],
    [mageBootLeft, mageBootRight]
  )

  const mageRobe = pinBase(
    scene.add.rectangle(0, 0, 12, 26, MAGE_ROBE).setStrokeStyle(1, 0x1a0a38),
    0,
    2
  )
  const mageSash = pinBase(scene.add.rectangle(0, 0, 14, 3, MAGE_ACCENT), 0, 13)
  const mageFace = pinBase(
    scene.add.circle(0, 0, 7, FLESH_TINT).setStrokeStyle(1, 0x2b0e0e),
    0,
    -14
  )
  const body = makeLayer("body", 0, 0, 0, [mageRobe, mageSash, mageFace], [mageRobe])

  const mageVestment = pinBase(
    scene.add.rectangle(0, 0, 10, 12, MAGE_ACCENT).setStrokeStyle(1, 0x3d1a6e),
    0,
    -1
  )
  const armor = makeLayer("armor", 0, 0, 0, [mageVestment], [mageVestment])

  const mageHat = pinBase(
    scene.add
      .polygon(0, 0, [-8, 10, 8, 10, 5, 4, 1, -14, -1, -14, -5, 4], MAGE_HAT)
      .setStrokeStyle(1, 0x0a0320),
    0,
    -20
  )
  const head = makeLayer("head", 0, 0, 0, [mageHat], [mageHat])

  const all: PlayerLayer[] = [boots, body, armor, head]
  return { boots, armor, body, head, all }
}

const buildArcherLayers = (scene: Phaser.Scene): BuiltLayers => {
  const archerBootLeft = pinBase(
    scene.add.rectangle(0, 0, 6, 5, ARCHER_LEATHER).setStrokeStyle(1, 0x2a1a08),
    -4,
    18
  )
  const archerBootRight = pinBase(
    scene.add.rectangle(0, 0, 6, 5, ARCHER_LEATHER).setStrokeStyle(1, 0x2a1a08),
    4,
    18
  )
  const boots = makeLayer(
    "boots",
    0,
    0,
    0,
    [archerBootLeft, archerBootRight],
    [archerBootLeft, archerBootRight]
  )

  const archerTorso = pinBase(
    scene.add.rectangle(0, 0, 16, 22, ARCHER_TUNIC).setStrokeStyle(1, 0x1a0e04),
    0,
    3
  )
  const archerBelt = pinBase(scene.add.rectangle(0, 0, 18, 3, ARCHER_LEATHER), 0, 12)
  const archerFace = pinBase(
    scene.add.circle(0, 0, 7, FLESH_TINT).setStrokeStyle(1, 0x2b0e0e),
    0,
    -14
  )
  const body = makeLayer(
    "body",
    0,
    0,
    0,
    [archerTorso, archerBelt, archerFace],
    [archerTorso]
  )

  const archerVest = pinBase(
    scene.add.rectangle(0, 0, 14, 10, ARCHER_LEATHER).setStrokeStyle(1, 0x2a1a08),
    0,
    -1
  )
  const archerPad = pinBase(
    scene.add.rectangle(0, 0, 6, 4, ARCHER_LEATHER).setStrokeStyle(1, 0x2a1a08),
    -9,
    -8
  )
  const armor = makeLayer("armor", 0, 0, 0, [archerVest, archerPad], [archerVest, archerPad])

  const archerHood = pinBase(
    scene.add
      .polygon(0, 0, [-9, 6, 9, 6, 10, 0, 7, -7, 2, -13, -2, -13, -7, -7, -10, 0], ARCHER_HOOD)
      .setStrokeStyle(1, 0x0f1f0f),
    0,
    -18
  )
  const head = makeLayer("head", 0, 0, 0, [archerHood], [archerHood])

  const all: PlayerLayer[] = [boots, body, armor, head]
  return { boots, armor, body, head, all }
}

export const buildPlayerLayers = (scene: Phaser.Scene, heroId = "warrior"): BuiltLayers => {
  if (heroId === "mage") return buildMageLayers(scene)
  if (heroId === "archer") return buildArcherLayers(scene)
  return buildWarriorLayers(scene)
}
