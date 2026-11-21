import { describe, expect, it, vi } from "vitest"
import { ActiveCooldown } from "@/game/systems/actives/activeHelpers"
import { Fireball } from "@/game/systems/actives/Fireball"
import { GoldenWard } from "@/game/systems/actives/GoldenWard"
import { Shuriken } from "@/game/systems/actives/Shuriken"
import { ToxicPool } from "@/game/systems/actives/ToxicPool"
import { TwinFang } from "@/game/systems/actives/TwinFang"
import { WindBoomerang } from "@/game/systems/actives/WindBoomerang"
import { ActiveSkillSystem } from "@/game/systems/ActiveSkillSystem"
import type { ActiveSkill, ActiveSkillContext } from "@/game/systems/ActiveSkillSystem"
import {
  FIREBALL_LEVELS,
  SHURIKEN_LEVELS,
  TOXIC_POOL_LEVELS,
  TWIN_FANG_LEVELS,
  WIND_BOOMERANG_LEVELS,
} from "@/data/activeSkills.config"
import type { ActiveSkillId } from "@/types/skills"
import { createSceneStub } from "tests/helpers/phaserStub"
import { makeActiveContext, makeTarget } from "tests/helpers/activeSkillHarness"

// Feature 038 T007 (FR-009; research R7; data-model section 2): the progress of an active skill's
// cast cooldown is saved and restored, so a reload does not refresh it.

interface CooldownSkill extends ActiveSkill {
  readonly cooldownProgressMs: number
  restoreCooldownProgress(progressMs: number): void
}

const asCooldownSkill = (skill: ActiveSkill): CooldownSkill => skill as CooldownSkill

interface SkillCase {
  name: string
  id: ActiveSkillId
  /** Level 1 period in ms. */
  periodMs: number
  build: (context: ActiveSkillContext) => ActiveSkill
}

const CASES: SkillCase[] = [
  {
    name: "Fireball",
    id: "fireball",
    periodMs: FIREBALL_LEVELS[0].cooldownMs,
    build: (context) => new Fireball(context),
  },
  {
    name: "Shuriken",
    id: "shuriken",
    periodMs: SHURIKEN_LEVELS[0].cooldownMs,
    build: (context) => new Shuriken(context),
  },
  {
    name: "Toxic Pool",
    id: "toxic_pool",
    periodMs: TOXIC_POOL_LEVELS[0].cooldownMs,
    build: (context) => new ToxicPool(context),
  },
  {
    name: "Twin Fang",
    id: "twin_fang",
    periodMs: TWIN_FANG_LEVELS[0].cooldownMs,
    build: (context) => new TwinFang(context),
  },
  {
    name: "Wind Boomerang",
    id: "wind_boomerang",
    periodMs: WIND_BOOMERANG_LEVELS[0].cooldownMs,
    build: (context) => new WindBoomerang(context),
  },
]

const makeSkill = (skillCase: SkillCase) => {
  const harness = makeActiveContext({
    enemies: [makeTarget(200, 0)],
    scene: createSceneStub(),
  })
  const skill = skillCase.build(harness.context)
  skill.setLevel(1)
  return { ...harness, skill, cooldown: asCooldownSkill(skill) }
}

describe("ActiveCooldown", () => {
  it("progressMs reads the accumulator", () => {
    const cooldown = new ActiveCooldown()
    expect(cooldown.progressMs).toBe(0)
    cooldown.advance(300, 1_000)
    expect(cooldown.progressMs).toBe(300)
    cooldown.keepReady(1_000)
    expect(cooldown.progressMs).toBe(1_000)
  })

  it("restore sets the accumulator", () => {
    const cooldown = new ActiveCooldown()
    cooldown.restore(450)
    expect(cooldown.progressMs).toBe(450)
    expect(cooldown.advance(100, 1_000)).toBe(false)
    expect(cooldown.progressMs).toBe(550)
  })

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -5])(
    "restore of %s sets 0",
    (value) => {
      const cooldown = new ActiveCooldown()
      cooldown.advance(300, 1_000)
      cooldown.restore(value)
      expect(cooldown.progressMs).toBe(0)
    }
  )
})

describe.each(CASES)("$name cooldown progress", (skillCase) => {
  it("round-trips through cooldownProgressMs and restoreCooldownProgress", () => {
    const { skill, cooldown } = makeSkill(skillCase)
    skill.update(300, 1, 300)
    expect(cooldown.cooldownProgressMs).toBe(300)

    const { cooldown: other } = makeSkill(skillCase)
    other.restoreCooldownProgress(cooldown.cooldownProgressMs)
    expect(other.cooldownProgressMs).toBe(300)
  })

  it("casts after the saved time left and not before (US3 scenario 3)", () => {
    const { skill, cooldown } = makeSkill(skillCase)
    const leftMs = 500
    cooldown.restoreCooldownProgress(skillCase.periodMs - leftMs)

    skill.update(leftMs - 100, 1, leftMs - 100)
    expect(cooldown.cooldownProgressMs).toBe(skillCase.periodMs - 100)

    skill.update(100, 1, leftMs)
    // The cast paid one period: the progress fell back.
    expect(cooldown.cooldownProgressMs).toBeLessThan(100)
  })

  it("a restored progress of 0 or an invalid value starts a full period", () => {
    const { cooldown } = makeSkill(skillCase)
    cooldown.restoreCooldownProgress(Number.NaN)
    expect(cooldown.cooldownProgressMs).toBe(0)
    cooldown.restoreCooldownProgress(-1)
    expect(cooldown.cooldownProgressMs).toBe(0)
  })

  it("setLevel after a restore keeps the progress", () => {
    const { skill, cooldown } = makeSkill(skillCase)
    cooldown.restoreCooldownProgress(250)
    skill.setLevel(2)
    expect(cooldown.cooldownProgressMs).toBe(250)
  })
})

describe("Golden Ward", () => {
  it("has no cast cooldown members", () => {
    const harness = makeActiveContext({ scene: createSceneStub() })
    const ward = new GoldenWard(harness.context)
    expect("cooldownProgressMs" in ward).toBe(false)
    expect("restoreCooldownProgress" in ward).toBe(false)
  })
})

describe("ActiveSkillSystem cooldowns", () => {
  const buildSystem = () => {
    const harness = makeActiveContext({ scene: createSceneStub() })
    const system = new ActiveSkillSystem(harness.context)
    return { system, harness }
  }

  const progressOf = (system: ActiveSkillSystem): Map<ActiveSkillId, number> => {
    const seen = new Map<ActiveSkillId, number>()
    system.forEachCooldown((skillId, progressMs) => {
      seen.set(skillId, progressMs)
    })
    return seen
  }

  it("forEachCooldown visits exactly the skills that have a cast cooldown", () => {
    const { system } = buildSystem()
    system.addSkill("twin_fang")
    system.addSkill("golden_ward")
    system.addSkill("toxic_pool")
    system.update(200)

    expect(progressOf(system)).toEqual(
      new Map<ActiveSkillId, number>([
        ["twin_fang", 200],
        ["toxic_pool", 200],
      ])
    )
  })

  it("forEachCooldown visits nothing without skills", () => {
    const { system } = buildSystem()
    const callback = vi.fn()
    system.forEachCooldown(callback)
    expect(callback).not.toHaveBeenCalled()
  })

  it("restoreCooldowns sets the progress of the skills it holds and ignores other ids", () => {
    const { system } = buildSystem()
    system.addSkill("twin_fang")
    system.addSkill("golden_ward")

    system.restoreCooldowns({ twin_fang: 400, fireball: 900, golden_ward: 100 })

    expect(progressOf(system)).toEqual(new Map<ActiveSkillId, number>([["twin_fang", 400]]))
  })

  it("restoreCooldowns turns a value that is not a finite number >= 0 into 0", () => {
    const { system } = buildSystem()
    system.addSkill("twin_fang")
    system.addSkill("shuriken")
    system.addSkill("toxic_pool")
    system.update(200)

    system.restoreCooldowns({ twin_fang: Number.NaN, shuriken: -3, toxic_pool: "x" })

    expect(progressOf(system)).toEqual(
      new Map<ActiveSkillId, number>([
        ["twin_fang", 0],
        ["shuriken", 0],
        ["toxic_pool", 0],
      ])
    )
  })

  it.each([null, undefined, 5, "text", [1, 2]])(
    "restoreCooldowns ignores %s (not a plain object)",
    (saved) => {
      const { system } = buildSystem()
      system.addSkill("twin_fang")
      system.update(200)
      system.restoreCooldowns(saved)
      expect(progressOf(system)).toEqual(new Map<ActiveSkillId, number>([["twin_fang", 200]]))
    }
  )

  it("visits in registration order", () => {
    const { system } = buildSystem()
    system.addSkill("twin_fang")
    system.addSkill("shuriken")
    const callback = vi.fn()
    system.forEachCooldown(callback)
    expect(callback).toHaveBeenCalledTimes(2)
    expect(callback).toHaveBeenNthCalledWith(1, "twin_fang", 0)
    expect(callback).toHaveBeenNthCalledWith(2, "shuriken", 0)
  })
})
