// feature 028: replaces CombatSystem.spec.ts (weapon table removed)
import { describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import {
  ActiveSkillSystem,
  createActiveSkill,
  type ActiveSkill,
  type ActiveSkillContext,
  type ActiveSkillFactory,
} from "@/game/systems/ActiveSkillSystem"
import type { ActiveSkillId } from "@/types/skills"
import type { Player } from "@/game/entities/Player"
import type { Enemy } from "@/game/entities/Enemy"
import type { Projectile } from "@/game/entities/Projectile"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import { createPlayerStub, createSceneStub } from "tests/helpers/phaserStub"
import { makeActiveContext } from "tests/helpers/activeSkillHarness"
import { makeTestRng } from "../../helpers/runRandomFixture"

// Feature 028 T012 (FR-009, FR-010, FR-012; contracts/active-skills.md): the registry and the
// per-frame loop, with a fake ActiveSkill factory. The skill classes come in later tasks.

interface FakeSkill {
  id: ActiveSkillId
  setLevel: ReturnType<typeof vi.fn>
  update: ReturnType<typeof vi.fn>
  clear: ReturnType<typeof vi.fn>
}

const buildSystem = (cooldownFactor = 1) => {
  const built: FakeSkill[] = []
  const factory = vi.fn((id: ActiveSkillId) => {
    const skill: FakeSkill = {
      id,
      setLevel: vi.fn(),
      update: vi.fn(),
      clear: vi.fn(),
    }
    built.push(skill)
    return skill as unknown as ActiveSkill
  })
  const player = createPlayerStub()
  const context: ActiveSkillContext = {
    scene: {} as Phaser.Scene,
    player: player as unknown as Player,
    enemies: { all: [] } as unknown as EnemyPool,
    bosses: { allBosses: [] },
    projectiles: {} as unknown as ProjectilePool,
    random: makeTestRng("combat"),
    callbacks: { onEnemyKilled: vi.fn(), onBossKilled: vi.fn(), onDamageDealt: vi.fn() },
    getCooldownFactor: vi.fn(() => cooldownFactor),
  }
  const system = new ActiveSkillSystem(context, factory as ActiveSkillFactory)
  return { system, built, factory, player, context }
}

describe("ActiveSkillSystem registry", () => {
  it("addSkill builds the skill once and sets level 1; a second addSkill is a no-op", () => {
    const { system, built, factory } = buildSystem()

    system.addSkill("twin_fang")
    system.addSkill("twin_fang")

    expect(factory).toHaveBeenCalledTimes(1)
    expect(built).toHaveLength(1)
    expect(built[0].setLevel).toHaveBeenCalledTimes(1)
    expect(built[0].setLevel).toHaveBeenCalledWith(1)
  })

  it("setSkillLevel forwards the level, clamped to 1-5", () => {
    const { system, built } = buildSystem()
    system.addSkill("fireball")

    system.setSkillLevel("fireball", 3)
    system.setSkillLevel("fireball", 9)
    system.setSkillLevel("fireball", 0)

    expect(built[0].setLevel.mock.calls.map((call) => call[0])).toEqual([1, 3, 5, 1])
  })

  it("setSkillLevel on a skill that was never added does nothing", () => {
    const { system, built } = buildSystem()

    system.setSkillLevel("shuriken", 2)

    expect(built).toHaveLength(0)
    expect(system.getActiveSkills().size).toBe(0)
  })

  it("getActiveSkills lists the ids and their levels", () => {
    const { system } = buildSystem()
    system.addSkill("twin_fang")
    system.addSkill("toxic_pool")
    system.setSkillLevel("toxic_pool", 4)

    expect([...system.getActiveSkills()]).toEqual([
      ["twin_fang", 1],
      ["toxic_pool", 4],
    ])
  })

  it("an id the factory builds nothing for is registered but does nothing", () => {
    const player = createPlayerStub()
    const system = new ActiveSkillSystem(
      {
        scene: {} as Phaser.Scene,
        player: player as unknown as Player,
        enemies: { all: [] } as unknown as EnemyPool,
        bosses: { allBosses: [] },
        projectiles: {} as unknown as ProjectilePool,
        random: makeTestRng("combat"),
        callbacks: { onEnemyKilled: vi.fn(), onBossKilled: vi.fn(), onDamageDealt: vi.fn() },
        getCooldownFactor: () => 1,
      },
      () => null
    )

    system.addSkill("golden_ward")
    system.setSkillLevel("golden_ward", 2)

    expect(() => system.update(16)).not.toThrow()
    expect([...system.getActiveSkills()]).toEqual([["golden_ward", 2]])
  })
})

describe("ActiveSkillSystem.update", () => {
  it("calls every skill with the delta, the cooldown factor and the running elapsed time", () => {
    const { system, built } = buildSystem(0.7)
    system.addSkill("twin_fang")
    system.addSkill("fireball")

    system.update(100)
    system.update(50)

    for (const skill of built) {
      expect(skill.update.mock.calls).toEqual([
        [100, 0.7, 100],
        [50, 0.7, 150],
      ])
    }
  })

  it("reads the cooldown factor from the context every frame", () => {
    const { system, built, context } = buildSystem()
    system.addSkill("twin_fang")
    ;(context.getCooldownFactor as ReturnType<typeof vi.fn>).mockReturnValue(0.5)

    system.update(10)

    expect(built[0].update.mock.calls[0][1]).toBe(0.5)
  })

  it("ignores player.attackSpeed (FR-010)", () => {
    const { system, built, player } = buildSystem()
    system.addSkill("twin_fang")

    system.update(100)
    player.attackSpeed = 3
    system.update(100)

    expect(built[0].update.mock.calls.map((call) => [call[0], call[1]])).toEqual([
      [100, 1],
      [100, 1],
    ])
  })
})

describe("ActiveSkillSystem.clear", () => {
  it("reaches every skill", () => {
    const { system, built } = buildSystem()
    system.addSkill("twin_fang")
    system.addSkill("wind_boomerang")

    system.clear()

    expect(built.map((skill) => skill.clear.mock.calls.length)).toEqual([1, 1])
  })
})

// Feature 028 T016 (contracts/active-skills.md "Projectile seam"): hits, expiry and kills.
describe("ActiveSkillSystem projectile and kill hand-over", () => {
  const projectileOf = (skill: unknown) => ({ activeSkill: skill }) as unknown as Projectile
  const target = {} as Enemy

  it("resolveProjectileHit asks the owning skill and returns its answer", () => {
    const { system } = buildSystem()
    const resolveHit = vi.fn(() => false)
    const projectile = projectileOf({ resolveHit })

    expect(system.resolveProjectileHit(projectile, target, false, true)).toBe(false)
    expect(resolveHit).toHaveBeenCalledWith(projectile, target, false, true)
  })

  it("resolveProjectileHit releases when the skill has no resolveHit or the projectile no skill", () => {
    const { system } = buildSystem()
    expect(system.resolveProjectileHit(projectileOf({}), target, false, false)).toBe(true)
    expect(system.resolveProjectileHit(projectileOf(null), target, false, false)).toBe(true)
  })

  it("onProjectileExpired tells the owning skill, and ignores a projectile without one", () => {
    const { system } = buildSystem()
    const onExpired = vi.fn()
    const projectile = projectileOf({ onExpired })

    system.onProjectileExpired(projectile)
    system.onProjectileExpired(projectileOf(null))
    system.onProjectileExpired(projectileOf({}))

    expect(onExpired).toHaveBeenCalledTimes(1)
    expect(onExpired).toHaveBeenCalledWith(projectile)
  })

  it("onEnemyKilled reaches every skill that listens", () => {
    const onEnemyKilled = vi.fn()
    const { system } = buildSystem()
    const listening = new ActiveSkillSystem(
      {
        ...({} as ActiveSkillContext),
        getCooldownFactor: () => 1,
      },
      () => ({
        id: "toxic_pool",
        setLevel: vi.fn(),
        update: vi.fn(),
        clear: vi.fn(),
        onEnemyKilled,
      })
    )
    listening.addSkill("toxic_pool")

    system.addSkill("twin_fang")
    system.onEnemyKilled(target)
    listening.onEnemyKilled(target)

    expect(onEnemyKilled).toHaveBeenCalledTimes(1)
    expect(onEnemyKilled).toHaveBeenCalledWith(target)
  })
})

// Review W1 (T020-T022): every other test passes a fake factory, so a swapped class in the real
// map (`toxic_pool: GoldenWard`) would pass. The default factory builds the class of each id.
describe("ActiveSkillSystem default factory", () => {
  const ALL_ACTIVE_IDS: readonly ActiveSkillId[] = [
    "twin_fang",
    "fireball",
    "shuriken",
    "toxic_pool",
    "wind_boomerang",
    "golden_ward",
  ]

  it.each(ALL_ACTIVE_IDS)("builds the class of %s with a matching id", (skillId) => {
    const { context } = makeActiveContext({ scene: createSceneStub() })

    const skill = createActiveSkill(skillId, context)

    expect(skill?.id).toBe(skillId)
  })

  it("a system built with the default factory registers all six and keeps the ids", () => {
    const { context } = makeActiveContext({ scene: createSceneStub() })
    const system = new ActiveSkillSystem(context)

    ALL_ACTIVE_IDS.forEach((skillId) => system.addSkill(skillId))

    expect([...system.getActiveSkills().keys()]).toEqual(ALL_ACTIVE_IDS)
    expect(() => system.update(16)).not.toThrow()
  })
})
