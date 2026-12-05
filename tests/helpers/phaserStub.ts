import { vi } from "vitest"
import type { WeaponType } from "@/types/item"
import type { EquippedWeaponInfo } from "@/types/events"
import { critRollChance as capCritChance } from "@/data/heroCombat.rules"

// ─── Minimal Phaser object stubs ─────────────────────────────────────────────
// These stubs cover only the Phaser surface actually touched by our systems.
// They are intentionally narrow — if a test fails because a stub is missing
// a method, add it here rather than expanding the stub prematurely.

export interface TimerStub {
  delay: number
  loop: boolean
  remove: ReturnType<typeof vi.fn>
  /** Manually fire the callback as if the delay elapsed. */
  fire: () => void
  /** Like TimerEvent.reset: takes a new delay and callback (feature 017: death review, W1). */
  reset: ReturnType<typeof vi.fn>
}

export interface TimerEventConfigStub {
  delay: number
  callback: () => void
  loop?: boolean
  callbackScope?: unknown
  args?: unknown[]
}

export interface TweenConfigStub {
  targets?: unknown
  onComplete?: () => void
  [key: string]: unknown
}

export interface SceneStubOptions {
  /** When true, tweens are stored in `tweens.__held` and never complete on their own. */
  holdTweens?: boolean
}

export interface SceneStub {
  scene: {
    pause: ReturnType<typeof vi.fn>
    resume: ReturnType<typeof vi.fn>
    restart: ReturnType<typeof vi.fn>
    isActive: ReturnType<typeof vi.fn>
  }
  time: {
    addEvent: ReturnType<typeof vi.fn>
    /** Feature 017 T059: like Phaser's, the callback runs only when a test fires its timer. */
    delayedCall: ReturnType<typeof vi.fn>
    __timers: TimerStub[]
    /** Advance all registered timer events by `ms` milliseconds. */
    __tick: (ms: number) => void
    /** Fire all looping timers once, regardless of elapsed time. */
    __fireAll: () => void
  }
  textures: {
    exists: ReturnType<typeof vi.fn>
    /** Feature 018: the frame of a texture; only the source size is modelled. */
    getFrame: ReturnType<typeof vi.fn>
    /** Feature 020: a canvas texture with a 2D context stub and refresh. */
    createCanvas: ReturnType<typeof vi.fn>
    /** Feature 025: a texture that has every frame name (the loot atlas lookup of GearDrop). */
    get: ReturnType<typeof vi.fn>
  }
  make: {
    graphics: ReturnType<typeof vi.fn>
  }
  tweens: {
    add: ReturnType<typeof vi.fn>
    killTweensOf: ReturnType<typeof vi.fn>
    /** Tween configs captured while `holdTweens` is on. */
    __held: TweenConfigStub[]
    /** Runs `onComplete` of every held tween (in order) and clears the list. */
    __completeHeld: () => void
  }
  physics: {
    add: {
      group: ReturnType<typeof vi.fn>
      sprite: ReturnType<typeof vi.fn>
    }
  }
  events: {
    on: ReturnType<typeof vi.fn>
    off: ReturnType<typeof vi.fn>
    emit: ReturnType<typeof vi.fn>
  }
  add: {
    container: ReturnType<typeof vi.fn>
    graphics: ReturnType<typeof vi.fn>
    image: ReturnType<typeof vi.fn>
    particles: ReturnType<typeof vi.fn>
    sprite: ReturnType<typeof vi.fn>
    /** Feature 020: (x, y, width, height, texture); the result also models setTileScale. */
    tileSprite: ReturnType<typeof vi.fn>
    /** Feature 020: (texture, size); the result records a copy of each member added. */
    spriteGPULayer: ReturnType<typeof vi.fn>
    text: ReturnType<typeof vi.fn>
  }
  cameras: {
    main: {
      width: number
      height: number
      scrollX: number
      scrollY: number
      worldView: {
        x: number
        y: number
        width: number
        height: number
        left: number
        right: number
        top: number
        bottom: number
      }
    }
  }
  sys: {
    game: { renderer: { type: number } }
  }
}

/** Feature 020: what a SpriteGPULayer stub records (the real one keeps members in a GPU buffer). */
export interface SpriteGPULayerStub {
  depth: number
  size: number
  /** The member objects as passed (the same object when the caller reuses one). */
  memberObjects: Record<string, unknown>[]
  /** A copy of each member taken when it was added. */
  members: Record<string, unknown>[]
  addMember: ReturnType<typeof vi.fn>
  setDepth: ReturnType<typeof vi.fn>
  destroy: ReturnType<typeof vi.fn>
}

const createSpriteGPULayerStub = (size: number): SpriteGPULayerStub => {
  const layer: SpriteGPULayerStub = {
    depth: 0,
    size,
    memberObjects: [],
    members: [],
    addMember: vi.fn(function (this: SpriteGPULayerStub, member: Record<string, unknown>) {
      this.memberObjects.push(member)
      this.members.push({ ...member })
      return this
    }),
    setDepth: vi.fn(function (this: SpriteGPULayerStub, value: number) {
      this.depth = value
      return this
    }),
    destroy: vi.fn(),
  }
  return layer
}

/**
 * Feature 040 Revision 2: a frame a canvas texture's `add` returns. Like Phaser's Frame, it starts
 * untrimmed (real size = its size, offset 0) and `setTrim` records the untrimmed size and the
 * trimmed area's offset and size.
 */
export const createCanvasFrameStub = (
  name: string,
  cutX: number,
  cutY: number,
  width: number,
  height: number
) => {
  const frame = {
    name,
    cutX,
    cutY,
    cutWidth: width,
    cutHeight: height,
    x: 0,
    y: 0,
    width,
    height,
    realWidth: width,
    realHeight: height,
    trimmed: false,
    setTrim: vi.fn(
      (
        actualWidth: number,
        actualHeight: number,
        destX: number,
        destY: number,
        destWidth: number,
        destHeight: number
      ) => {
        frame.realWidth = actualWidth
        frame.realHeight = actualHeight
        frame.x = destX
        frame.y = destY
        frame.width = destWidth
        frame.height = destHeight
        frame.trimmed = true
        return frame
      }
    ),
  }
  return frame
}

export type CanvasFrameStub = ReturnType<typeof createCanvasFrameStub>

/**
 * Feature 020: a canvas texture with the 2D context calls the vignette gradient uses.
 * Feature 040 Revision 1 (research "plan-review round 2"): also the calls the Void Storm recolour
 * makes (drawImage, getImageData, putImageData, the texture's add and refresh). getImageData hands
 * out one zeroed buffer of the canvas size, so a test can seed pixels or read what was written.
 * Feature 040 Revision 2: `add` returns a frame stub (the Trinity Slash recolour trims its frames).
 */
export const createCanvasTextureStub = (width = 0, height = 0) => {
  const gradient = { addColorStop: vi.fn() }
  const imageData = { width, height, data: new Uint8ClampedArray(width * height * 4) }
  return {
    width,
    height,
    context: {
      fillStyle: "" as unknown,
      createRadialGradient: vi.fn(() => gradient),
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      getImageData: vi.fn(() => imageData),
      putImageData: vi.fn(),
    },
    gradient,
    imageData,
    add: vi.fn(
      (
        name: string,
        _sourceIndex: number,
        x: number,
        y: number,
        frameWidth: number,
        frameHeight: number
      ) => createCanvasFrameStub(name, x, y, frameWidth, frameHeight)
    ),
    refresh: vi.fn(),
    destroy: vi.fn(),
  }
}

export type CanvasTextureStub = ReturnType<typeof createCanvasTextureStub>

/**
 * A graphics stub. With a `generatedKeys` set, generateTexture records the key there, so the scene
 * stub's `textures.exists` can tell a texture the code generates from one it has not yet.
 */
const createGraphicsStub = (generatedKeys?: Set<string>) => ({
  fillStyle: vi.fn().mockReturnThis(),
  fillCircle: vi.fn().mockReturnThis(),
  // Feature 022: the leaf particle texture is a code-drawn ellipse.
  fillEllipse: vi.fn().mockReturnThis(),
  fillRect: vi.fn().mockReturnThis(),
  fillRoundedRect: vi.fn().mockReturnThis(),
  fillPath: vi.fn().mockReturnThis(),
  fillTriangle: vi.fn().mockReturnThis(),
  strokeCircle: vi.fn().mockReturnThis(),
  strokeRect: vi.fn().mockReturnThis(),
  strokeRoundedRect: vi.fn().mockReturnThis(),
  strokePath: vi.fn().mockReturnThis(),
  lineStyle: vi.fn().mockReturnThis(),
  lineBetween: vi.fn().mockReturnThis(),
  slice: vi.fn().mockReturnThis(),
  arc: vi.fn().mockReturnThis(),
  beginPath: vi.fn().mockReturnThis(),
  closePath: vi.fn().mockReturnThis(),
  moveTo: vi.fn().mockReturnThis(),
  lineTo: vi.fn().mockReturnThis(),
  clear: vi.fn().mockReturnThis(),
  generateTexture: vi.fn(function (this: unknown, key?: string) {
    if (generatedKeys && key) generatedKeys.add(key)
    return this
  }),
  setDepth: vi.fn().mockReturnThis(),
  setAlpha: vi.fn().mockReturnThis(),
  setPosition: vi.fn().mockReturnThis(),
  setVisible: vi.fn().mockReturnThis(),
  destroy: vi.fn(),
})

/**
 * Textures that `textures.exists` reports missing until a graphics stub generates them (or, for a
 * canvas texture, until `createCanvas` makes them). Feature 040 Revision 1: the Void Storm textures
 * and the Hunter's Volley glow, trail and sparkle. Revision 2: the Trinity Slash inferno frames,
 * ember and ground shadow. Feature 043 Revision 3: the heal edge arrow.
 */
const CODE_DRAWN_TEXTURE_KEYS: ReadonlySet<string> = new Set([
  "skill_halo_shade",
  "lightning_void",
  "lightning_halo_void",
  "void_shadow",
  "volley_glow",
  "volley_trail",
  "volley_sparkle",
  "slash_inferno",
  "slash_ember",
  "slash_inferno_shadow",
  // Feature 043 Revision 3: the triangle of the healing pickup edge arrow.
  "heal-arrow",
])

/**
 * Feature 040 Revision 2: the fire slash frames as the effects atlas has them (the real build's
 * trimmed cuts: source x, y, width, height and trim offset; every frame is 400 × 300 untrimmed).
 */
const SLASH_FRAME_CUTS: ReadonlyArray<{
  cutX: number
  cutY: number
  cutWidth: number
  cutHeight: number
  x: number
  y: number
}> = [
  { cutX: 174, cutY: 1921, cutWidth: 89, cutHeight: 55, x: 265, y: 33 },
  { cutX: 0, cutY: 1921, cutWidth: 172, cutHeight: 60, x: 179, y: 33 },
  { cutX: 444, cutY: 1375, cutWidth: 279, cutHeight: 157, x: 69, y: 33 },
  { cutX: 547, cutY: 431, cutWidth: 261, cutHeight: 246, x: 62, y: 31 },
  { cutX: 810, cutY: 431, cutWidth: 192, cutHeight: 239, x: 62, y: 38 },
  { cutX: 253, cutY: 704, cutWidth: 170, cutHeight: 233, x: 62, y: 44 },
  { cutX: 425, cutY: 704, cutWidth: 166, cutHeight: 231, x: 52, y: 51 },
  { cutX: 593, cutY: 704, cutWidth: 166, cutHeight: 222, x: 49, y: 59 },
  { cutX: 0, cutY: 1375, cutWidth: 158, cutHeight: 197, x: 50, y: 71 },
  { cutX: 377, cutY: 1921, cutWidth: 48, cutHeight: 46, x: 150, y: 214 },
  { cutX: 525, cutY: 1921, cutWidth: 31, cutHeight: 29, x: 159, y: 224 },
  { cutX: 685, cutY: 1921, cutWidth: 20, cutHeight: 19, x: 164, y: 229 },
]

/**
 * Feature 040 Revision 1: the lightning frames as the effects atlas has them (trimmed cuts: source
 * x, width and trim offset; every frame is 77 × 429 untrimmed and starts at the atlas top).
 */
const LIGHTNING_FRAME_CUTS: ReadonlyArray<{ cutX: number; cutWidth: number; x: number }> = [
  { cutX: 196, cutWidth: 53, x: 16 },
  { cutX: 79, cutWidth: 58, x: 11 },
  { cutX: 139, cutWidth: 55, x: 17 },
  { cutX: 0, cutWidth: 77, x: 0 },
  { cutX: 251, cutWidth: 45, x: 21 },
  { cutX: 298, cutWidth: 45, x: 23 },
]

export const createSceneStub = (options: SceneStubOptions = {}): SceneStub => {
  const timers: TimerStub[] = []
  // Feature 028 revision 3: textures the skill code draws itself exist only once generated.
  const generatedKeys = new Set<string>()
  const heldTweens: TweenConfigStub[] = []

  const timeStub = {
    // Like Clock.addEvent, it takes a config or an existing timer (feature 017: death review, W1:
    // the bow reuses its timers). A removed timer never fires, as in Phaser.
    addEvent: vi.fn((cfgOrTimer: TimerEventConfigStub | TimerStub) => {
      if ("fire" in cfgOrTimer) {
        if (!timers.includes(cfgOrTimer)) timers.push(cfgOrTimer)
        return cfgOrTimer
      }
      let callback = cfgOrTimer.callback
      const timer: TimerStub = {
        delay: cfgOrTimer.delay,
        loop: !!cfgOrTimer.loop,
        remove: vi.fn(() => {
          const index = timers.indexOf(timer)
          if (index >= 0) timers.splice(index, 1)
        }),
        fire: () => callback(),
        reset: vi.fn((config: TimerEventConfigStub) => {
          timer.delay = config.delay
          timer.loop = !!config.loop
          callback = config.callback
          return timer
        }),
      }
      timers.push(timer)
      return timer
    }),
    delayedCall: vi.fn((delay: number, callback: () => void) => {
      // Like Phaser's TimerEvent.remove: a removed timer never fires, so a test can cancel one.
      const timer: TimerStub = {
        delay,
        loop: false,
        remove: vi.fn(() => {
          const index = timers.indexOf(timer)
          if (index >= 0) timers.splice(index, 1)
        }),
        fire: () => callback(),
        reset: vi.fn(),
      }
      timers.push(timer)
      return timer
    }),
    __timers: timers,
    __tick: (ms: number) => {
      // A copy: a timer may remove itself or another one while it fires.
      timers.slice().forEach((t) => {
        if (t.delay <= ms) t.fire()
      })
    },
    __fireAll: () => {
      timers.forEach((t) => t.fire())
    },
  }

  const stub: SceneStub = {
    scene: {
      pause: vi.fn(),
      resume: vi.fn(),
      restart: vi.fn(),
      isActive: vi.fn(() => true),
    },
    time: timeStub,
    textures: {
      exists: vi.fn(
        (key?: string) => !CODE_DRAWN_TEXTURE_KEYS.has(key ?? "") || generatedKeys.has(key ?? "")
      ),
      // Feature 018: the source size of the lightning frame (the build output is about 77 x 429).
      // Feature 019: the arrow frame also has a trimmed size (stub values; the build output is
      // 96 x 38 with a 96 x 24 trim). Frames are told apart by name.
      // Feature 028: the skills atlas frames the actives measure (visible width cutWidth, trim offset x / y).
      getFrame: vi.fn((_key?: string, frame?: string) => {
        if (frame === "arrow/0")
          return { realWidth: 96, realHeight: 38, cutWidth: 92, cutHeight: 19 }
        if (frame === "toxic/0") return { realWidth: 77, realHeight: 429, cutWidth: 70 }
        // Fire Explosion (revision 2): 480 px frames; the first is the small burst (visible 100 x 80
        // at the trim offset 150, 220), the second the widest (428), the others 300
        if (frame === "fireExplosion/0") {
          return { realWidth: 480, realHeight: 480, cutWidth: 100, cutHeight: 80, x: 150, y: 220 }
        }
        if (frame === "fireExplosion/1") {
          return { realWidth: 480, realHeight: 480, cutWidth: 428, cutHeight: 400, x: 26, y: 40 }
        }
        if (frame?.startsWith("fireExplosion/")) {
          return { realWidth: 480, realHeight: 480, cutWidth: 300, cutHeight: 300, x: 90, y: 90 }
        }
        // Fireball burst (revision 3): 512 px source canvas, 14 frames; frame 6 is the widest (400),
        // the others 200 + 5 n wide; each is trimmed at its own offset (x 20 + 3 n, y 50 + 2 n)
        if (frame?.startsWith("fireballBurst/")) {
          const index = Number(frame.slice("fireballBurst/".length))
          return {
            realWidth: 512,
            realHeight: 512,
            cutWidth: index === 6 ? 400 : 200 + 5 * index,
            cutHeight: 300,
            x: 20 + 3 * index,
            y: 50 + 2 * index,
          }
        }
        // Typhoon (revision 2): 800 px frames; frame n is 530 + n wide and 520 high, trimmed at
        // x 140, y 130 (its visible centre is 5 + n / 2 right of and 10 above the frame centre)
        if (frame?.startsWith("typhoon/")) {
          const index = Number(frame.slice("typhoon/".length))
          return {
            realWidth: 800,
            realHeight: 800,
            cutWidth: 530 + index,
            cutHeight: 520,
            x: 140,
            y: 130,
          }
        }
        // Venom Bloom puddle (revision 2): the frame is 203 wide (the stub's body share is the
        // real 0.92), so the Mega puddle's drawn width is checked against a known frame width
        if (frame === "toxicMega/0") return { realWidth: 203, realHeight: 91, cutWidth: 203 }
        if (frame === "haloOrb/0") return { realWidth: 115, realHeight: 115, cutWidth: 83 }
        // Feature 040 Revision 1: the lightning cuts the Void Storm recolour draws into its cells
        const lightningCut = frame?.startsWith("lightning/")
          ? LIGHTNING_FRAME_CUTS[Number(frame.slice("lightning/".length))]
          : undefined
        if (lightningCut) {
          return {
            realWidth: 77,
            realHeight: 429,
            cutX: lightningCut.cutX,
            cutY: 0,
            cutWidth: lightningCut.cutWidth,
            cutHeight: 429,
            x: lightningCut.x,
            y: 0,
          }
        }
        // Feature 040 Revision 2: the slash cuts the Trinity Slash recolour lays out in a row
        const slashCut = frame?.startsWith("slash/")
          ? SLASH_FRAME_CUTS[Number(frame.slice("slash/".length))]
          : undefined
        if (slashCut) return { realWidth: 400, realHeight: 300, ...slashCut }
        return { realWidth: 77, realHeight: 429 }
      }),
      // Feature 040 Revision 1: the made texture counts as existing from then on (the Void Storm
      // recolour runs once per game). Revision 2: until it is destroyed, as Phaser's
      // Texture.destroy removes its key (a recolour that cannot read the pixels leaves none).
      createCanvas: vi.fn((key?: string, width?: number, height?: number) => {
        if (key) generatedKeys.add(key)
        const texture = createCanvasTextureStub(width, height)
        texture.destroy.mockImplementation(() => {
          if (key) generatedKeys.delete(key)
        })
        return texture
      }),
      // Feature 040 Revision 1: getSourceImage is the atlas image the Void Storm recolour draws from.
      get: vi.fn(() => ({ has: vi.fn(() => true), getSourceImage: vi.fn(() => ({})) })),
    },
    make: {
      graphics: vi.fn(() => createGraphicsStub(generatedKeys)),
    },
    tweens: {
      // Default: immediately invoke onComplete so animations don't block tests.
      // With holdTweens the config is stored until __completeHeld() runs.
      add: vi.fn((cfg?: TweenConfigStub) => {
        if (options.holdTweens) {
          if (cfg) heldTweens.push(cfg)
        } else {
          cfg?.onComplete?.()
        }
        return { remove: vi.fn() }
      }),
      killTweensOf: vi.fn(),
      __held: heldTweens,
      __completeHeld: () => {
        const pending = heldTweens.splice(0)
        pending.forEach((tween) => tween.onComplete?.())
      },
    },
    physics: {
      add: {
        group: vi.fn(() => createGroupStub()),
        sprite: vi.fn(() => createSpriteStub(0, 0, stub)),
      },
    },
    events: {
      on: vi.fn(),
      off: vi.fn(),
      emit: vi.fn(),
    },
    add: {
      container: vi.fn(() => ({ add: vi.fn(), setVisible: vi.fn(), destroy: vi.fn() })),
      graphics: vi.fn(() => createGraphicsStub()),
      // Feature 018: like sprite, the optional 4th argument is the initial frame name.
      // Feature 020: the start position is kept (the pollen specks start over the view).
      image: vi.fn((x?: number, y?: number, _key?: string, frame?: string) => {
        const image = createSpriteStub(x ?? 0, y ?? 0, stub)
        image.frameName = frame
        return image
      }),
      particles: vi.fn(() => ({
        explode: vi.fn(),
        setDepth: vi.fn().mockReturnThis(),
        setVisible: vi.fn().mockReturnThis(),
        destroy: vi.fn(),
      })),
      sprite: vi.fn((_x?: number, _y?: number, _key?: string, frame?: string) => {
        const sprite = createSpriteStub(0, 0, stub)
        sprite.frameName = frame
        return sprite
      }),
      // Feature 020: a tile sprite is a sprite with its size, texture and tile scale.
      tileSprite: vi.fn((x?: number, y?: number, width?: number, height?: number, key?: string) => {
        const tileSprite = createSpriteStub(x ?? 0, y ?? 0, stub)
        return Object.assign(tileSprite, {
          width,
          height,
          textureKey: key,
          tileScaleX: 1,
          tileScaleY: 1,
          setTileScale: vi.fn(function (
            this: { tileScaleX: number; tileScaleY: number },
            scaleX: number,
            scaleY?: number
          ) {
            this.tileScaleX = scaleX
            this.tileScaleY = scaleY ?? scaleX
            return this
          }),
        })
      }),
      spriteGPULayer: vi.fn((_texture?: string, size?: number) =>
        createSpriteGPULayerStub(size ?? 1)
      ),
      text: vi.fn(() => ({ setText: vi.fn(), destroy: vi.fn(), setVisible: vi.fn() })),
    },
    cameras: {
      main: {
        width: 800,
        height: 600,
        scrollX: 0,
        scrollY: 0,
        // Feature 020: Phase D feedback: x/y/width/height for the world-anchored pollen
        worldView: {
          x: -400,
          y: -300,
          width: 800,
          height: 600,
          left: -400,
          right: 400,
          top: -300,
          bottom: 300,
        },
      },
    },
    sys: {
      game: { renderer: { type: 2 /* WebGL */ } },
    },
  }
  return stub
}

/** A world-space rectangle, as `ViewRect` (src/data/visibleView.rules.ts). */
export interface StubViewRect {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

/**
 * Feature 043 T009 (research R7): sets the stub main camera's visible view (createSceneStub's is
 * 800 x 600 around the origin). Attacks choose targets only inside it, so a test about the view
 * narrows it and a test about the range widens it. x, y, width and height follow the edges.
 */
export const setStubWorldView = (scene: object, view: StubViewRect): void => {
  const worldView = (scene as SceneStub).cameras.main.worldView
  worldView.left = view.left
  worldView.top = view.top
  worldView.right = view.right
  worldView.bottom = view.bottom
  worldView.x = view.left
  worldView.y = view.top
  worldView.width = view.right - view.left
  worldView.height = view.bottom - view.top
}

/** Feature 043 T009 (SC-007): a phone portrait view (390 x 844) centred on a hero at the origin. */
export const PHONE_VIEW_AT_ORIGIN: StubViewRect = { left: -195, top: -422, right: 195, bottom: 422 }

/**
 * Feature 043 T009 (research R7): a view that holds every point the specs place, for the tests that
 * prove a range with a target outside the 800 x 600 stub view: with it the range alone decides.
 */
export const WIDE_STUB_VIEW: StubViewRect = {
  left: -10_000,
  top: -10_000,
  right: 10_000,
  bottom: 10_000,
}

// ─── Physics group stub ───────────────────────────────────────────────────────
export interface GroupStub {
  children: unknown[]
  add: ReturnType<typeof vi.fn>
  remove: ReturnType<typeof vi.fn>
  getChildren: ReturnType<typeof vi.fn>
  clear: ReturnType<typeof vi.fn>
}

export const createGroupStub = (): GroupStub => {
  const children: unknown[] = []
  return {
    children,
    add: vi.fn((item: unknown) => children.push(item)),
    remove: vi.fn((item: unknown) => {
      const idx = children.indexOf(item)
      if (idx !== -1) children.splice(idx, 1)
    }),
    getChildren: vi.fn(() => children),
    clear: vi.fn(() => children.splice(0)),
  }
}

// ─── Sprite stub ─────────────────────────────────────────────────────────────
/** Feature 025: a Glow filter with the members GearDrop touches. */
export interface GlowFilterStub {
  color: number
  active: boolean
  setPaddingOverride: ReturnType<typeof vi.fn>
}

export interface SpriteFiltersStub {
  internal: { addGlow: ReturnType<typeof vi.fn> }
}

const createGlowFilterStub = (): GlowFilterStub => ({
  color: 0xffffff,
  active: true,
  setPaddingOverride: vi.fn().mockReturnThis(),
})

export const createSpriteStub = (x = 0, y = 0, scene: unknown = null) => ({
  x,
  y,
  scaleX: 1,
  scaleY: 1,
  // Feature 018: the state the effect system sets (rotation, alpha, depth, origin, frame, blend).
  rotation: 0,
  alpha: 1,
  depth: 0,
  originX: 0.5,
  originY: 0.5,
  blendMode: 0,
  frameName: undefined as string | undefined,
  active: true,
  visible: true,
  scene,
  setActive: vi.fn(function (this: { active: boolean }, val: boolean) {
    this.active = val
    return this
  }),
  setVisible: vi.fn(function (this: { visible: boolean }, val: boolean) {
    this.visible = val
    return this
  }),
  setPosition: vi.fn(function (this: { x: number; y: number }, nx: number, ny: number) {
    this.x = nx
    this.y = ny
    return this
  }),
  setScale: vi.fn(function (this: { scaleX: number; scaleY: number }, sx: number, sy?: number) {
    this.scaleX = sx
    this.scaleY = sy ?? sx
    return this
  }),
  setDepth: vi.fn(function (this: { depth: number }, value: number) {
    this.depth = value
    return this
  }),
  setTint: vi.fn(function (this: { tint: number }, value: number) {
    this.tint = value
    return this
  }),
  // Feature 021: the obstacle impact plays the blood splash filled with a colour.
  tint: 0xffffff,
  tintMode: 0,
  setTintMode: vi.fn(function (this: { tintMode: number }, mode: number) {
    this.tintMode = mode
    return this
  }),
  // Feature 021: obstacle pieces are mirrored with setFlipX.
  flipX: false,
  setFlipX: vi.fn(function (this: { flipX: boolean }, value: boolean) {
    this.flipX = value
    return this
  }),
  setTexture: vi.fn().mockReturnThis(),
  // Feature 025: filters exist after enableFilters; addGlow returns one filter stub per call.
  filters: null as SpriteFiltersStub | null,
  enableFilters: vi.fn(function (this: { filters: SpriteFiltersStub | null }) {
    this.filters = { internal: { addGlow: vi.fn(() => createGlowFilterStub()) } }
    return this
  }),
  // Like Phaser 4.0.0's clearTint: white tint and the multiply mode (0) again (feature 040
  // Revision 1: the Hunter's Volley arrow's fill must not stay on a later plain arrow).
  clearTint: vi.fn(function (this: { tint: number; tintMode: number }) {
    this.tint = 0xffffff
    this.tintMode = 0
    return this
  }),
  setAlpha: vi.fn(function (this: { alpha: number }, value: number) {
    this.alpha = value
    return this
  }),
  setRotation: vi.fn(function (this: { rotation: number }, value: number) {
    this.rotation = value
    return this
  }),
  setOrigin: vi.fn(function (this: { originX: number; originY: number }, ox: number, oy?: number) {
    this.originX = ox
    this.originY = oy ?? ox
    return this
  }),
  setFrame: vi.fn(function (this: { frameName: string | undefined }, name: string) {
    this.frameName = name
    return this
  }),
  setBlendMode: vi.fn(function (this: { blendMode: number }, mode: number) {
    this.blendMode = mode
    return this
  }),
  // Feature 020: the screen-fixed pollen and vignette
  scrollFactorX: 1,
  scrollFactorY: 1,
  displayWidth: 0,
  displayHeight: 0,
  setScrollFactor: vi.fn(function (
    this: { scrollFactorX: number; scrollFactorY: number },
    fx: number,
    fy?: number
  ) {
    this.scrollFactorX = fx
    this.scrollFactorY = fy ?? fx
    return this
  }),
  setDisplaySize: vi.fn(function (
    this: { displayWidth: number; displayHeight: number },
    width: number,
    height: number
  ) {
    this.displayWidth = width
    this.displayHeight = height
    return this
  }),
  setVelocity: vi.fn().mockReturnThis(),
  setDataEnabled: vi.fn().mockReturnThis(),
  setData: vi.fn().mockReturnThis(),
  getData: vi.fn(() => undefined),
  destroy: vi.fn(),
  body: {
    enable: true,
    // Feature 040 Revision 1: Arcade's body centre, which the Hunter's Volley trails follow (a
    // test moves it by hand; the stub never moves it).
    center: { x, y },
    velocity: { x: 0, y: 0 },
    setVelocity: vi.fn().mockReturnThis(),
    setEnable: vi.fn(),
    setSize: vi.fn().mockReturnThis(),
    setCircle: vi.fn().mockReturnThis(),
    setAllowGravity: vi.fn().mockReturnThis(),
    setImmovable: vi.fn().mockReturnThis(),
    setCollideWorldBounds: vi.fn().mockReturnThis(),
  },
  anims: {
    play: vi.fn().mockReturnThis(),
    stop: vi.fn().mockReturnThis(),
    currentAnim: null,
  },
})

// ─── Player stub ─────────────────────────────────────────────────────────────
export interface PlayerStub {
  x: number
  y: number
  hp: number
  maxHp: number
  level: number
  xp: number
  atk: number
  attackSpeed: number
  critChance: number
  /** Feature 036: the chance every crit roll uses (the capped crit chance). */
  critRollChance: number
  critDmg: number
  heroId: string
  sprite: { x: number; y: number }
  pickupRadius: number
  container: { x: number; y: number }
  getWorldPosition: ReturnType<typeof vi.fn>
  playAttack: ReturnType<typeof vi.fn>
  // Feature 040 T012: writes the hero's unit aim into `out` (no allocation per swing)
  writeAimDirection: ReturnType<typeof vi.fn>
  takeDamage: ReturnType<typeof vi.fn>
  // Feature 018: writes the beam start into `out`; false = the hero holds no weapon with one
  writeBeamStart: ReturnType<typeof vi.fn>
  // Feature 019: writes the bow's arrow start into `out`; false = the hero holds no weapon with one
  writeArrowStart: ReturnType<typeof vi.fn>
  getFacing: ReturnType<typeof vi.fn<() => 1 | -1>> // feature 023: 1 = right, -1 = left
}

/** A `writeAimDirection` stub that writes `aim` into the caller's object (feature 040 T012). */
export const aimWriter = (aim: { readonly x: number; readonly y: number }) =>
  vi.fn((out: { x: number; y: number }) => {
    out.x = aim.x
    out.y = aim.y
  })

export const createPlayerStub = (overrides: Partial<PlayerStub> = {}): PlayerStub => {
  const base: PlayerStub = {
    x: 0,
    y: 0,
    hp: 100,
    maxHp: 100,
    level: 1,
    xp: 0,
    atk: 10,
    attackSpeed: 1,
    critChance: 0,
    critRollChance: 0,
    critDmg: 2,
    heroId: "warrior",
    sprite: { x: 0, y: 0 },
    pickupRadius: 80,
    container: { x: 0, y: 0 },
    getWorldPosition: vi.fn(() => ({ x: 0, y: 0 })),
    playAttack: vi.fn(),
    writeAimDirection: aimWriter({ x: 1, y: 0 }),
    takeDamage: vi.fn(),
    writeBeamStart: vi.fn(() => false),
    writeArrowStart: vi.fn(() => false),
    getFacing: vi.fn((): 1 | -1 => 1),
  }
  // A key given as `undefined` keeps its default (a test helper may forward an unset option).
  const definedOverrides = Object.fromEntries(
    Object.entries(overrides).filter(([, value]) => value !== undefined)
  ) as Partial<PlayerStub>
  // The roll chance follows the stub's own crit chance unless a test sets it apart
  return {
    ...base,
    critRollChance: capCritChance(definedOverrides.critChance ?? 0),
    ...definedOverrides,
  }
}

// ─── Enemy stub (minimal Targetable-compatible shape) ─────────────────────────
export interface EnemyStub {
  alive: boolean
  sprite: { x: number; y: number }
  /**
   * Feature 040 Revision 3 (research R23): like Enemy.spawnCount, so the stub is a LockableTarget
   * the bow can lock its volley arrows on. A test raises it to act out a re-spawn of the slot.
   */
  spawnCount: number
  hp: number
  takeDamage: ReturnType<typeof vi.fn>
  applyKnockback?: ReturnType<typeof vi.fn>
}

export const createEnemyStub = (x = 0, y = 0, alive = true): EnemyStub => ({
  alive,
  sprite: { x, y },
  spawnCount: 1,
  hp: 10,
  takeDamage: vi.fn(() => false), // returns true when lethal
  applyKnockback: vi.fn(),
})

// ─── Pool stub ────────────────────────────────────────────────────────────────
export interface PoolStub<T> {
  all: T[]
  group: GroupStub
  acquire: ReturnType<typeof vi.fn>
  release: ReturnType<typeof vi.fn>
  releaseAll: ReturnType<typeof vi.fn>
  forEach: ReturnType<typeof vi.fn>
  countAlive: ReturnType<typeof vi.fn>
}

export const createEnemyPoolStub = (enemies: EnemyStub[] = []): PoolStub<EnemyStub> => {
  const group = createGroupStub()
  return {
    all: enemies,
    group,
    acquire: vi.fn(() => enemies.find((e) => !e.alive) ?? null),
    release: vi.fn((e: EnemyStub) => {
      e.alive = false
    }),
    releaseAll: vi.fn(() =>
      enemies.forEach((e) => {
        e.alive = false
      })
    ),
    forEach: vi.fn((cb: (e: EnemyStub) => void) => enemies.filter((e) => e.alive).forEach(cb)),
    countAlive: vi.fn(() => enemies.filter((e) => e.alive).length),
  }
}

export interface ProjectileStub {
  alive: boolean
  sprite: { x: number; y: number }
  fire: ReturnType<typeof vi.fn>
}

export const createProjectilePoolStub = (): {
  acquire: ReturnType<typeof vi.fn>
  releaseAll: ReturnType<typeof vi.fn>
} => {
  const projectile: ProjectileStub = {
    alive: false,
    sprite: { x: 0, y: 0 },
    fire: vi.fn(),
  }
  return {
    acquire: vi.fn(() => projectile),
    releaseAll: vi.fn(),
  }
}

// ─── Weapon info factory ──────────────────────────────────────────────────────
export const createWeaponInfo = (
  weaponType: WeaponType = "bow",
  overrides: Partial<EquippedWeaponInfo> = {}
): EquippedWeaponInfo => ({
  weaponType,
  damage: 10,
  cooldown: 1000,
  range: 300,
  ...overrides,
})

// Feature 027 T021: counts the calls that create something (game objects, timers, tweens, textures)
// on a scene stub, so a test can prove that nothing is created after construction (SC-007).

type MockCounter = { mock?: { calls: unknown[] } }

const sumMockCalls = (holder: object | undefined, skipNames: readonly string[] = []): number => {
  if (!holder) return 0
  let total = 0
  for (const [name, member] of Object.entries(holder)) {
    if (skipNames.includes(name)) continue
    total += (member as MockCounter)?.mock?.calls.length ?? 0
  }
  return total
}

/** Texture lookups that create nothing. */
const TEXTURE_LOOKUPS = ["exists", "getFrame", "get"] as const

/**
 * The number of creating calls made on the scene so far: `add.*`, `make.*`, `tweens.add`,
 * `time.delayedCall` / `time.addEvent` and every texture call that is not a lookup.
 */
export const countSceneCreations = (scene: object): number => {
  const stub = scene as Partial<SceneStub>
  return (
    sumMockCalls(stub.add) +
    sumMockCalls(stub.make) +
    (stub.tweens?.add.mock.calls.length ?? 0) +
    (stub.time?.delayedCall.mock.calls.length ?? 0) +
    (stub.time?.addEvent.mock.calls.length ?? 0) +
    sumMockCalls(stub.textures, TEXTURE_LOOKUPS)
  )
}
