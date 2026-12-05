import { describe, expect, it, vi } from "vitest"
import { createCamerasStub, createHealPickupsStub } from "tests/helpers/healPickupsStub"
import { RunScene } from "@/game/scenes/RunScene"
import { BasicAttackSystem } from "@/game/systems/BasicAttackSystem"
import { LightningEffectSystem } from "@/game/systems/LightningEffectSystem"
import type { AttackContext } from "@/game/systems/attacks/AttackStrategy"
import {
  VOID_LIGHTNING_TEXTURE_KEY,
  VOID_SHADOW_TEXTURE_KEY,
} from "@/game/effects/voidLightningTextures"
import {
  VOLLEY_GLOW_TEXTURE_KEY,
  VOLLEY_TRAIL_TEXTURE_KEY,
  VolleyTrailSystem,
} from "@/game/systems/VolleyTrailSystem"
import { SwordSlashSystem } from "@/game/systems/SwordSlashSystem"
import {
  INFERNO_EMBER_TEXTURE_KEY,
  INFERNO_SHADOW_TEXTURE_KEY,
  INFERNO_SLASH_TEXTURE_KEY,
} from "@/game/effects/infernoSlashTextures"
import { RunLootLedger } from "@/game/systems/RunLootLedger"
import { createTouchWindowState } from "@/game/util/touchDamage"
import {
  INFERNO_EMBER_POOL_SIZE,
  INFERNO_SHADOW_POOL_SIZE,
  VOID_BEAM_SHADOW_POOL_SIZE,
  VOID_HALO_SHADOW_POOL_SIZE,
  VOLLEY_ARROW_POOL_SIZE,
} from "@/data/effectArt.config"
import type { RunEndOutcome } from "@/types/api"
import type { WeaponType } from "@/types/item"
import { createSceneStub } from "tests/helpers/phaserStub"

// Feature 027 T015 wiring: RunScene hands the basic attack an `isSuppressed` probe that reads
// `specialSkills.isWeaponOut`, so the Archer stops shooting while the Storm's bow is out.

describe("RunScene basic-attack wiring (feature 027)", () => {
  it("suppresses the basic attack exactly while the Storm's bow is out", () => {
    const specialSkills = { isWeaponOut: false }
    const scene = Object.create(RunScene.prototype) as Record<string, unknown>
    Object.assign(scene, {
      waitingForStart: true,
      input$: { setCapture: vi.fn() },
      currentResumeSnapshot: null,
      currentWeaponInfo: { weaponType: "bow", damage: 1, cooldown: 1000, range: 260 },
      runRandom: { streams: { combat: () => 0.5 } },
      specialSkills,
      player: { heroId: "archer" },
      // Stops beginRun right after the basic attack is built. Feature 038 (research R1): beginRun
      // no longer reads the bridge cache (readLoadout), so the stop is the next call, emitHpNow.
      emitHpNow: () => {
        throw new Error("stop after the basic attack")
      },
    })

    expect(() => (scene as unknown as { beginRun: () => void }).beginRun()).toThrow("stop after")

    // The real system keeps the context RunScene gave it.
    const context = (scene.basicAttack as unknown as { ctx: { isSuppressed?: () => boolean } }).ctx
    const isSuppressed = context.isSuppressed
    expect(scene.basicAttack).toBeInstanceOf(BasicAttackSystem)
    expect(isSuppressed).toBeTypeOf("function")
    expect(isSuppressed?.()).toBe(false)
    specialSkills.isWeaponOut = true
    expect(isSuppressed?.()).toBe(true)
  })
})

// Feature 040 T007 (research R7): the basic attack reads the card level through a getter on the
// director, on every attack, so it does not matter that the director is built first.
describe("RunScene basic-attack wiring: the card level (feature 040)", () => {
  it("the basic attack's cardLevel() returns the director's basicCardLevel", () => {
    const levelUpDir = { basicCardLevel: 1 }
    const scene = Object.create(RunScene.prototype) as Record<string, unknown>
    Object.assign(scene, {
      waitingForStart: true,
      input$: { setCapture: vi.fn() },
      currentResumeSnapshot: null,
      currentWeaponInfo: { weaponType: "staff", damage: 1, cooldown: 1000, range: 260 },
      runRandom: { streams: { combat: () => 0.5 } },
      specialSkills: { isWeaponOut: false },
      player: { heroId: "mage" },
      levelUpDir,
      emitHpNow: () => {
        throw new Error("stop after the basic attack")
      },
    })

    expect(() => (scene as unknown as { beginRun: () => void }).beginRun()).toThrow("stop after")

    const system = scene.basicAttack as unknown as {
      ctx: { cardLevel?: () => number }
      attackCtx: AttackContext
    }
    expect(system.ctx.cardLevel).toBeTypeOf("function")
    expect(system.ctx.cardLevel?.()).toBe(1)
    levelUpDir.basicCardLevel = 3
    expect(system.ctx.cardLevel?.()).toBe(3)
    // The strategies see the same level on their context.
    expect(system.attackCtx.cardLevel()).toBe(3)
    levelUpDir.basicCardLevel = 5
    expect(system.attackCtx.cardLevel()).toBe(5)
  })
})

// Feature 040 Revision 1 T019 (research "Revision 1, plan-review round 2": only the run that needs
// them): RunScene builds the staff's lightning with the Void Storm shadow pools (and so the void
// textures) only on a Chain Lightning run; any other run passes 0 + 0.
describe("RunScene staff lightning: void shadows only on a Chain Lightning run (feature 040 Revision 1)", () => {
  const buildLightning = (options: {
    heroId: string
    startWeapon: WeaponType | null
    resumeWeapon?: WeaponType
  }) => {
    const stub = createSceneStub()
    const scene = Object.create(RunScene.prototype) as Record<string, unknown>
    Object.assign(scene, {
      add: stub.add,
      make: stub.make,
      textures: stub.textures,
      player: { heroId: options.heroId },
      currentWeaponInfo: options.startWeapon
        ? { weaponType: options.startWeapon, damage: 1, cooldown: 1000, range: 260 }
        : null,
      currentResumeSnapshot: options.resumeWeapon
        ? {
            equippedWeapon: {
              weaponType: options.resumeWeapon,
              damage: 1,
              cooldown: 1000,
              range: 260,
            },
          }
        : null,
    })
    const lightning = (
      scene as unknown as { createStaffLightning: () => LightningEffectSystem }
    ).createStaffLightning()
    const shadowImages = stub.add.image.mock.calls.filter(
      (call) => call[2] === VOID_SHADOW_TEXTURE_KEY
    ).length
    const voidCanvases = stub.textures.createCanvas.mock.calls.filter(
      (call) => call[0] === VOID_LIGHTNING_TEXTURE_KEY
    ).length
    return { lightning, shadowImages, voidCanvases }
  }

  it.each([
    ["warrior", "sword"],
    ["archer", "bow"],
  ] as const)("a %s run builds no shadow images and no void texture", (heroId, weapon) => {
    const { lightning, shadowImages, voidCanvases } = buildLightning({
      heroId,
      startWeapon: weapon,
    })

    expect(lightning).toBeInstanceOf(LightningEffectSystem)
    expect(shadowImages).toBe(0)
    expect(voidCanvases).toBe(0)
  })

  it("a Mage with the staff (a Chain Lightning run) builds 32 + 32 shadows and the void texture", () => {
    const { shadowImages, voidCanvases } = buildLightning({ heroId: "mage", startWeapon: "staff" })

    expect(shadowImages).toBe(VOID_BEAM_SHADOW_POOL_SIZE + VOID_HALO_SHADOW_POOL_SIZE)
    expect(voidCanvases).toBe(1)
  })

  it("a Mage with fists (no card) builds no shadows", () => {
    expect(buildLightning({ heroId: "mage", startWeapon: null }).shadowImages).toBe(0)
    expect(buildLightning({ heroId: "mage", startWeapon: "none" }).shadowImages).toBe(0)
  })

  it("a resumed run's saved weapon decides, as for the director's card", () => {
    const resumedWithStaff = buildLightning({
      heroId: "mage",
      startWeapon: null,
      resumeWeapon: "staff",
    })

    expect(resumedWithStaff.shadowImages).toBe(
      VOID_BEAM_SHADOW_POOL_SIZE + VOID_HALO_SHADOW_POOL_SIZE
    )
  })
})

// Feature 040 Revision 2 T026 (research R20 "Pools"): RunScene builds the sword's slash system with
// `swordSlashPoolSizes` of the run's card, so the Trinity Slash embers and ground shadows, and with
// them the inferno textures, exist only on a Cleave run; any other run passes 0 + 0. The run's card
// is found as for the director (the resume snapshot's weapon wins over the start weapon).
describe("RunScene sword slashes: inferno pools only on a Cleave run (feature 040 Revision 2)", () => {
  const buildSwordSlashes = (options: {
    heroId: string
    startWeapon: WeaponType | null
    resumeWeapon?: WeaponType
  }) => {
    const stub = createSceneStub()
    const scene = Object.create(RunScene.prototype) as Record<string, unknown>
    Object.assign(scene, {
      add: stub.add,
      make: stub.make,
      textures: stub.textures,
      player: { heroId: options.heroId },
      currentWeaponInfo: options.startWeapon
        ? { weaponType: options.startWeapon, damage: 1, cooldown: 1000, range: 260 }
        : null,
      currentResumeSnapshot: options.resumeWeapon
        ? {
            equippedWeapon: {
              weaponType: options.resumeWeapon,
              damage: 1,
              cooldown: 1000,
              range: 260,
            },
          }
        : null,
    })
    const swordSlashes = (
      scene as unknown as { createSwordSlashes: () => SwordSlashSystem }
    ).createSwordSlashes()
    const emberImages = stub.add.image.mock.calls.filter(
      (call) => call[2] === INFERNO_EMBER_TEXTURE_KEY
    ).length
    const shadowImages = stub.add.image.mock.calls.filter(
      (call) => call[2] === INFERNO_SHADOW_TEXTURE_KEY
    ).length
    const infernoCanvases = stub.textures.createCanvas.mock.calls.filter(
      (call) => call[0] === INFERNO_SLASH_TEXTURE_KEY
    ).length
    // The stub reports a code-drawn texture only once it was made
    const infernoTextures = [
      INFERNO_SLASH_TEXTURE_KEY,
      INFERNO_EMBER_TEXTURE_KEY,
      INFERNO_SHADOW_TEXTURE_KEY,
    ].filter((key) =>
      (stub.textures.exists as unknown as (textureKey: string) => boolean)(key)
    ).length
    return { swordSlashes, emberImages, shadowImages, infernoCanvases, infernoTextures }
  }

  it("a Warrior with the sword (a Cleave run) builds 144 embers, 12 shadows and the inferno textures", () => {
    const { swordSlashes, emberImages, shadowImages, infernoCanvases, infernoTextures } =
      buildSwordSlashes({ heroId: "warrior", startWeapon: "sword" })

    expect(swordSlashes).toBeInstanceOf(SwordSlashSystem)
    expect(emberImages).toBe(INFERNO_EMBER_POOL_SIZE)
    expect(shadowImages).toBe(INFERNO_SHADOW_POOL_SIZE)
    expect(infernoCanvases).toBe(1)
    expect(infernoTextures).toBe(3)
  })

  it.each([
    ["mage", "staff"],
    ["archer", "bow"],
    ["warrior", null],
    ["warrior", "none"],
  ] as const)(
    "a %s run with %s builds no ember or shadow images and no inferno texture",
    (heroId, weapon) => {
      const { swordSlashes, emberImages, shadowImages, infernoCanvases, infernoTextures } =
        buildSwordSlashes({ heroId, startWeapon: weapon })

      // The slash system itself is built on every run, as before
      expect(swordSlashes).toBeInstanceOf(SwordSlashSystem)
      expect(emberImages).toBe(0)
      expect(shadowImages).toBe(0)
      expect(infernoCanvases).toBe(0)
      expect(infernoTextures).toBe(0)
    }
  )

  it("a resumed run's saved weapon decides, as for the director's card", () => {
    const resumedWithSword = buildSwordSlashes({
      heroId: "warrior",
      startWeapon: null,
      resumeWeapon: "sword",
    })

    expect(resumedWithSword.emberImages).toBe(INFERNO_EMBER_POOL_SIZE)
    expect(resumedWithSword.shadowImages).toBe(INFERNO_SHADOW_POOL_SIZE)
  })
})

// Feature 040 Revision 1 T020 (research R17 and "Revision 1, plan-review round 2": only the run that
// needs them; wiring): RunScene builds the Hunter's Volley glow, trail and sparkles only on a
// Multishot run and hands them to the basic attack's context; it updates them with game time in
// the main loop and in the victory collect (not while the hero dies: the arrows freeze then, so the
// trails freeze with them) and clears them at both effect clear sites (run end and teardown).
describe("RunScene volley trails: only on a Multishot run (feature 040 Revision 1)", () => {
  const buildVolleyTrails = (options: {
    heroId: string
    startWeapon: WeaponType | null
    resumeWeapon?: WeaponType
  }) => {
    const stub = createSceneStub()
    const scene = Object.create(RunScene.prototype) as Record<string, unknown>
    Object.assign(scene, {
      add: stub.add,
      make: stub.make,
      textures: stub.textures,
      player: { heroId: options.heroId },
      currentWeaponInfo: options.startWeapon
        ? { weaponType: options.startWeapon, damage: 1, cooldown: 1000, range: 260 }
        : null,
      currentResumeSnapshot: options.resumeWeapon
        ? {
            equippedWeapon: {
              weaponType: options.resumeWeapon,
              damage: 1,
              cooldown: 1000,
              range: 260,
            },
          }
        : null,
    })
    const volleyTrails = (
      scene as unknown as { createVolleyTrails: () => VolleyTrailSystem | null }
    ).createVolleyTrails()
    const glowImages = stub.add.image.mock.calls.filter(
      (call) => call[2] === VOLLEY_GLOW_TEXTURE_KEY
    ).length
    const trailImages = stub.add.image.mock.calls.filter(
      (call) => call[2] === VOLLEY_TRAIL_TEXTURE_KEY
    ).length
    return { volleyTrails, glowImages, trailImages }
  }

  it("an Archer with the bow (a Multishot run) gets the volley trails and their pools", () => {
    const { volleyTrails, glowImages, trailImages } = buildVolleyTrails({
      heroId: "archer",
      startWeapon: "bow",
    })

    expect(volleyTrails).toBeInstanceOf(VolleyTrailSystem)
    expect(glowImages).toBe(VOLLEY_ARROW_POOL_SIZE)
    expect(trailImages).toBe(VOLLEY_ARROW_POOL_SIZE)
  })

  it.each([
    ["warrior", "sword"],
    ["mage", "staff"],
    ["archer", null],
    ["archer", "none"],
  ] as const)("a %s run with %s builds none", (heroId, weapon) => {
    const { volleyTrails, glowImages, trailImages } = buildVolleyTrails({
      heroId,
      startWeapon: weapon,
    })

    expect(volleyTrails).toBeNull()
    expect(glowImages + trailImages).toBe(0)
  })

  it("a resumed run's saved weapon decides, as for the director's card", () => {
    expect(
      buildVolleyTrails({ heroId: "archer", startWeapon: null, resumeWeapon: "bow" }).volleyTrails
    ).toBeInstanceOf(VolleyTrailSystem)
  })
})

describe("RunScene volley trails: the basic attack's context (feature 040 Revision 1)", () => {
  const beginRunWith = (volleyTrails: object | null) => {
    const scene = Object.create(RunScene.prototype) as Record<string, unknown>
    Object.assign(scene, {
      waitingForStart: true,
      input$: { setCapture: vi.fn() },
      currentResumeSnapshot: null,
      currentWeaponInfo: { weaponType: "bow", damage: 1, cooldown: 1000, range: 260 },
      runRandom: { streams: { combat: () => 0.5 } },
      specialSkills: { isWeaponOut: false },
      player: { heroId: "archer" },
      volleyTrails,
      emitHpNow: () => {
        throw new Error("stop after the basic attack")
      },
    })

    expect(() => (scene as unknown as { beginRun: () => void }).beginRun()).toThrow("stop after")

    return (scene.basicAttack as unknown as { attackCtx: AttackContext }).attackCtx
  }

  it("receives the scene's volley trails on a Multishot run", () => {
    const volleyTrails = { attach: vi.fn(() => true), update: vi.fn(), clear: vi.fn() }

    expect(beginRunWith(volleyTrails).volleyTrails).toBe(volleyTrails)
  })

  it("receives none on any other run (the scene has none)", () => {
    expect(beginRunWith(null).volleyTrails).toBeUndefined()
  })
})

describe("RunScene volley trails: update and clear sites (feature 040 Revision 1)", () => {
  type Stub = ReturnType<typeof vi.fn>
  type FrameProbe = {
    volleyTrails: { update: Stub; clear: Stub } | null
    lightning: { update: Stub; clear: Stub }
    projectiles: { update: Stub }
    dyingRemainingMs: number
    debugSpeed: number
    blinkScale: number
    victoryCollector: { isCollecting: boolean; update: Stub }
    player: { hp: number; move: Stub; playDied: Stub }
    scene: { pause: Stub }
    update: (time: number, delta: number) => void
    endRun: (outcome: RunEndOutcome, died?: boolean) => void
    shutdown: () => void
  }

  /** The members update(), updateVictoryCollect(), updateDying() and endRun() touch, as stubs. */
  const buildFrameProbe = (): FrameProbe => {
    const scene = Object.create(RunScene.prototype) as FrameProbe
    Object.assign(scene, {
      isActive: true,
      waitingForStart: false,
      runEnded: false,
      runElapsedMs: 0,
      // The main frame's game time: 16 ms x dev speed 4 x Blink scale 0.5 = 32 ms
      debugSpeed: 4,
      blinkScale: 0.5,
      dyingRemainingMs: 0,
      lastHpEmit: 0,
      lastCombatEmit: 0,
      healEmitPending: false,
      healEmitCooldownMs: 0,
      playerHurtCooldownMs: 0,
      counterEmitElapsedMs: 0,
      lastEmittedKills: 0,
      lastEmittedGold: 0,
      kills: 0,
      runGold: 0,
      ledger: new RunLootLedger(),
      currentStageId: "stage_1",
      heartbeatTimer: null,
      touchWindow: createTouchWindowState(),
      input$: { readVector: () => ({ x: 0, y: 0 }), setCapture: vi.fn() },
      vectorScratch: { x: 0, y: 0 },
      victoryCollector: { isCollecting: false, update: vi.fn() },
      specialSkills: { update: vi.fn(), disable: vi.fn(), clear: vi.fn() },
      damageNumbers: { update: vi.fn() },
      player: {
        hp: 10,
        move: vi.fn(),
        getWorldPosition: () => ({ x: 0, y: 0 }),
        playDied: vi.fn(() => 500),
      },
      arena: { constrain: vi.fn() },
      bossDir: { allBosses: [], update: vi.fn() },
      enemies: { update: vi.fn() },
      corpses: { update: vi.fn() },
      bolts: { update: vi.fn() },
      abilities: { update: vi.fn() },
      projectiles: { update: vi.fn() },
      basicAttack: { update: vi.fn(), disable: vi.fn() },
      activeSkills: { update: vi.fn(), clear: vi.fn() },
      skillChests: { update: vi.fn(), clear: vi.fn() },
      healPickups: createHealPickupsStub(), // feature 043
      cameras: createCamerasStub(),
      xpSystem: { update: vi.fn() },
      killCoins: { update: vi.fn() },
      gearDrops: { update: vi.fn() },
      stageDir: { update: vi.fn(), stop: vi.fn(), stageTimeMs: 0, bossesKilled: 0 },
      lightning: { update: vi.fn(), clear: vi.fn() },
      volleyTrails: { update: vi.fn(), clear: vi.fn() },
      scene: { pause: vi.fn() },
      anims: { pauseAll: vi.fn() },
      tickRunCounters: vi.fn(),
      emitHpNow: vi.fn(),
      emitCombatStats: vi.fn(),
      emitDevTimings: vi.fn(),
      tickDevCombat: vi.fn(),
      physics: { world: { isPaused: false, update: vi.fn(), step: vi.fn(), pause: vi.fn() } },
      physicsSlicesScratch: { count: 0, sliceMs: 0 },
    })
    return scene
  }

  it("the main frame updates them with its game time, like the lightning, after the projectiles", () => {
    const scene = buildFrameProbe()

    scene.update(0, 16)

    expect(scene.volleyTrails?.update).toHaveBeenCalledTimes(1)
    expect(scene.volleyTrails?.update).toHaveBeenCalledWith(32)
    expect(scene.lightning.update).toHaveBeenCalledWith(32)
    // An arrow that ran out this frame drops its trail in the same frame
    expect(scene.projectiles.update.mock.invocationCallOrder[0]).toBeLessThan(
      scene.volleyTrails?.update.mock.invocationCallOrder[0] ?? 0
    )
  })

  it("the victory collect updates them with the frame time", () => {
    const scene = buildFrameProbe()
    scene.victoryCollector.isCollecting = true

    scene.update(0, 16)

    expect(scene.victoryCollector.update).toHaveBeenCalledWith(16)
    expect(scene.volleyTrails?.update).toHaveBeenCalledTimes(1)
    expect(scene.volleyTrails?.update).toHaveBeenCalledWith(16)
  })

  it("the dying phase does not update them (the arrows freeze, the trails with them)", () => {
    const scene = buildFrameProbe()
    scene.dyingRemainingMs = 500

    scene.update(0, 16)

    expect(scene.lightning.update).toHaveBeenCalledWith(16)
    expect(scene.volleyTrails?.update).not.toHaveBeenCalled()
  })

  it.each(["surrender", "victory"] as const)("a %s run end clears them", (outcome) => {
    const scene = buildFrameProbe()

    scene.endRun(outcome)

    expect(scene.volleyTrails?.clear).toHaveBeenCalledTimes(1)
    expect(scene.scene.pause).toHaveBeenCalledTimes(1)
  })

  it("a death with a Died clip keeps them for the clip, then never updates them", () => {
    const scene = buildFrameProbe()
    scene.player.hp = 0

    scene.update(0, 16)
    scene.volleyTrails?.update.mockClear()
    scene.update(0, 20)

    expect(scene.volleyTrails?.clear).not.toHaveBeenCalled()
    expect(scene.volleyTrails?.update).not.toHaveBeenCalled()
  })

  it("a death without a Died clip (the scene pauses at once) clears them", () => {
    const scene = buildFrameProbe()
    scene.player.hp = 0
    scene.player.playDied.mockReturnValue(0)

    scene.update(0, 16)

    expect(scene.volleyTrails?.clear).toHaveBeenCalledTimes(1)
  })

  it("the teardown clears them", () => {
    const scene = Object.create(RunScene.prototype) as FrameProbe
    // The teardown of the other systems needs a booted scene: a bare one has none of them
    Object.assign(scene, {
      isActive: true,
      unsubs: [],
      volleyTrails: { update: vi.fn(), clear: vi.fn() },
    })

    scene.shutdown()

    expect(scene.volleyTrails?.clear).toHaveBeenCalledTimes(1)
  })

  it("a run without them (any other hero) updates, ends and tears down without error", () => {
    const scene = buildFrameProbe()
    scene.volleyTrails = null

    expect(() => {
      scene.update(0, 16)
      scene.victoryCollector.isCollecting = true
      scene.update(0, 16)
      scene.endRun("surrender")
    }).not.toThrow()
  })
})
