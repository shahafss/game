import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createCamerasStub, createHealPickupsStub } from "tests/helpers/healPickupsStub"
import type { HealPickupsStub } from "tests/helpers/healPickupsStub"
import type { RunEndOutcome } from "@/types/api"
import type * as Phaser from "phaser"
import { RunScene } from "@/game/scenes/RunScene"
import { BasicAttackSystem } from "@/game/systems/BasicAttackSystem"
import { GroundTooltipSystem } from "@/game/systems/GroundTooltipSystem"
import type { PauseReasons } from "@/game/systems/PauseReasons"
import { RunLootLedger } from "@/game/systems/RunLootLedger"
import { createTouchWindowState } from "@/game/util/touchDamage"
import type { KillCoinPurse } from "@/data/killCoins.rules"
import { BOW_KICK_TIMING, DEATH_SCREEN_DELAY_MS } from "@/data/heroArt.config"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import {
  createSceneStub,
  createPlayerStub,
  createEnemyStub,
  createEnemyPoolStub,
  createProjectilePoolStub,
  createWeaponInfo,
} from "tests/helpers/phaserStub"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import { makeTestRng } from "../../helpers/runRandomFixture"
import { makeSystem as makeSkillSystem } from "tests/helpers/specialSkillHarness"
import type { SpyFn } from "tests/helpers/specialSkillHarness"

// feature 017: US5 death (T028, research R13 and R19.11; FR-029-FR-031). When the hero's HP reaches 0
// the result is fixed and reported at once (as before), the world stops, and the hero plays the
// Died clip (500 ms) and holds its end pose. The scene pauses when the clip has ended. The result
// screen waits DEATH_SCREEN_DELAY_MS (1500) for a death: `run:ended.deathAnimMs`. A quit or a
// victory reports 0 and pauses on the next frame as before. RunScene needs a booted game, so these
// tests call its methods on a bare instance with stubs, like RunSceneCapture.spec.ts.

const DIED_CLIP_MS = 500

type Stub = ReturnType<typeof vi.fn>

type DeathProbe = {
  isActive: boolean
  waitingForStart: boolean
  runEnded: boolean
  runElapsedMs: number
  runGold: number
  kills: number
  ledger: RunLootLedger
  currentStageId: string
  debugSpeed: number
  blinkScale: number
  heartbeatTimer: { destroy: Stub } | null
  vectorScratch: { x: number; y: number }
  touchWindow: ReturnType<typeof createTouchWindowState>
  playerHurtCooldownMs: number
  healEmitCooldownMs: number
  healEmitPending: boolean
  lastHpEmit: number
  lastCombatEmit: number
  counterEmitElapsedMs: number
  lastEmittedKills: number
  lastEmittedGold: number
  victoryCollector: { isCollecting: boolean }
  input$: { setCapture: Stub; readVector: Stub }
  player: {
    hp: number
    maxHp: number
    move: Stub
    getWorldPosition: Stub
    playDied: Stub
  }
  arena: { constrain: Stub }
  bossDir: { allBosses: unknown[]; update: Stub }
  enemies: { update: Stub }
  corpses: { update: Stub } // feature 034
  bolts: { update: Stub }
  abilities: { update: Stub }
  projectiles: { update: Stub }
  specialSkills: { update: Stub; disable: Stub; clear: Stub; destroy: Stub }
  damageNumbers: { update: Stub }
  basicAttack: { update: Stub; disable: Stub } | null
  lightning: { update: Stub; clear: Stub } | null
  hitSparks: { update: Stub; clear: Stub } | null
  swordSlashes: { update: Stub; clear: Stub } | null
  activeSkills: { update: Stub; clear: Stub }
  skillChests: { update: Stub; clear: Stub } // feature 028
  healPickups: HealPickupsStub // feature 043
  xpSystem: { update: Stub }
  // Feature 037 Revision 2: kill coin piles alive at the end and the unpiled kill gold.
  killCoins: {
    update: Stub
    countAlive: Stub
    aliveTotal: Stub
    creditAllNow: Stub
    releaseAll: Stub
  }
  killPurse: KillCoinPurse
  gearDrops: { update: Stub }
  stageDir: { stageTimeMs: number; bossesKilled: number; stop: Stub; update: Stub }
  physics: { world: { pause: Stub; step?: Stub; update?: Stub } }
  scene: { pause: Stub; resume: Stub }
  anims: { pauseAll: Stub; resumeAll: Stub }
  tickRunCounters: Stub
  emitHpNow: Stub
  emitCombatStats: Stub
  emitDevTimings: Stub
  tickDevCombat: Stub
  update: (time: number, delta: number) => void
  endRun: (outcome: RunEndOutcome, died?: boolean) => void
  groundTooltip?: { update: Stub; close: Stub }
  onPauseTransition: () => void
  resetAllInputs: Stub
  createPauseReasons: () => PauseReasons
  canClickGroundDrop: () => boolean
  pauseReasons: PauseReasons
  dyingRemainingMs: number
}

const buildProbe = (hp = 100): DeathProbe => {
  const scene = Object.create(RunScene.prototype) as DeathProbe
  Object.assign(scene, {
    isActive: true,
    waitingForStart: false,
    runEnded: false,
    runElapsedMs: 0,
    runGold: 12,
    kills: 77,
    ledger: new RunLootLedger(),
    currentStageId: "stage_1",
    debugSpeed: 1,
    blinkScale: 1, // feature 039 T007: the scene's own Blink scale
    heartbeatTimer: { destroy: vi.fn() },
    vectorScratch: { x: 0, y: 0 },
    touchWindow: createTouchWindowState(),
    playerHurtCooldownMs: 0,
    healEmitCooldownMs: 0,
    healEmitPending: false,
    lastHpEmit: 0,
    lastCombatEmit: 0,
    counterEmitElapsedMs: 0,
    lastEmittedKills: 0,
    lastEmittedGold: 0,
    victoryCollector: { isCollecting: false },
    input$: { setCapture: vi.fn(), readVector: vi.fn(() => ({ x: 1, y: 0 })) },
    player: {
      hp,
      maxHp: 100,
      move: vi.fn(),
      getWorldPosition: vi.fn(() => ({ x: 0, y: 0 })),
      playDied: vi.fn(() => DIED_CLIP_MS),
    },
    arena: { constrain: vi.fn() },
    bossDir: { allBosses: [], update: vi.fn() },
    enemies: { update: vi.fn() },
    corpses: { update: vi.fn() }, // feature 034: the death clips tick with the enemies
    bolts: { update: vi.fn() },
    abilities: { update: vi.fn() },
    projectiles: { update: vi.fn() },
    specialSkills: {
      update: vi.fn(),
      disable: vi.fn(),
      clear: vi.fn(),
      destroy: vi.fn(),
    },
    damageNumbers: { update: vi.fn() }, // feature 027: the labels step in the frame
    basicAttack: { update: vi.fn(), disable: vi.fn() },
    lightning: { update: vi.fn(), clear: vi.fn() },
    hitSparks: { update: vi.fn(), clear: vi.fn() },
    swordSlashes: { update: vi.fn(), clear: vi.fn() },
    activeSkills: { update: vi.fn(), clear: vi.fn() },
    skillChests: { update: vi.fn(), clear: vi.fn() },
    healPickups: createHealPickupsStub(), // feature 043
    cameras: createCamerasStub(),
    xpSystem: { update: vi.fn() },
    // Two piles worth 40 gold on the ground or flying, and 30 gold of four kills not piled yet.
    killCoins: {
      update: vi.fn(),
      countAlive: vi.fn(() => 2),
      aliveTotal: vi.fn(() => 40),
      creditAllNow: vi.fn(),
      releaseAll: vi.fn(),
    },
    killPurse: { gold: 30, kills: 4 },
    gearDrops: { update: vi.fn() },
    stageDir: { stageTimeMs: 300_000, bossesKilled: 1, stop: vi.fn(), update: vi.fn() },
    // Feature 039 T005: the main frame steps the world itself (customUpdate) before the hero moves.
    physics: { world: { pause: vi.fn(), isPaused: false, update: vi.fn(), step: vi.fn() } },
    physicsSlicesScratch: { count: 0, sliceMs: 0 },
    scene: { pause: vi.fn(), resume: vi.fn() },
    anims: { pauseAll: vi.fn(), resumeAll: vi.fn() },
    tickRunCounters: vi.fn(),
    emitHpNow: vi.fn(),
    emitCombatStats: vi.fn(),
    emitDevTimings: vi.fn(),
    tickDevCombat: vi.fn(),
  })
  // Feature 033: onPauseTransition reads the reason set to decide the joystick state.
  scene.pauseReasons = scene.createPauseReasons()
  return scene
}

/** The systems an alive frame ticks (everything but the hero). */
const systemTicks = (scene: DeathProbe): Stub[] => [
  scene.enemies.update,
  scene.corpses.update,
  scene.bolts.update,
  scene.abilities.update,
  scene.projectiles.update,
  scene.specialSkills.update,
  scene.activeSkills.update,
  scene.skillChests.update,
  scene.xpSystem.update,
  scene.killCoins.update, // feature 037 Revision 2: no coin arrives while the hero dies
  scene.gearDrops.update,
  scene.bossDir.update,
  scene.stageDir.update,
]

const FRAME_MS = 16

describe("DEATH_SCREEN_DELAY_MS", () => {
  it("is 1500 ms (research R19.11): the user asked for about 1 or 2 seconds", () => {
    expect(DEATH_SCREEN_DELAY_MS).toBe(1500)
  })
})

describe("RunScene death: the frame HP reaches 0", () => {
  it("emits run:ended in the same update with outcome death and deathAnimMs = DEATH_SCREEN_DELAY_MS", () => {
    const endedSpy = spyOnBridge("run:ended")
    const scene = buildProbe(0)

    scene.update(0, FRAME_MS)

    expect(endedSpy).toHaveBeenCalledTimes(1)
    expect(endedSpy.mock.calls[0][0]).toMatchObject({
      outcome: "death",
      deathAnimMs: DEATH_SCREEN_DELAY_MS,
      stageTimeMs: 300_000,
      kills: 77,
      killGold: 12,
    })
  })

  it("reports the delay (1500) while the Died clip is 500 ms: they are two different numbers", () => {
    const endedSpy = spyOnBridge("run:ended")
    const scene = buildProbe(0)

    scene.update(0, FRAME_MS)

    expect(scene.player.playDied).toHaveBeenCalledTimes(1)
    expect(scene.player.playDied.mock.results[0].value).toBe(DIED_CLIP_MS)
    expect(endedSpy.mock.calls[0][0].deathAnimMs).not.toBe(DIED_CLIP_MS)
  })

  it("stops the world as today: stage director, physics, heartbeat, specials, basic attack", () => {
    const scene = buildProbe(0)
    const heartbeat = scene.heartbeatTimer

    scene.update(0, FRAME_MS)

    expect(scene.stageDir.stop).toHaveBeenCalled()
    expect(scene.physics.world.pause).toHaveBeenCalledTimes(1)
    expect(heartbeat?.destroy).toHaveBeenCalledTimes(1)
    expect(scene.heartbeatTimer).toBeNull()
    expect(scene.specialSkills.disable).toHaveBeenCalled()
    expect(scene.basicAttack?.disable).toHaveBeenCalledTimes(1)
    expect(scene.input$.setCapture).toHaveBeenCalledWith(false)
  })

  // feature 017: death review (C1): an open Void Blink targeting must end with the hero's death:
  // its pointer handler would otherwise teleport the falling hero and blast enemies while the scene
  // keeps running for the Died clip, and its aura and slow motion would stay.
  // feature 027: this is now clear() (not destroy()) and it runs before playDied; shutdown() still destroys.
  it("clears the active skill after disable and before the Died clip, as the victory does", () => {
    const scene = buildProbe(0)
    const order: string[] = []
    scene.specialSkills.disable.mockImplementation(() => order.push("disable"))
    scene.specialSkills.clear.mockImplementation(() => order.push("clear"))
    scene.player.playDied.mockImplementation(() => {
      order.push("playDied")
      return DIED_CLIP_MS
    })

    scene.update(0, FRAME_MS)

    expect(scene.specialSkills.clear).toHaveBeenCalledTimes(1)
    expect(scene.specialSkills.destroy).not.toHaveBeenCalled()
    expect(order).toEqual(["disable", "clear", "playDied"])
    expect(scene.activeSkills.clear).toHaveBeenCalledTimes(1) // feature 028
    expect(scene.skillChests.clear).toHaveBeenCalledTimes(1) // feature 028 T023
    expect(scene.healPickups.clear).toHaveBeenCalledTimes(1) // feature 043
  })

  // feature 027 (FR-026): every ending clears the skill, not only the death.
  it("a quit and a victory clear the active skill too", () => {
    const quit = buildProbe(100)
    quit.endRun("surrender")
    expect(quit.specialSkills.clear).toHaveBeenCalledTimes(1)
    expect(quit.specialSkills.destroy).not.toHaveBeenCalled()
    expect(quit.activeSkills.clear).toHaveBeenCalledTimes(1) // feature 028
    expect(quit.skillChests.clear).toHaveBeenCalledTimes(1)

    const victory = buildProbe(100)
    victory.endRun("victory")
    expect(victory.specialSkills.clear).toHaveBeenCalledTimes(1)
    expect(victory.activeSkills.clear).toHaveBeenCalledTimes(1) // feature 028
    expect(victory.skillChests.clear).toHaveBeenCalledTimes(1)
  })

  it("pauses the enemies' sprite animations", () => {
    const scene = buildProbe(0)

    scene.update(0, FRAME_MS)

    expect(scene.anims.pauseAll).toHaveBeenCalledTimes(1)
  })

  it("does not pause the scene yet", () => {
    const scene = buildProbe(0)

    scene.update(0, FRAME_MS)

    expect(scene.scene.pause).not.toHaveBeenCalled()
  })

  it("an alive hero does not end the run", () => {
    const endedSpy = spyOnBridge("run:ended")
    const scene = buildProbe(1)

    scene.update(0, FRAME_MS)

    expect(endedSpy).not.toHaveBeenCalled()
    expect(scene.player.playDied).not.toHaveBeenCalled()
  })
})

// feature 027 T017 (FR-026; US3 AS7): an ending in the middle of the Arrow Storm's orbit leaves no
// thrown bow and fires no arrow after run:ended. These use the real skill system on the probe.
describe("RunScene endings mid Arrow Storm", () => {
  const ORBIT_MID_MS = 200 + 150 + 1000

  const stormInOrbit = () => {
    const storm = makeSkillSystem("archer")
    storm.useSkill()
    storm.system.update(ORBIT_MID_MS)
    const projectile = (storm.projectilePool.acquire as () => { fire: SpyFn })()
    const firedBefore = projectile.fire.mock.calls.length
    expect(firedBefore).toBeGreaterThan(0)
    expect(storm.system.isWeaponOut).toBe(true)
    return { storm, projectile, firedBefore }
  }

  it.each([
    ["victory", (probe: DeathProbe) => probe.endRun("victory")],
    ["quit", (probe: DeathProbe) => probe.endRun("surrender")],
    ["death", (probe: DeathProbe) => probe.update(0, FRAME_MS)],
  ])("a %s mid-orbit hides the thrown bow and fires nothing after run:ended", (name, end) => {
    const { storm, projectile, firedBefore } = stormInOrbit()
    const probe = buildProbe(name === "death" ? 0 : 100)
    Object.assign(probe, { specialSkills: storm.system })

    end(probe)
    storm.system.update(5000)

    expect(storm.player.thrownWeapon.visible).toBe(false)
    expect(storm.player.setWeaponHidden).toHaveBeenLastCalledWith(false)
    expect(storm.player.endSkillClip).toHaveBeenCalled()
    expect(storm.system.isWeaponOut).toBe(false)
    expect(projectile.fire.mock.calls.length).toBe(firedBefore)
  })
})

// feature 027 T020 (FR-026; US4 AS5): an ending in the middle of the Titan's Cleave jump deals no
// damage after run:ended, and the death still plays the Died clip.
describe("RunScene endings mid Titan's Cleave jump", () => {
  const JUMP_MID_MS = 300

  const cleaveInJump = () => {
    const enemy = {
      alive: true,
      hp: 1000,
      takeDamage: vi.fn(() => false),
      sprite: { x: 10, y: 0, body: { velocity: { x: 0, y: 0 }, setVelocity: vi.fn() } },
      applyDamage: vi.fn(() => false),
    }
    const cleave = makeSkillSystem("warrior", [enemy as never])
    cleave.useSkill()
    cleave.system.update(JUMP_MID_MS)
    return { cleave, enemy }
  }

  it.each([
    ["victory", (probe: DeathProbe) => probe.endRun("victory")],
    ["quit", (probe: DeathProbe) => probe.endRun("surrender")],
    ["death", (probe: DeathProbe) => probe.update(0, FRAME_MS)],
  ])("a %s mid-jump lands no hit and ends the lift and the clip", (name, end) => {
    const { cleave, enemy } = cleaveInJump()
    const probe = buildProbe(name === "death" ? 0 : 100)
    Object.assign(probe, { specialSkills: cleave.system })

    end(probe)
    cleave.system.update(5000)

    expect(enemy.applyDamage).not.toHaveBeenCalled()
    expect(cleave.player.setLift).toHaveBeenLastCalledWith(0)
    expect(cleave.player.endSkillClip).toHaveBeenCalled()
    if (name === "death") expect(probe.player.playDied).toHaveBeenCalled()
  })
})

describe("RunScene death: the dying phase", () => {
  let scene: DeathProbe

  beforeEach(() => {
    scene = buildProbe(0)
    scene.update(0, FRAME_MS)
    scene.player.move.mockClear()
    for (const tick of systemTicks(scene)) tick.mockClear()
    scene.input$.readVector.mockClear()
    scene.basicAttack?.update.mockClear()
    scene.tickRunCounters.mockClear()
    scene.emitHpNow.mockClear()
  })

  it("only advances the hero: no input, no system ticks, no counters", () => {
    scene.update(0, FRAME_MS)
    scene.update(0, FRAME_MS)

    expect(scene.player.move).toHaveBeenCalledTimes(2)
    expect(scene.input$.readVector).not.toHaveBeenCalled()
    for (const tick of systemTicks(scene)) expect(tick).not.toHaveBeenCalled()
    expect(scene.basicAttack?.update).not.toHaveBeenCalled()
    expect(scene.tickRunCounters).not.toHaveBeenCalled()
    expect(scene.emitHpNow).not.toHaveBeenCalled()
  })

  // Feature 027 T003: the damage numbers have no tweens; they step with the raw delta in this phase too.
  it("steps the damage numbers with the raw frame delta", () => {
    scene.damageNumbers.update.mockClear()

    scene.update(0, FRAME_MS)

    expect(scene.damageNumbers.update).toHaveBeenCalledTimes(1)
    expect(scene.damageNumbers.update).toHaveBeenCalledWith(FRAME_MS)
  })

  it("moves the hero by nothing (a zero vector), so the rig plays the clip in place", () => {
    scene.update(0, FRAME_MS)

    const [vector, deltaMs] = scene.player.move.mock.calls[0]
    expect(vector).toEqual({ x: 0, y: 0 })
    expect(deltaMs).toBe(FRAME_MS)
  })

  // 039 FR-013: the scenery moves until the result screen, so the phase lasts DEATH_SCREEN_DELAY_MS, not the clip.
  it("pauses the scene after DEATH_SCREEN_DELAY_MS of dying frames, not at the end of the 500 ms clip", () => {
    // 93 frames of 16 ms = 1488 ms: not yet (a 500 ms clip would have ended long ago)
    for (let frame = 0; frame < 93; frame++) scene.update(0, FRAME_MS)
    expect(scene.scene.pause).not.toHaveBeenCalled()

    scene.update(0, FRAME_MS)

    expect(scene.scene.pause).toHaveBeenCalledTimes(1)
  })

  it("pauses exactly once, however many updates follow", () => {
    for (let frame = 0; frame < 200; frame++) scene.update(0, FRAME_MS)

    expect(scene.scene.pause).toHaveBeenCalledTimes(1)
  })

  it("the phase takes 1500 ms on the raw frame delta, even in a slow-motion blink or the dev speed", () => {
    // Feature 039 T007: the Blink scale is the scene's `blinkScale`.
    scene.blinkScale = 0.2
    scene.debugSpeed = 4

    for (let frame = 0; frame < 14; frame++) scene.update(0, 100)
    expect(scene.scene.pause).not.toHaveBeenCalled()
    scene.update(0, 100)

    expect(scene.scene.pause).toHaveBeenCalledTimes(1)
    for (const call of scene.player.move.mock.calls) expect(call[1]).toBe(100)
  })

  // 039 FR-013 (research R5): the stage look keeps moving on the frame time; there is no physics step.
  it("steps the stage look with the frame delta on each dying frame, with no physics step and no enemy update", () => {
    const stageLookUpdate = vi.fn()
    ;(scene as unknown as { stageLook: { update: Stub; obstacles: null } }).stageLook = {
      update: stageLookUpdate,
      obstacles: null,
    }
    scene.physics.world.step?.mockClear()
    scene.physics.world.update?.mockClear()

    scene.update(0, FRAME_MS)

    expect(stageLookUpdate).toHaveBeenCalledTimes(1)
    expect(stageLookUpdate).toHaveBeenCalledWith(FRAME_MS)
    expect(scene.physics.world.step).not.toHaveBeenCalled()
    expect(scene.physics.world.update).not.toHaveBeenCalled()
    expect(scene.enemies.update).not.toHaveBeenCalled()
  })

  it("the stage look runs on every dying frame until the scene pauses", () => {
    const stageLookUpdate = vi.fn()
    ;(scene as unknown as { stageLook: { update: Stub; obstacles: null } }).stageLook = {
      update: stageLookUpdate,
      obstacles: null,
    }

    for (let frame = 0; frame < 94; frame++) scene.update(0, FRAME_MS)

    expect(scene.scene.pause).toHaveBeenCalledTimes(1)
    expect(stageLookUpdate).toHaveBeenCalledTimes(94)
  })

  it("a death with no Died clip (0) still pauses at once, with no dying phase", () => {
    const noClip = buildProbe(0)
    noClip.player.playDied.mockReturnValue(0)

    noClip.update(0, FRAME_MS)
    expect(noClip.dyingRemainingMs).toBe(0)
    noClip.update(0, FRAME_MS)

    expect(noClip.scene.pause).toHaveBeenCalledTimes(1)
  })

  // 039 FR-002: one frame advances at most 100 ms, so a long frame no longer ends the phase at once.
  it("a long frame advances the phase by at most 100 ms", () => {
    scene.update(0, 2000)

    expect(scene.scene.pause).not.toHaveBeenCalled()
    expect(scene.player.move.mock.calls[0][1]).toBe(100)
  })

  it("a bow shot queued when the hero died never fires during the dying phase", () => {
    const stageScene = createSceneStub()
    const projectilePool = createProjectilePoolStub()
    const basicAttack = new BasicAttackSystem(createWeaponInfo("bow"), {
      scene: stageScene as unknown as Phaser.Scene,
      player: createPlayerStub() as unknown as Player,
      enemies: createEnemyPoolStub([createEnemyStub(100, 0)]) as unknown as EnemyPool,
      projectiles: projectilePool as unknown as ProjectilePool,
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
    })
    const dying = buildProbe(0)
    dying.basicAttack = basicAttack as unknown as DeathProbe["basicAttack"]
    basicAttack.update(1000) // the bow attack: the release is queued
    // feature 017: death review (W3): the test is only worth something if a shot was really queued
    expect(stageScene.time.__timers).toHaveLength(1)

    dying.update(0, FRAME_MS)
    for (let frame = 0; frame < 40; frame++) dying.update(0, FRAME_MS)
    stageScene.time.__tick(BOW_KICK_TIMING.releaseMs)

    expect(projectilePool.acquire).not.toHaveBeenCalled()
  })
})

describe("RunScene quit and victory keep today's flow", () => {
  it("a quit reports deathAnimMs 0, plays no Died clip and pauses on the next frame", () => {
    const endedSpy = spyOnBridge("run:ended")
    const scene = buildProbe(100)

    scene.endRun("surrender")

    expect(endedSpy.mock.calls[0][0]).toMatchObject({ outcome: "surrender", deathAnimMs: 0 })
    expect(scene.player.playDied).not.toHaveBeenCalled()
    expect(scene.anims.pauseAll).not.toHaveBeenCalled()
    expect(scene.scene.pause).toHaveBeenCalledTimes(1)
  })

  it("a victory reports deathAnimMs 0, plays no Died clip and pauses on the next frame", () => {
    const endedSpy = spyOnBridge("run:ended")
    const scene = buildProbe(100)

    scene.endRun("victory")

    expect(endedSpy.mock.calls[0][0]).toMatchObject({ outcome: "victory", deathAnimMs: 0 })
    expect(scene.player.playDied).not.toHaveBeenCalled()
    expect(scene.anims.pauseAll).not.toHaveBeenCalled()
    expect(scene.scene.pause).toHaveBeenCalledTimes(1)
  })

  it("a quit leaves no dying phase: the following updates do nothing", () => {
    const scene = buildProbe(100)
    scene.endRun("surrender")

    scene.update(0, FRAME_MS)

    expect(scene.player.move).not.toHaveBeenCalled()
    expect(scene.scene.pause).toHaveBeenCalledTimes(1)
  })

  it("a death after the run already ended (a second call) changes nothing", () => {
    const endedSpy = spyOnBridge("run:ended")
    const scene = buildProbe(0)
    scene.endRun("death", true)

    scene.endRun("death", true)

    expect(endedSpy).toHaveBeenCalledTimes(1)
    expect(scene.player.playDied).toHaveBeenCalledTimes(1)
  })
})

describe("RunScene resumes the animations it paused", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("create() resumes the global animation clock before anything that needs a booted scene", () => {
    const scene = Object.create(RunScene.prototype) as DeathProbe & {
      create: () => void
      textures: { exists: Stub }
      time: { paused: boolean }
    }
    scene.physics = { world: { pause: vi.fn(), resume: vi.fn() } } as DeathProbe["physics"]
    scene.time = { paused: true }
    scene.anims = { pauseAll: vi.fn(), resumeAll: vi.fn() }
    scene.textures = { exists: vi.fn(() => true) } // makes create() throw right after

    expect(() => scene.create()).toThrow()

    expect(scene.anims.resumeAll).toHaveBeenCalledTimes(1)
  })

  it("shutdown() resumes it too, and ends a dying phase that was still going", () => {
    const scene = buildProbe(0)
    ;(scene as unknown as { unsubs: Array<() => void> }).unsubs = []
    scene.update(0, FRAME_MS) // the death: a dying phase starts, isActive is false
    ;(scene as unknown as { unsubs: Array<() => void> }).unsubs.push(() => undefined)

    try {
      ;(scene as unknown as { shutdown: () => void }).shutdown()
    } catch {
      // the rest of the teardown needs a booted scene
    }

    expect(scene.anims.resumeAll).toHaveBeenCalledTimes(1)
    scene.scene.pause.mockClear()
    scene.update(0, 1000)
    expect(scene.scene.pause).not.toHaveBeenCalled()
  })
})

// Feature 018 T011 (research R3): a beam still playing when the run ends must not stay frozen
// behind the result screen. A death keeps the scene running for the Died clip, so the effects keep
// ticking there and finish by themselves.
describe("RunScene run end: the lightning effects", () => {
  it("a quit clears them (the scene is paused right after)", () => {
    const scene = buildProbe(100)

    scene.endRun("surrender")

    expect(scene.lightning?.clear).toHaveBeenCalledTimes(1)
    expect(scene.scene.pause).toHaveBeenCalledTimes(1)
  })

  it("a victory clears them", () => {
    const scene = buildProbe(100)

    scene.endRun("victory")

    expect(scene.lightning?.clear).toHaveBeenCalledTimes(1)
  })

  it("a death with a Died clip keeps them for the clip", () => {
    const scene = buildProbe(0)

    scene.update(0, FRAME_MS)

    expect(scene.lightning?.clear).not.toHaveBeenCalled()
  })

  it("a death without a Died clip (the scene pauses at once) clears them", () => {
    const scene = buildProbe(0)
    scene.player.playDied.mockReturnValue(0)

    scene.update(0, FRAME_MS)

    expect(scene.lightning?.clear).toHaveBeenCalledTimes(1)
    expect(scene.scene.pause).toHaveBeenCalledTimes(1)
  })

  it("a run end without the effects (a bare scene) does not throw", () => {
    const scene = buildProbe(100)
    scene.lightning = null

    expect(() => scene.endRun("surrender")).not.toThrow()
  })
})

// Feature 019 T015 (contracts/hit-sparks.md "RunScene wiring"): the hit sparks are cleared at the
// run end like the lightning effects, and keep running through a death's Died clip.
describe("RunScene run end: the hit sparks", () => {
  it("a quit clears them", () => {
    const scene = buildProbe(100)

    scene.endRun("surrender")

    expect(scene.hitSparks?.clear).toHaveBeenCalledTimes(1)
  })

  it("a victory clears them", () => {
    const scene = buildProbe(100)

    scene.endRun("victory")

    expect(scene.hitSparks?.clear).toHaveBeenCalledTimes(1)
  })

  it("a death with a Died clip keeps them and ticks them with the raw delta", () => {
    const scene = buildProbe(0)
    // The death frame itself runs the normal branch; the dying branch starts on the next frame.
    scene.update(0, FRAME_MS)
    scene.hitSparks?.update.mockClear()
    const dyingFrameMs = 20

    scene.update(0, dyingFrameMs)

    expect(scene.hitSparks?.clear).not.toHaveBeenCalled()
    expect(scene.hitSparks?.update).toHaveBeenCalledTimes(1)
    expect(scene.hitSparks?.update).toHaveBeenCalledWith(dyingFrameMs)
  })

  it("a death without a Died clip clears them", () => {
    const scene = buildProbe(0)
    scene.player.playDied.mockReturnValue(0)

    scene.update(0, FRAME_MS)

    expect(scene.hitSparks?.clear).toHaveBeenCalledTimes(1)
  })

  it("a run end without the sparks (a bare scene) does not throw", () => {
    const scene = buildProbe(100)
    scene.hitSparks = null

    expect(() => scene.endRun("surrender")).not.toThrow()
  })
})

// Feature 023 T011 (contracts/sword-slash.md "RunScene wiring"): the sword's fire slash is cleared at
// the run end like the hit sparks, and keeps running through a death's Died clip on the raw delta.
describe("RunScene run end: the sword slashes", () => {
  it("a quit clears them", () => {
    const scene = buildProbe(100)

    scene.endRun("surrender")

    expect(scene.swordSlashes?.clear).toHaveBeenCalledTimes(1)
  })

  it("a victory clears them", () => {
    const scene = buildProbe(100)

    scene.endRun("victory")

    expect(scene.swordSlashes?.clear).toHaveBeenCalledTimes(1)
  })

  it("a death with a Died clip keeps them and ticks them with the raw delta", () => {
    const scene = buildProbe(0)
    // The death frame itself runs the normal branch; the dying branch starts on the next frame.
    scene.update(0, FRAME_MS)
    scene.swordSlashes?.update.mockClear()
    const dyingFrameMs = 20

    scene.update(0, dyingFrameMs)

    expect(scene.swordSlashes?.clear).not.toHaveBeenCalled()
    expect(scene.swordSlashes?.update).toHaveBeenCalledTimes(1)
    expect(scene.swordSlashes?.update).toHaveBeenCalledWith(dyingFrameMs)
  })

  it("a death without a Died clip clears them", () => {
    const scene = buildProbe(0)
    scene.player.playDied.mockReturnValue(0)

    scene.update(0, FRAME_MS)

    expect(scene.swordSlashes?.clear).toHaveBeenCalledTimes(1)
  })

  it("a run end without the slashes (a bare scene) does not throw", () => {
    const scene = buildProbe(100)
    scene.swordSlashes = null

    expect(() => scene.endRun("surrender")).not.toThrow()
  })
})

// Feature 025 T021 (research R12): the ground tooltip is updated after the drops on both update
// paths, and closed on any pause transition and at run end BEFORE `run:ended` is emitted.
describe("RunScene ground tooltip wiring (feature 025)", () => {
  const withTooltip = (scene: DeathProbe, order: string[] = []) => {
    scene.groundTooltip = {
      update: vi.fn(() => order.push("tooltip.update")),
      close: vi.fn(() => order.push("tooltip.close")),
    }
    scene.gearDrops.update.mockImplementation(() => order.push("drops.update"))
    return scene.groundTooltip
  }

  it("updates the tooltip after the drops in a normal frame", () => {
    const order: string[] = []
    const scene = buildProbe(1)
    const tooltip = withTooltip(scene, order)

    scene.update(0, FRAME_MS)

    expect(tooltip.update).toHaveBeenCalledTimes(1)
    expect(order).toEqual(["drops.update", "tooltip.update"])
  })

  it("updates the tooltip after the drops in an end-of-round pull frame too", () => {
    const order: string[] = []
    const scene = buildProbe(1)
    scene.victoryCollector = Object.assign(scene.victoryCollector, {
      isCollecting: true,
      update: vi.fn(),
    })
    const tooltip = withTooltip(scene, order)

    scene.update(0, FRAME_MS)

    expect(tooltip.update).toHaveBeenCalledTimes(1)
    expect(order).toEqual(["drops.update", "tooltip.update"])
  })

  it.each([
    ["a death", true],
    ["a quit or victory", false],
  ])("closes the tooltip before run:ended on %s", (_name, died) => {
    const order: string[] = []
    const scene = buildProbe(1)
    withTooltip(scene, order)
    const endedSpy = spyOnBridge("run:ended")
    endedSpy.mockImplementation(() => order.push("run:ended"))

    scene.endRun(died ? "death" : "surrender", died)

    expect(order).toEqual(["tooltip.close", "run:ended"])
  })

  it("closes the tooltip on a pause transition and resets the inputs as before", () => {
    const scene = buildProbe(1)
    const tooltip = withTooltip(scene)
    scene.resetAllInputs = vi.fn()

    scene.onPauseTransition()

    expect(tooltip.close).toHaveBeenCalledTimes(1)
    expect(scene.resetAllInputs).toHaveBeenCalledTimes(1)
  })

  it("works without a tooltip (before create has built it)", () => {
    const scene = buildProbe(1)
    scene.resetAllInputs = vi.fn()

    expect(() => scene.update(0, FRAME_MS)).not.toThrow()
    expect(() => scene.onPauseTransition()).not.toThrow()
  })

  it("the scene's PauseReasons closes the tooltip and resets the inputs on pause and resume", () => {
    const scene = buildProbe(1)
    const tooltip = withTooltip(scene)
    scene.resetAllInputs = vi.fn()
    scene.pauseReasons = scene.createPauseReasons()

    scene.pauseReasons.set("levelUp")
    expect(tooltip.close).toHaveBeenCalledTimes(1)
    expect(scene.resetAllInputs).toHaveBeenCalledTimes(1)
    expect(scene.scene.pause).toHaveBeenCalledTimes(1)

    scene.pauseReasons.clear("levelUp")
    expect(tooltip.close).toHaveBeenCalledTimes(2)
    expect(scene.resetAllInputs).toHaveBeenCalledTimes(2)
  })

  /** A real GroundTooltipSystem on the probe, wired as `create` wires it, with one drop under the click. */
  const buildClickable = (scene: DeathProbe) => {
    scene.pauseReasons = scene.createPauseReasons()
    scene.dyingRemainingMs = 0
    scene.resetAllInputs = vi.fn()
    const handlers: Array<(pointer: unknown) => void> = []
    const stage = {
      scene: scene.scene,
      input: {
        on: (_event: string, handler: (pointer: unknown) => void) => handlers.push(handler),
        off: vi.fn(),
      },
      events: { on: vi.fn(), off: vi.fn() },
    }
    const drop = {
      alive: true,
      state: "grounded" as const,
      hasArt: true,
      spawnSerial: 1,
      art: {
        kind: "item" as const,
        baseId: "plate_helm",
        rarity: "rare" as const,
        level: 0,
      },
      sprite: { x: 400, y: 300, visible: true },
    }
    new GroundTooltipSystem(stage as unknown as Phaser.Scene, {
      drops: [drop],
      view: { worldView: { x: 0, y: 0 } },
      isInteractive: () => scene.canClickGroundDrop(),
      isAimingBlink: () => false,
      getBlinkAimDownTime: () => -1,
    })
    const click = (): void => {
      const pointer = {
        wasTouch: false,
        worldX: 400,
        worldY: 300,
        downTime: 1,
        leftButtonDown: () => true,
      }
      for (const handler of handlers) handler(pointer)
    }
    return { click }
  }

  it("a click on a drop of a live run opens the tooltip and neither pauses the run nor slows it (FR-020)", () => {
    const opened = spyOnBridge("run:ground-tooltip-opened")
    const scene = buildProbe(1)
    const { click } = buildClickable(scene)

    click()

    expect(opened).toHaveBeenCalledTimes(1)
    expect(scene.pauseReasons.paused).toBe(false)
    expect(scene.scene.pause).not.toHaveBeenCalled()
    expect(scene.blinkScale).toBe(1)
  })

  it("a click while paused opens nothing", () => {
    const opened = spyOnBridge("run:ground-tooltip-opened")
    const scene = buildProbe(1)
    const { click } = buildClickable(scene)
    scene.pauseReasons.set("player")

    click()

    expect(opened).not.toHaveBeenCalled()
  })

  it.each([
    ["inactive", { isActive: false }],
    ["waiting for start", { waitingForStart: true }],
    ["run ended", { runEnded: true }],
    ["dying", { dyingRemainingMs: 300 }],
  ])("a click does nothing while %s", (_name, override) => {
    const scene = buildProbe(1)
    scene.pauseReasons = scene.createPauseReasons()
    scene.dyingRemainingMs = 0
    Object.assign(scene, override)

    expect(scene.canClickGroundDrop()).toBe(false)
  })

  it("a click does nothing while paused", () => {
    const scene = buildProbe(1)
    scene.pauseReasons = scene.createPauseReasons()
    scene.dyingRemainingMs = 0
    scene.resetAllInputs = vi.fn()
    scene.pauseReasons.set("player")

    expect(scene.canClickGroundDrop()).toBe(false)
  })
})

// Feature 037 Revision 2 T018 (FR-024): a death or a surrender counts only the kill gold that reached
// the hero. Coins on the ground or flying and the unpiled kill gold are not counted.
describe("RunScene death and surrender with kill coins (feature 037 Revision 2)", () => {
  it.each([
    ["death", (probe: DeathProbe) => probe.endRun("death", true)],
    ["surrender", (probe: DeathProbe) => probe.endRun("surrender")],
  ])("a %s reports killGold = runGold with matching rewards", (_name, end) => {
    const endedSpy = spyOnBridge("run:ended")
    const scene = buildProbe(0)

    end(scene)

    const payload = endedSpy.mock.calls[0][0]
    expect(payload.killGold).toBe(12)
    expect(payload.rewards.currency.gold).toBe(12)
    expect(scene.killCoins.creditAllNow).not.toHaveBeenCalled()
  })
})
