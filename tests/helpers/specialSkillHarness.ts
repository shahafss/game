import { vi } from "vitest"
import { SpecialSkillSystem } from "@/game/systems/SpecialSkillSystem"
import { phaserBridge } from "@/game/PhaserBridge"
import type { EnemyStub } from "tests/helpers/phaserStub"
import {
  createSceneStub,
  createPlayerStub,
  createEnemyPoolStub,
  createProjectilePoolStub,
} from "tests/helpers/phaserStub"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import type { Rng } from "@/data/rng"
import { makeTestRng } from "./runRandomFixture"

// Feature 027 T004: the stub builder shared by SpecialSkillSystem.spec.ts and the per-skill specs in
// tests/unit/systems/skills/. It builds the real SpecialSkillSystem (which builds the hero's skill
// class) on a scene stub, so each skill spec keeps driving its skill through the production wiring.

export const MAGE_COOLDOWN_MS = 5000

export type SpyFn = ReturnType<typeof vi.fn>

/** An enemy stub with the physics body and damage hook the Void Blink code touches. */
export interface BlinkEnemyStub extends EnemyStub {
  sprite: { x: number; y: number; body: { velocity: { x: number; y: number }; setVelocity: SpyFn } }
  applyDamage: SpyFn
}

/**
 * A live projectile with a physics body (feature 039 T007): the Void Blink regression checks that
 * nothing changes its velocity.
 */
export interface BlinkProjectileStub {
  alive: boolean
  sprite: { x: number; y: number; body: { velocity: { x: number; y: number }; setVelocity: SpyFn } }
}

/** A boss stub for the area hit: a sprite centre and a damage hook. */
export interface BossHitStub {
  alive: boolean
  sprite: { x: number; y: number; body: { velocity: { x: number; y: number }; setVelocity: SpyFn } }
  applyDamage: SpyFn
}

/** A graphics stub that remembers the state the code sets on it. */
export interface GraphicsStub {
  x: number
  y: number
  scaleX: number
  scaleY: number
  alpha: number
  depth: number
  visible: boolean
  setScale: SpyFn
  setAlpha: SpyFn
  setDepth: SpyFn
  setPosition: SpyFn
  setVisible: SpyFn
  destroy: SpyFn
  lineStyle: SpyFn
  fillStyle: SpyFn
  strokeCircle: SpyFn
  fillCircle: SpyFn
}

const createStatefulGraphicsStub = (base: object): GraphicsStub => {
  const stub = {
    ...base,
    x: 0,
    y: 0,
    scaleX: 1,
    scaleY: 1,
    alpha: 1,
    depth: 0,
    visible: true,
    setScale: vi.fn(function (this: GraphicsStub, scaleX: number, scaleY?: number) {
      this.scaleX = scaleX
      this.scaleY = scaleY ?? scaleX
      return this
    }),
    setAlpha: vi.fn(function (this: GraphicsStub, alpha: number) {
      this.alpha = alpha
      return this
    }),
    setDepth: vi.fn(function (this: GraphicsStub, depth: number) {
      this.depth = depth
      return this
    }),
    setPosition: vi.fn(function (this: GraphicsStub, x: number, y: number) {
      this.x = x
      this.y = y
      return this
    }),
    setVisible: vi.fn(function (this: GraphicsStub, visible: boolean) {
      this.visible = visible
      return this
    }),
  }
  return stub as unknown as GraphicsStub
}

/** Where the held bow's centre is, relative to the hero, in the harness player. */
export const HELD_BOW_POINT = { x: 12, y: -6 }

/** The Archer's thrown bow sprite: position, rotation and visibility, as the Storm writes them. */
export interface ThrownBowStub {
  x: number
  y: number
  rotation: number
  visible: boolean
  setVisible: SpyFn
}

const createThrownBowStub = (): ThrownBowStub => {
  const stub: ThrownBowStub = {
    x: 0,
    y: 0,
    rotation: 0,
    visible: false,
    setVisible: vi.fn((visible: boolean) => {
      stub.visible = visible
      return stub
    }),
  }
  return stub
}

/** The visible world area around the player: a 390x844 phone view centred on (0, 0). */
export const WORLD_VIEW = { left: -195, right: 195, top: -422, bottom: 422 }

export const makeSystem = (
  heroId = "warrior",
  enemies: BlinkEnemyStub[] = [],
  random: Rng = makeTestRng("skills"),
  skillCooldownReduction = 0,
  bosses: BossHitStub[] = [],
  projectiles: BlinkProjectileStub[] = []
) => {
  const sceneBase = createSceneStub()
  // Every graphics object the system creates, in creation order. The stub keeps the state the
  // code sets (position, scale, alpha, depth, visibility), so a test reads it back. The Void Blink
  // builds its circle first and its departure flash second (feature 027).
  const graphicsStubs: GraphicsStub[] = []
  const scene = {
    ...sceneBase,
    add: {
      ...sceneBase.add,
      graphics: vi.fn(() => {
        const graphicsStub = createStatefulGraphicsStub((sceneBase.add.graphics as () => object)())
        graphicsStubs.push(graphicsStub)
        return graphicsStub
      }),
    },
    cameras: {
      main: { ...sceneBase.cameras.main, worldView: { ...WORLD_VIEW }, shake: vi.fn() },
    },
    // Any tween a test code path adds completes at once. The skills add none per cast (T021 checks).
    tweens: {
      add: vi.fn((config?: { onComplete?: () => void }) => {
        config?.onComplete?.()
        return { stop: vi.fn(), remove: vi.fn() }
      }),
    },
    // No skill schedules a timer per cast (T021 checks); a stray call runs at once.
    time: {
      ...sceneBase.time,
      delayedCall: vi.fn((_delayMs: number, callback: () => void) => callback()),
    },
    input: { once: vi.fn(), off: vi.fn() },
  }
  const player = {
    ...createPlayerStub({ heroId }),
    container: {
      x: 0,
      y: 0,
      setPosition: vi.fn(),
      body: { setVelocity: vi.fn() },
    },
    // The rig calls the skills make (Player, feature 027): the Storm's release point defaults to a
    // held weapon at (12, -6); a test sets writeWeaponLocalPoint to return false for no weapon.
    playSkillClip: vi.fn(),
    endSkillClip: vi.fn(),
    setWeaponHidden: vi.fn(),
    setLift: vi.fn(),
    writeWeaponLocalPoint: vi.fn((_u: number, _v: number, out: { x: number; y: number }) => {
      out.x = HELD_BOW_POINT.x
      out.y = HELD_BOW_POINT.y
      return true
    }),
    thrownWeapon: createThrownBowStub(),
  }
  const enemyPool = createEnemyPoolStub(enemies)
  const projectilePool = { ...createProjectilePoolStub(), pool: { all: projectiles } }
  const onEnemyKilled = vi.fn()
  const onBossKilled = vi.fn()
  const onDamageDealt = vi.fn()
  // Feature 039 T007: RunScene mirrors the Blink's time scale through this (research R4).
  const onTimeScaleChange = vi.fn()

  const system = new SpecialSkillSystem(
    scene as unknown as Phaser.Scene,
    player as unknown as Player,
    enemyPool as unknown as EnemyPool,
    { allBosses: bosses } as unknown as ConstructorParameters<typeof SpecialSkillSystem>[3],
    projectilePool as unknown as ProjectilePool,
    { onEnemyKilled, onBossKilled, onDamageDealt },
    random,
    skillCooldownReduction,
    onTimeScaleChange
  )
  system.wireCommand()
  const cooldownSpy = spyOnBridge("run:special-cooldown")

  const useSkill = (): void => phaserBridge.emit("cmd:use-special-skill", {})

  return {
    system,
    scene,
    player,
    projectilePool,
    cooldownSpy,
    useSkill,
    graphicsStubs,
    onEnemyKilled,
    onBossKilled,
    onDamageDealt,
    onTimeScaleChange,
  }
}
