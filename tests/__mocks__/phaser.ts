/* eslint-disable @typescript-eslint/no-namespace, @typescript-eslint/no-empty-object-type */
/**
 * Phaser module mock for Vitest unit tests.
 *
 * Unit tests never boot a real Phaser.Game — they test pure logic (systems,
 * composables, utilities) using stub objects defined in phaserStub.ts.
 * This mock prevents Phaser's module-level canvas detection code from running
 * in happy-dom and throwing due to missing WebGL/2D context support.
 *
 * Every export is a no-op stub or empty class. If a test imports a symbol
 * that isn't mocked here, TypeScript will error at compile time, which is
 * intentional — add the stub rather than importing real Phaser.
 */
export default {}

export const WEBGL = 1
export const CANVAS = 0
export const AUTO = 2

export class Game {
  scene = {
    start: () => {},
    stop: () => {},
    pause: () => {},
    resume: () => {},
    isActive: () => false,
  }
  destroy(_removeCanvas: boolean) {}
}

export class Scene {
  scene = {
    pause: () => {},
    resume: () => {},
    restart: () => {},
    isActive: () => true,
  }
  time = { addEvent: () => ({ remove: () => {} }) }
  tweens = { add: () => {} }
  physics = { add: { group: () => ({ getChildren: () => [] }) } }
  events = { on: () => {}, off: () => {}, emit: () => {} }
  add = { container: () => ({}), graphics: () => ({}), sprite: () => ({}), text: () => ({}) }
  cameras = { main: { width: 800, height: 600 } }
  sys = { game: { renderer: { type: 1 } } }
}

export const Input = {
  Keyboard: {
    KeyCodes: { W: 87, A: 65, S: 83, D: 68, UP: 38, DOWN: 40, LEFT: 37, RIGHT: 39, SPACE: 32 },
  },
}

export const Scale = { RESIZE: 0, CENTER_BOTH: 0 }

// Named `Math` to mirror `Phaser.Math`; use `globalThis.Math` inside to avoid shadowing.
export const Math = {
  Clamp: (value: number, min: number, max: number): number =>
    globalThis.Math.min(globalThis.Math.max(value, min), max),
  // Feature 020: the stage look's fallback ground draws specks with it (visual-only random).
  Between: (min: number, max: number): number =>
    globalThis.Math.floor(globalThis.Math.random() * (max - min + 1)) + min,
}

export namespace Physics {
  export namespace Arcade {
    export class Sprite {}
    export class Group {}
    export class Body {}
  }
}

export namespace GameObjects {
  export class Container {
    scaleX = 1
    add() {}
    setPosition() {}
    setVisible() {}
    destroy() {}
  }
  export class Sprite {
    x = 0
    y = 0
    setActive() {
      return this
    }
    setVisible() {
      return this
    }
    destroy() {}
  }
  export class Graphics {
    fillStyle() {
      return this
    }
    fillCircle() {
      return this
    }
    fillRect() {
      return this
    }
    strokeCircle() {
      return this
    }
    strokeRect() {
      return this
    }
    lineStyle() {
      return this
    }
    lineBetween() {
      return this
    }
    clear() {
      return this
    }
    destroy() {}
    setDepth() {
      return this
    }
    setAlpha() {
      return this
    }
  }
  export class Text {
    setText() {}
    setVisible() {}
    destroy() {}
  }
}

export namespace Types {
  export namespace Core {
    export interface GameConfig {}
  }
}

// Phaser blend modes (only the ones the effects code uses; feature 018).
export const BlendModes = { NORMAL: 0, ADD: 1 }

// Phaser 4 tint modes (only the ones the hero code uses).
export const TintModes = { MULTIPLY: 0, FILL: 1 }

// Feature 021: the scene events RunScene's obstacle pass listens to (and the teardown ones).
export const Scenes = {
  Events: { POST_UPDATE: "postupdate", SHUTDOWN: "shutdown", DESTROY: "destroy" },
}

// Feature 029: PhaserBridge drops the game-wide animation listeners before it stops RunScene.
// The value is the real event name.
export const Animations = { Events: { REMOVE_ANIMATION: "removeanimation" } }
