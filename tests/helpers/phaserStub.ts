import { vi } from "vitest"
import type { WeaponType } from "@/types/item"
import type { EquippedWeaponInfo } from "@/types/events"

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
    __timers: TimerStub[]
    /** Advance all registered timer events by `ms` milliseconds. */
    __tick: (ms: number) => void
    /** Fire all looping timers once, regardless of elapsed time. */
    __fireAll: () => void
  }
  tweens: {
    add: ReturnType<typeof vi.fn>
  }
  physics: {
    add: {
      group: ReturnType<typeof vi.fn>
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
    sprite: ReturnType<typeof vi.fn>
    text: ReturnType<typeof vi.fn>
  }
  cameras: {
    main: {
      width: number
      height: number
      worldView: { left: number; right: number; top: number; bottom: number }
    }
  }
  sys: {
    game: { renderer: { type: number } }
  }
}

export const createSceneStub = (): SceneStub => {
  const timers: TimerStub[] = []

  const timeStub = {
    addEvent: vi.fn((cfg: {
      delay: number
      callback: () => void
      loop?: boolean
      callbackScope?: unknown
    }) => {
      const timer: TimerStub = {
        delay: cfg.delay,
        loop: !!cfg.loop,
        remove: vi.fn(),
        fire: () => cfg.callback(),
      }
      timers.push(timer)
      return timer
    }),
    __timers: timers,
    __tick: (ms: number) => {
      timers.forEach((t) => {
        if (t.delay <= ms) t.fire()
      })
    },
    __fireAll: () => {
      timers.forEach((t) => t.fire())
    },
  }

  return {
    scene: {
      pause: vi.fn(),
      resume: vi.fn(),
      restart: vi.fn(),
      isActive: vi.fn(() => true),
    },
    time: timeStub,
    tweens: {
      // Immediately invoke onComplete so animations don't block tests.
      add: vi.fn((cfg?: { onComplete?: () => void }) => {
        cfg?.onComplete?.()
        return { remove: vi.fn() }
      }),
    },
    physics: {
      add: {
        group: vi.fn(() => createGroupStub()),
      },
    },
    events: {
      on: vi.fn(),
      off: vi.fn(),
      emit: vi.fn(),
    },
    add: {
      container: vi.fn(() => ({ add: vi.fn(), setVisible: vi.fn(), destroy: vi.fn() })),
      graphics: vi.fn(() => ({
        fillStyle: vi.fn().mockReturnThis(),
        fillCircle: vi.fn().mockReturnThis(),
        fillRect: vi.fn().mockReturnThis(),
        fillPath: vi.fn().mockReturnThis(),
        strokeCircle: vi.fn().mockReturnThis(),
        strokeRect: vi.fn().mockReturnThis(),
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
        setDepth: vi.fn().mockReturnThis(),
        setAlpha: vi.fn().mockReturnThis(),
        setPosition: vi.fn().mockReturnThis(),
        destroy: vi.fn(),
      })),
      sprite: vi.fn(() => createSpriteStub()),
      text: vi.fn(() => ({ setText: vi.fn(), destroy: vi.fn(), setVisible: vi.fn() })),
    },
    cameras: {
      main: {
        width: 800,
        height: 600,
        worldView: { left: -400, right: 400, top: -300, bottom: 300 },
      },
    },
    sys: {
      game: { renderer: { type: 2 /* WebGL */ } },
    },
  }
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
export const createSpriteStub = (x = 0, y = 0) => ({
  x,
  y,
  active: true,
  visible: true,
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
  setVelocity: vi.fn().mockReturnThis(),
  setData: vi.fn().mockReturnThis(),
  getData: vi.fn(() => undefined),
  destroy: vi.fn(),
  body: {
    enable: true,
    velocity: { x: 0, y: 0 },
    setVelocity: vi.fn(),
    setEnable: vi.fn(),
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
  critDmg: number
  heroId: string
  sprite: { x: number; y: number }
  getWorldPosition: ReturnType<typeof vi.fn>
  playAttack: ReturnType<typeof vi.fn>
  takeDamage: ReturnType<typeof vi.fn>
}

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
    critDmg: 2,
    heroId: "warrior",
    sprite: { x: 0, y: 0 },
    getWorldPosition: vi.fn(() => ({ x: 0, y: 0 })),
    playAttack: vi.fn(),
    takeDamage: vi.fn(),
  }
  return { ...base, ...overrides }
}

// ─── Enemy stub (minimal Targetable-compatible shape) ─────────────────────────
export interface EnemyStub {
  alive: boolean
  sprite: { x: number; y: number }
  hp: number
  takeDamage: ReturnType<typeof vi.fn>
  applyKnockback?: ReturnType<typeof vi.fn>
}

export const createEnemyStub = (x = 0, y = 0, alive = true): EnemyStub => ({
  alive,
  sprite: { x, y },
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
    release: vi.fn((e: EnemyStub) => { e.alive = false }),
    releaseAll: vi.fn(() => enemies.forEach((e) => { e.alive = false })),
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
