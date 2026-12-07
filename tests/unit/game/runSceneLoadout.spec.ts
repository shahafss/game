import { readFileSync } from "node:fs"
import { afterEach, describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { RunScene } from "@/game/scenes/RunScene"
import { phaserBridge } from "@/game/PhaserBridge"
import { Enemy } from "@/game/entities/Enemy"
import { ELITE_SCALE_MULTIPLIER } from "@/game/systems/StageDirector"
import { ELITE_TINT, scaleEnemyStats } from "@/data/enemies.config"
import { BASE_CHARACTER_STATS, NO_RUN_EFFECTS } from "@/types/character"
import type { EquippedWeaponInfo, HeroLoadout } from "@/types/events"
import type { EnemySnapshot, MidRunSnapshot } from "@/types/save"
import { toItemId, toStageId } from "@/types/ids"
import { createSpriteStub } from "../../helpers/phaserStub"

// Feature 038 (research R1, R4 layer 2, R5; contracts/run-loadout.md): the run plays with the
// loadout it was started with, never the bridge cache, and the lobby's push never reaches a
// running hero. create() cannot run in a unit test (runSceneObstacles.spec.ts), so the behaviour is
// tested on prototype probes and the order inside create()/beginRun() is pinned on the source.

// RunScene's private members the probes call, through the prototype.
const prototype = RunScene.prototype as unknown as Record<string, (...args: never[]) => unknown>

const createProbe = (members: Record<string, unknown> = {}) =>
  Object.assign(Object.create(RunScene.prototype) as Record<string, unknown>, members)

const callOn = <T>(probe: object, method: string, ...args: unknown[]): T =>
  (prototype[method] as unknown as (this: object, ...rest: unknown[]) => T).call(probe, ...args)

/** The run's loadout from the start answer: an archer with a bow and a gold bonus. */
const RUN_LOADOUT: HeroLoadout = {
  heroId: "archer",
  stats: { ...BASE_CHARACTER_STATS, atk: 77, hp: 430 },
  inventory: [],
  equipped: { weapon: toItemId("run-bow") },
  effects: { ...NO_RUN_EFFECTS, goldBonus: 0.2, lifesteal: 0.01 },
}

/** The lobby's copy in the bridge cache: another hero, other stats, no bonus. */
const LOBBY_LOADOUT: HeroLoadout = {
  heroId: "warrior",
  stats: { ...BASE_CHARACTER_STATS, atk: 999 },
  inventory: [],
  equipped: { weapon: toItemId("lobby-sword") },
  effects: NO_RUN_EFFECTS,
}

const RUN_DATA = {
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  stageLengthMs: 900_000,
  seed: "00112233445566778899aabbccddeeff",
}

// Tests that fill the bridge loadout cache leave it clean.
afterEach(() => phaserBridge.clear())

// ─── Source helpers ──────────────────────────────────────────────────────────

const SOURCE = readFileSync("src/game/scenes/RunScene.ts", "utf8")

/** The text of a class method, from its signature line to its closing brace (2-space indent). */
const methodBody = (signature: string): string => {
  const start = SOURCE.indexOf(`\n  ${signature}`)
  expect(start, `method ${signature}`).toBeGreaterThan(0)
  const end = SOURCE.indexOf("\n  }\n", start)
  return SOURCE.slice(start, end)
}

const countOf = (text: string, needle: string): number => text.split(needle).length - 1

// ─── init ────────────────────────────────────────────────────────────────────

describe("RunScene.init keeps the run's loadout", () => {
  it("stores the loadout of the run data", () => {
    const probe = createProbe()

    callOn(probe, "init", { ...RUN_DATA, loadout: RUN_LOADOUT })

    expect(probe.currentLoadout).toBe(RUN_LOADOUT)
  })

  it("stores null on the idle cold boot", () => {
    const probe = createProbe({ currentLoadout: RUN_LOADOUT })

    callOn(probe, "init", {})

    expect(probe.currentLoadout).toBeNull()
  })
})

// ─── runLoadout ──────────────────────────────────────────────────────────────

describe("RunScene.runLoadout", () => {
  it("returns the run's loadout on a run boot, even when the bridge cache holds another", () => {
    phaserBridge.emit("cmd:sync-loadout", LOBBY_LOADOUT)
    const probe = createProbe({ shouldAutoStart: true, currentLoadout: RUN_LOADOUT })

    expect(callOn(probe, "runLoadout")).toBe(RUN_LOADOUT)
  })

  it("returns null on a run boot without a loadout, never the bridge cache", () => {
    phaserBridge.emit("cmd:sync-loadout", LOBBY_LOADOUT)
    const probe = createProbe({ shouldAutoStart: true, currentLoadout: null })

    expect(callOn(probe, "runLoadout")).toBeNull()
  })

  it("returns the bridge cache only on the idle cold boot", () => {
    phaserBridge.emit("cmd:sync-loadout", LOBBY_LOADOUT)
    const probe = createProbe({ shouldAutoStart: false, currentLoadout: null })

    expect(callOn(probe, "runLoadout")).toBe(LOBBY_LOADOUT)
  })
})

// ─── applyRunEffects (FR-003) ────────────────────────────────────────────────

describe("RunScene.applyRunEffects with the run's effects", () => {
  it("sets the run's gold bonus for kill gold and for the boss director's chest gold", () => {
    const probe = createProbe({
      goldBonus: 0,
      hitEffects: { setEffects: vi.fn() },
      bossDir: { setGoldBonus: vi.fn() },
      specialSkills: { setCooldownReduction: vi.fn() },
    }) as Record<string, unknown> & { bossDir: { setGoldBonus: ReturnType<typeof vi.fn> } }

    callOn(probe, "applyRunEffects", RUN_LOADOUT.effects)

    expect(probe.goldBonus).toBe(0.2)
    expect(probe.bossDir.setGoldBonus).toHaveBeenCalledWith(0.2)
  })
})

// ─── onLoadoutSync (FR-004) ──────────────────────────────────────────────────

describe("RunScene.onLoadoutSync", () => {
  const createSyncProbe = (waitingForStart: boolean) =>
    createProbe({
      waitingForStart,
      currentResumeSnapshot: null,
      player: { applyStats: vi.fn(), updateAppearance: vi.fn() },
      applyRunEffects: vi.fn(),
    }) as Record<string, unknown> & {
      player: {
        applyStats: ReturnType<typeof vi.fn>
        updateAppearance: ReturnType<typeof vi.fn>
      }
      applyRunEffects: ReturnType<typeof vi.fn>
    }

  it("changes nothing on the hero during a run: no stats, no effects, no redraw", () => {
    const probe = createSyncProbe(false)

    callOn(probe, "onLoadoutSync", LOBBY_LOADOUT)

    expect(probe.player.applyStats).not.toHaveBeenCalled()
    expect(probe.applyRunEffects).not.toHaveBeenCalled()
    expect(probe.player.updateAppearance).not.toHaveBeenCalled()
  })

  it("applies the lobby's loadout while the scene idles in the lobby", () => {
    const probe = createSyncProbe(true)

    callOn(probe, "onLoadoutSync", LOBBY_LOADOUT)

    expect(probe.player.applyStats).toHaveBeenCalledWith(LOBBY_LOADOUT.stats)
    expect(probe.applyRunEffects).toHaveBeenCalledWith(LOBBY_LOADOUT.effects)
    expect(probe.player.updateAppearance).toHaveBeenCalledWith({
      inventory: LOBBY_LOADOUT.inventory,
      equipped: LOBBY_LOADOUT.equipped,
    })
  })
})

// ─── Order in create() and beginRun() (source) ───────────────────────────────

describe("RunScene create() and beginRun() use the run's loadout (source)", () => {
  // Read inside each test, so a missing method fails that test only.
  const createBody = () => methodBody("create(): void {")

  it("builds the player and its look from this.runLoadout()", () => {
    const create = createBody()
    const loadoutAt = create.indexOf("this.runLoadout()")
    const playerAt = create.indexOf("new Player(this, 0, 0, loadout.stats, loadout.heroId)")
    const lookAt = create.indexOf(
      "this.player.updateAppearance({ inventory: loadout.inventory, equipped: loadout.equipped })"
    )
    expect(loadoutAt).toBeGreaterThan(0)
    expect(playerAt).toBeGreaterThan(loadoutAt)
    expect(lookAt).toBeGreaterThan(playerAt)
    // The local loadout is the run's; the bridge cache only stands in once the boot went idle.
    expect(create).toContain("const runLoadout = this.runLoadout()")
    expect(create).toContain("const loadout = runLoadout ?? this.readLoadout()")
  })

  it("stays idle with an error on a run boot without a loadout, before the run is wired", () => {
    const create = createBody()
    const loadoutAt = create.indexOf("const runLoadout = this.runLoadout()")
    const guard = create.slice(loadoutAt, create.indexOf("new Player("))
    expect(guard).toContain("if (runLoadout === null)")
    expect(guard).toContain("console.error(")
    expect(guard).toContain("this.shouldAutoStart = false")
    expect(create.indexOf("buildRunRandomWiring(")).toBeGreaterThan(loadoutAt)
  })

  it("applies the effects once, in create() before beginRun(), from the run's loadout", () => {
    const create = createBody()
    const onLoadoutSync = methodBody("private onLoadoutSync(")
    const call = "this.applyRunEffects("
    expect(countOf(SOURCE, call) - countOf(onLoadoutSync, call)).toBe(1)
    expect(countOf(create, call)).toBe(1)
    const effectsAt = create.indexOf("this.applyRunEffects(loadout.effects)")
    expect(effectsAt).toBeGreaterThan(create.indexOf("const loadout = runLoadout"))
    expect(create.indexOf("this.beginRun()")).toBeGreaterThan(effectsAt)
  })

  it("no longer reads the bridge cache in beginRun()", () => {
    const beginRun = methodBody("private beginRun(): void {")
    expect(beginRun).not.toContain("readLoadout")
    expect(beginRun).not.toContain("this.applyRunEffects(")
    expect(beginRun).not.toContain("updateAppearance")
  })

  it("hands the cmd:sync-loadout listener to onLoadoutSync", () => {
    expect(createBody()).toMatch(
      /phaserBridge\.on\("cmd:sync-loadout", \((\w+)\) =>\s+this\.onLoadoutSync\(\1\)\s*\)/
    )
  })
})

// ─── Resume with the saved loadout and HP (FR-006, FR-007) ───────────────────

describe("RunScene resume uses the saved loadout", () => {
  const SAVED_WEAPON: EquippedWeaponInfo = {
    weaponType: "bow",
    damage: 90,
    cooldown: 700,
    range: 400,
  }
  const resumeSnapshot = (overrides: Partial<MidRunSnapshot> = {}) =>
    ({ currentHp: 430, equippedWeapon: SAVED_WEAPON, ...overrides }) as MidRunSnapshot

  it("init with a resume snapshot stores the payload loadout, and runLoadout() builds from it", () => {
    phaserBridge.emit("cmd:sync-loadout", LOBBY_LOADOUT)
    const probe = createProbe()

    callOn(probe, "init", { ...RUN_DATA, loadout: RUN_LOADOUT, resumeSnapshot: resumeSnapshot() })

    expect(probe.currentLoadout).toBe(RUN_LOADOUT)
    expect(callOn(probe, "runLoadout")).toBe(RUN_LOADOUT)
  })

  it("restores the saved HP unchanged under the max and keeps the saved weapon info", () => {
    const probe = createProbe({ player: { hp: 1, maxHp: 500 }, currentWeaponInfo: null }) as Record<
      string,
      unknown
    > & { player: { hp: number } }

    callOn(probe, "restoreSavedHeroState", resumeSnapshot())

    expect(probe.player.hp).toBe(430)
    expect(probe.currentWeaponInfo).toBe(SAVED_WEAPON)
  })

  it("keeps the weapon resolved at start when the save has none, and still guards the HP", () => {
    const startWeapon: EquippedWeaponInfo = { ...SAVED_WEAPON, damage: 1 }
    const probe = createProbe({
      player: { hp: 1, maxHp: 300 },
      currentWeaponInfo: startWeapon,
    }) as Record<string, unknown> & { player: { hp: number } }

    callOn(probe, "restoreSavedHeroState", resumeSnapshot({ equippedWeapon: undefined }))

    expect(probe.player.hp).toBe(300)
    expect(probe.currentWeaponInfo).toBe(startWeapon)
  })

  it("beginRun() restores the HP through restoreSavedHeroState()", () => {
    const beginRun = methodBody("private beginRun(): void {")
    const restoreAt = beginRun.indexOf("this.restoreSavedHeroState(resume)")
    expect(restoreAt).toBeGreaterThan(0)
    // The hero state comes back before the hero is put back at its saved position.
    const positionAt = beginRun.indexOf("resolveResumePosition(")
    expect(positionAt).toBeGreaterThan(restoreAt)
  })

  it("replays the run passives in create() before beginRun() sets the HP", () => {
    const create = methodBody("create(): void {")
    const passivesAt = create.indexOf("this.createSkillProgression(")
    expect(passivesAt).toBeGreaterThan(0)
    expect(create.indexOf("this.beginRun()")).toBeGreaterThan(passivesAt)
  })
})

// ─── Resume with the saved skill cooldowns (FR-008, FR-009) ──────────────────

// Feature 038 T008 (US3; research R6, R7): a resume puts the saved special skill cooldown and the
// active skills' cast progress back, so a reload does not refresh the skills.
describe("RunScene.restoreSkillCooldowns", () => {
  const createCooldownProbe = () =>
    createProbe({
      specialSkills: { restoreCooldown: vi.fn() },
      activeSkills: { restoreCooldowns: vi.fn() },
    }) as Record<string, unknown> & {
      specialSkills: { restoreCooldown: ReturnType<typeof vi.fn> }
      activeSkills: { restoreCooldowns: ReturnType<typeof vi.fn> }
    }

  const savedRun = (overrides: Partial<MidRunSnapshot> = {}) =>
    ({ currentHp: 430, ...overrides }) as MidRunSnapshot

  it("gives the special skill system the saved remaining time", () => {
    const probe = createCooldownProbe()

    callOn(probe, "restoreSkillCooldowns", savedRun({ specialCooldownMs: 10_000 }))

    expect(probe.specialSkills.restoreCooldown).toHaveBeenCalledTimes(1)
    expect(probe.specialSkills.restoreCooldown).toHaveBeenCalledWith(10_000)
  })

  it("restores a save without the special cooldown as ready (0)", () => {
    const probe = createCooldownProbe()

    callOn(probe, "restoreSkillCooldowns", savedRun())

    expect(probe.specialSkills.restoreCooldown).toHaveBeenCalledWith(0)
  })

  it("hands the saved active skill progress to the active skill system", () => {
    const probe = createCooldownProbe()
    const activeCooldowns = { fireball: 2_300, twin_fang: 150 }

    callOn(probe, "restoreSkillCooldowns", savedRun({ activeCooldowns }))

    expect(probe.activeSkills.restoreCooldowns).toHaveBeenCalledTimes(1)
    expect(probe.activeSkills.restoreCooldowns).toHaveBeenCalledWith(activeCooldowns)
  })

  it("hands an empty set to the active skill system when the save has none", () => {
    const probe = createCooldownProbe()

    callOn(probe, "restoreSkillCooldowns", savedRun())

    expect(probe.activeSkills.restoreCooldowns).toHaveBeenCalledWith({})
  })

  it("beginRun() restores them after the loot, before the first ring event and the first save", () => {
    const beginRun = methodBody("private beginRun(): void {")
    const call = "this.restoreSkillCooldowns(resume)"
    expect(countOf(beginRun, call)).toBe(1)
    const restoreAt = beginRun.indexOf(call)
    // Inside the resume block, after its loot hydration.
    expect(restoreAt).toBeGreaterThan(beginRun.indexOf("if (resume) {"))
    expect(restoreAt).toBeGreaterThan(beginRun.indexOf("hydrateRunLoot("))
    // The first ring event and the first save already carry the restored values.
    expect(beginRun.indexOf("this.specialSkills.emitCooldownNow()")).toBeGreaterThan(restoreAt)
    expect(beginRun.indexOf("this.saveHeartbeatSnapshot()")).toBeGreaterThan(restoreAt)
  })

  it("create() rebuilds the skills from the saved upgrades before beginRun() restores them", () => {
    const create = methodBody("create(): void {")
    const skillsAt = create.indexOf("this.createSkillProgression(")
    expect(skillsAt).toBeGreaterThan(0)
    expect(create.indexOf("this.beginRun()")).toBeGreaterThan(skillsAt)
  })
})

// ─── Enemy spawn strength (FR-010) ───────────────────────────────────────────

// Feature 038 T009 (US4; research R8; data-model section 3): a resume brings each saved enemy back
// with the strength it spawned with, not re-scaled to the save time. The probe's pool hands out
// real enemies on a sprite stub, so `spawn()` sets their stats as in the game.
describe("RunScene.hydrateEnemies restores the spawn strength", () => {
  const ONE_MINUTE_MS = 60_000
  const FIVE_MINUTES_MS = 5 * 60_000
  const atOneMinute = scaleEnemyStats("grunt", ONE_MINUTE_MS, 1)

  type EnemySprite = ReturnType<typeof createSpriteStub>

  const createHydrateProbe = () => {
    const spawned: Array<{ enemy: Enemy; sprite: EnemySprite }> = []
    const probe = createProbe({
      currentStageId: toStageId("stage_1"),
      enemies: {
        acquire: () => {
          const sprite = Object.assign(createSpriteStub(), { on: vi.fn(), play: vi.fn() })
          const scene = { physics: { add: { sprite: vi.fn(() => sprite) } } }
          const enemy = new Enemy(scene as unknown as Phaser.Scene)
          spawned.push({ enemy, sprite })
          return enemy
        },
      },
    })
    const hydrate = (saved: ReadonlyArray<EnemySnapshot>, stageTimeMs: number): void =>
      callOn(probe, "hydrateEnemies", saved, stageTimeMs)
    return { hydrate, spawned }
  }

  it("brings a grunt from 1:00 saved at 5:00 back with 40 max HP, 20 HP and its 1:00 damage and speed", () => {
    const { hydrate, spawned } = createHydrateProbe()

    hydrate(
      [
        {
          archetypeId: "grunt",
          isElite: false,
          x: 12,
          y: -8,
          hp: 20,
          maxHp: 40,
          damage: atOneMinute.damage,
          moveSpeed: atOneMinute.moveSpeed,
        },
      ],
      FIVE_MINUTES_MS
    )

    const grunt = spawned[0].enemy
    expect(grunt.maxHp).toBe(40)
    expect(grunt.hp).toBe(20)
    expect(grunt.damage).toBe(atOneMinute.damage)
    expect(grunt.moveSpeed).toBe(atOneMinute.moveSpeed)
    // The save-time strength is another one, so a re-scale would show.
    const atSaveTime = scaleEnemyStats("grunt", FIVE_MINUTES_MS, 1)
    expect(grunt.damage).not.toBe(atSaveTime.damage)
    expect(grunt.moveSpeed).not.toBe(atSaveTime.moveSpeed)
  })

  it("keeps an elite's saved strength and its elite look", () => {
    const { hydrate, spawned } = createHydrateProbe()
    const spawnedElite = scaleEnemyStats("elite", 2 * ONE_MINUTE_MS, 1)

    hydrate(
      [
        {
          archetypeId: "elite",
          isElite: true,
          x: 0,
          y: 0,
          hp: 300,
          maxHp: spawnedElite.hp,
          damage: spawnedElite.damage,
          moveSpeed: spawnedElite.moveSpeed,
        },
      ],
      11 * ONE_MINUTE_MS
    )

    const { enemy: elite, sprite } = spawned[0]
    expect(elite.maxHp).toBe(spawnedElite.hp)
    expect(elite.hp).toBe(300)
    expect(elite.damage).toBe(spawnedElite.damage)
    expect(elite.moveSpeed).toBe(spawnedElite.moveSpeed)
    expect(elite.isElite).toBe(true)
    expect(elite.baseTint).toBe(ELITE_TINT)
    expect(sprite.setTint).toHaveBeenLastCalledWith(ELITE_TINT)
    const scales = sprite.setScale.mock.calls.map(([scale]) => scale as number)
    expect(scales[scales.length - 1]).toBeCloseTo(
      scales[scales.length - 2] * ELITE_SCALE_MULTIPLIER
    )
  })

  it("keeps a splitter copy's saved strength and its share of the parent's XP and gold", () => {
    const { hydrate, spawned } = createHydrateProbe()

    hydrate(
      [
        {
          archetypeId: "splitterCopy",
          isElite: false,
          x: 0,
          y: 0,
          hp: 30,
          xpValue: 2,
          goldValue: 3,
          maxHp: 70,
          damage: 9,
          moveSpeed: 101,
        },
      ],
      FIVE_MINUTES_MS
    )

    const copy = spawned[0].enemy
    expect([copy.maxHp, copy.hp, copy.damage, copy.moveSpeed]).toEqual([70, 30, 9, 101])
    expect([copy.xpValue, copy.goldValue]).toEqual([2, 3])
  })

  it("re-scales an entry saved before 038 to the save time, as before", () => {
    const { hydrate, spawned } = createHydrateProbe()
    const atSaveTime = scaleEnemyStats("grunt", FIVE_MINUTES_MS, 1)

    hydrate([{ archetypeId: "grunt", isElite: false, x: 0, y: 0, hp: 20 }], FIVE_MINUTES_MS)

    const grunt = spawned[0].enemy
    expect(grunt.maxHp).toBe(atSaveTime.hp)
    expect(grunt.hp).toBe(20)
    expect(grunt.damage).toBe(atSaveTime.damage)
    expect(grunt.moveSpeed).toBe(atSaveTime.moveSpeed)
  })

  it("clamps a saved HP above the saved max HP", () => {
    const { hydrate, spawned } = createHydrateProbe()

    hydrate(
      [
        {
          archetypeId: "grunt",
          isElite: false,
          x: 0,
          y: 0,
          hp: 999,
          maxHp: 40,
          damage: atOneMinute.damage,
          moveSpeed: atOneMinute.moveSpeed,
        },
      ],
      FIVE_MINUTES_MS
    )

    expect(spawned[0].enemy.hp).toBe(40)
  })
})
