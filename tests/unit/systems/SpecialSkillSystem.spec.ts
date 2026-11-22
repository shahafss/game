import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { getHeroConfig } from "@/data/heroes.config"
import { effectiveSkillCooldownMs } from "@/data/itemOptions.rules"
import { BLINK_TARGETING_LIMIT_MS, BLINK_TIME_SCALE } from "@/data/specialSkills.config"
import { makeSystem, MAGE_COOLDOWN_MS } from "tests/helpers/specialSkillHarness"
import { makeTestRng } from "../../helpers/runRandomFixture"

// The warrior gets a distinct cooldown so the tests prove where the length comes from.
// A file-level vi.mock of the hero config cannot work here: tests/setup.ts imports
// PhaserBridge (and with it SpecialSkillSystem and the hero config) before this file's mocks
// register, so the already-cached module would win. The config entry is patched and restored.
const WARRIOR_COOLDOWN_MS = 3000

const warriorSkillConfig = getHeroConfig("warrior")?.specialSkill
const originalWarriorCooldownMs = warriorSkillConfig?.cooldownMs

beforeEach(() => {
  if (warriorSkillConfig) warriorSkillConfig.cooldownMs = WARRIOR_COOLDOWN_MS
})

afterEach(() => {
  if (warriorSkillConfig && originalWarriorCooldownMs !== undefined) {
    warriorSkillConfig.cooldownMs = originalWarriorCooldownMs
  }
  // vitest.config.ts has no restoreMocks: undo spies and fake timers explicitly.
  vi.restoreAllMocks()
  vi.useRealTimers()
})

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("SpecialSkillSystem cooldown", () => {
  // Feature 011 T013 (research R4). The warrior's cooldown is patched to 3,000 ms above.
  it("shortens the cooldown by skillCooldownReduction and reports it", () => {
    const { useSkill, cooldownSpy } = makeSystem("warrior", [], makeTestRng("skills"), 0.25)
    useSkill()
    expect(cooldownSpy).toHaveBeenCalledWith({
      remainingMs: effectiveSkillCooldownMs(WARRIOR_COOLDOWN_MS, 0.25),
      cooldownMs: 2250,
    })
  })

  it("takes the reduction after construction too, while the skill is ready", () => {
    const { system, useSkill, cooldownSpy } = makeSystem("warrior")
    system.setCooldownReduction(0.25)
    useSkill()
    expect(cooldownSpy).toHaveBeenCalledWith({ remainingMs: 2250, cooldownMs: 2250 })
  })

  it("(a) emits the full cooldown on activation, using the hero's configured length", () => {
    const { useSkill, cooldownSpy } = makeSystem("warrior")
    useSkill()
    expect(cooldownSpy).toHaveBeenCalledTimes(1)
    expect(cooldownSpy).toHaveBeenCalledWith({
      remainingMs: WARRIOR_COOLDOWN_MS,
      cooldownMs: WARRIOR_COOLDOWN_MS,
    })
  })

  it("(b) rejects a second command before any update and emits nothing", () => {
    const { useSkill, cooldownSpy, scene } = makeSystem("warrior")
    useSkill()
    const graphicsCallsAfterFirst = scene.add.graphics.mock.calls.length
    cooldownSpy.mockClear()

    useSkill()

    expect(cooldownSpy).not.toHaveBeenCalled()
    expect(scene.add.graphics.mock.calls.length).toBe(graphicsCallsAfterFirst)
  })

  it("(c) throttles progress events to one per 100 ms of cooldown progress", () => {
    const { system, useSkill, cooldownSpy } = makeSystem("warrior")
    useSkill()
    cooldownSpy.mockClear()

    system.update(50)
    system.update(50)

    expect(cooldownSpy).toHaveBeenCalledTimes(1)
    expect(cooldownSpy).toHaveBeenCalledWith({
      remainingMs: WARRIOR_COOLDOWN_MS - 100,
      cooldownMs: WARRIOR_COOLDOWN_MS,
    })
  })

  it("(d) emits remainingMs 0 exactly once, then accepts the next command", () => {
    const { system, useSkill, cooldownSpy } = makeSystem("warrior")
    useSkill()
    cooldownSpy.mockClear()

    system.update(WARRIOR_COOLDOWN_MS)
    system.update(16)

    expect(cooldownSpy).toHaveBeenCalledTimes(1)
    expect(cooldownSpy).toHaveBeenCalledWith({
      remainingMs: 0,
      cooldownMs: WARRIOR_COOLDOWN_MS,
    })

    cooldownSpy.mockClear()
    useSkill()
    expect(cooldownSpy).toHaveBeenCalledWith({
      remainingMs: WARRIOR_COOLDOWN_MS,
      cooldownMs: WARRIOR_COOLDOWN_MS,
    })
  })

  it("(e) holds the Mage cooldown during Void Blink targeting, then counts after the blink", () => {
    const { system, scene, useSkill, cooldownSpy } = makeSystem("mage")
    useSkill()
    expect(scene.input.once).toHaveBeenCalledTimes(1)
    expect(cooldownSpy).toHaveBeenCalledWith({
      remainingMs: MAGE_COOLDOWN_MS,
      cooldownMs: MAGE_COOLDOWN_MS,
    })
    cooldownSpy.mockClear()

    // FR-020: targeting is capped at 2 s (specs/001-rebaseline-bugfixes). The previous
    // update(10_000) would now trigger the automatic blink, so stay below the limit to keep
    // proving that a second command is rejected while targeting is open.
    system.update(1500)
    expect(cooldownSpy).not.toHaveBeenCalled()

    // A second command while targeting is open is rejected.
    useSkill()
    expect(cooldownSpy).not.toHaveBeenCalled()
    expect(scene.input.once).toHaveBeenCalledTimes(1)

    // The player taps a destination: the blink fires and the hold is released.
    const pointerHandler = scene.input.once.mock.calls[0][1] as (pointer: {
      worldX: number
      worldY: number
    }) => void
    pointerHandler({ worldX: 10, worldY: 20 })
    system.update(100)

    expect(cooldownSpy).toHaveBeenCalledTimes(1)
    const payload = cooldownSpy.mock.calls[0][0]
    expect(payload.cooldownMs).toBe(MAGE_COOLDOWN_MS)
    expect(payload.remainingMs).toBeLessThan(MAGE_COOLDOWN_MS)
    expect(payload.remainingMs).toBe(MAGE_COOLDOWN_MS - 100)
  })

  it("releases the Mage hold when the system is destroyed during Void Blink targeting", () => {
    const { system, scene, useSkill, cooldownSpy } = makeSystem("mage")
    useSkill()
    expect(scene.input.once).toHaveBeenCalledTimes(1)
    cooldownSpy.mockClear()

    // Targeting is still open: the hold freezes the cooldown, so nothing is emitted.
    system.update(100)
    expect(cooldownSpy).not.toHaveBeenCalled()

    // destroy() reaches tearDownBlink(), which must release the hold.
    system.destroy()
    system.update(100)

    expect(cooldownSpy).toHaveBeenCalledTimes(1)
    const payload = cooldownSpy.mock.calls[0][0]
    expect(payload.cooldownMs).toBe(MAGE_COOLDOWN_MS)
    expect(payload.remainingMs).toBeLessThan(MAGE_COOLDOWN_MS)
  })

  it("(f) disable() makes later commands emit nothing", () => {
    const { system, useSkill, cooldownSpy } = makeSystem("warrior")
    system.disable()
    useSkill()
    expect(cooldownSpy).not.toHaveBeenCalled()
  })

  it("(g) emitCooldownNow() emits the current state without changing it", () => {
    const { system, useSkill, cooldownSpy } = makeSystem("warrior")
    system.emitCooldownNow()
    expect(cooldownSpy).toHaveBeenLastCalledWith({
      remainingMs: 0,
      cooldownMs: WARRIOR_COOLDOWN_MS,
    })

    useSkill()
    system.update(1000)
    cooldownSpy.mockClear()
    system.emitCooldownNow()
    expect(cooldownSpy).toHaveBeenCalledTimes(1)
    expect(cooldownSpy).toHaveBeenCalledWith({
      remainingMs: WARRIOR_COOLDOWN_MS - 1000,
      cooldownMs: WARRIOR_COOLDOWN_MS,
    })
  })

  it("(h) takes the hero from player.heroId, not from the meta state", () => {
    const { system, useSkill, projectilePool, cooldownSpy } = makeSystem("archer")
    useSkill()
    // feature 027 T016: the Archer's skill is the Storm (the arrows leave from the orbit).
    system.update(1000)
    expect(projectilePool.acquire).toHaveBeenCalled()
    expect(cooldownSpy).toHaveBeenCalledWith({ remainingMs: 5000, cooldownMs: 5000 })
  })

  it("rejects commands while the scene is not active", () => {
    const { scene, useSkill, cooldownSpy } = makeSystem("warrior")
    scene.scene.isActive.mockReturnValue(false)
    useSkill()
    expect(cooldownSpy).not.toHaveBeenCalled()
  })
})

// Feature 027 T004 (research R5; contracts/special-skills.md): SpecialSkillSystem builds only the
// hero's own skill class and clears it on request.
describe("SpecialSkillSystem builds only the hero's own skill (feature 027)", () => {
  type Skills = { titansCleave: unknown; arrowStorm: unknown; voidBlink: unknown }
  const skillsOf = (system: unknown): Skills => system as Skills

  it("an archer run builds no Cleave or Blink objects", () => {
    const { system, scene } = makeSystem("archer")
    expect(skillsOf(system).arrowStorm).not.toBeNull()
    expect(skillsOf(system).titansCleave).toBeNull()
    expect(skillsOf(system).voidBlink).toBeNull()
    expect(scene.add.graphics).not.toHaveBeenCalled()
  })

  it("a warrior run builds no Blink objects (and no Storm)", () => {
    const { system } = makeSystem("warrior")
    expect(skillsOf(system).titansCleave).not.toBeNull()
    expect(skillsOf(system).voidBlink).toBeNull()
    expect(skillsOf(system).arrowStorm).toBeNull()
  })

  it("a mage run builds only the Blink", () => {
    const { system } = makeSystem("mage")
    expect(skillsOf(system).voidBlink).not.toBeNull()
    expect(skillsOf(system).titansCleave).toBeNull()
    expect(skillsOf(system).arrowStorm).toBeNull()
  })

  it("isWeaponOut is false while no Storm is out", () => {
    expect(makeSystem("archer").system.isWeaponOut).toBe(false)
    expect(makeSystem("warrior").system.isWeaponOut).toBe(false)
  })
})

describe("SpecialSkillSystem.clear (feature 027)", () => {
  it("tears an open Blink down: time scale 1, hold released, pointer handler off", () => {
    const { system, scene, useSkill, cooldownSpy } = makeSystem("mage")
    useSkill()
    expect(system.timeScale).toBe(0.2)
    const pointerHandler = scene.input.once.mock.calls[0][1]
    cooldownSpy.mockClear()
    system.update(100)
    expect(cooldownSpy).not.toHaveBeenCalled() // held

    system.clear()

    expect(system.timeScale).toBe(1)
    expect(system.isAimingBlink).toBe(false)
    expect(scene.input.off).toHaveBeenCalledWith("pointerdown", pointerHandler)
    system.update(100) // released: the cooldown counts again
    expect(cooldownSpy).toHaveBeenCalledTimes(1)
  })

  // feature 027 T016: the Storm has no queued volleys; it is stepped by update().
  it("stops a Storm in its orbit: no arrow after the clear", () => {
    const { system, useSkill, projectilePool } = makeSystem("archer")
    useSkill()
    system.update(1000)
    expect(system.isWeaponOut).toBe(true)
    projectilePool.acquire.mockClear()

    system.clear()
    system.update(3000)

    expect(projectilePool.acquire).not.toHaveBeenCalled()
    expect(system.isWeaponOut).toBe(false)
  })

  it("a cast after the clear throws the bow again", () => {
    const { system, useSkill, projectilePool } = makeSystem("archer")
    useSkill()
    system.clear()
    system.update(5000) // the cooldown ends
    projectilePool.acquire.mockClear()

    useSkill()
    system.update(1000)

    expect(projectilePool.acquire).toHaveBeenCalled()
  })

  it.each(["warrior", "archer", "mage"])("is safe to call twice (%s)", (heroId) => {
    const { system, useSkill } = makeSystem(heroId)
    useSkill()

    expect(() => {
      system.clear()
      system.clear()
    }).not.toThrow()
    expect(system.timeScale).toBe(1)
  })

  it("destroy() clears and may follow a clear()", () => {
    const { system, useSkill } = makeSystem("mage")
    useSkill()
    system.clear()

    expect(() => system.destroy()).not.toThrow()
    expect(system.timeScale).toBe(1)
  })
})

// Feature 039 T007 (research R4; contracts/run-clock.md "SpecialSkillSystem / VoidBlink"): the scene
// mirrors the Blink's time scale into its game time, tweens and sprite animations through
// onTimeScaleChange, which hears only real changes. tearDownBlink() sets 1 on every clear(), Blink
// open or not.
describe("SpecialSkillSystem onTimeScaleChange (feature 039)", () => {
  const tap = (scene: ReturnType<typeof makeSystem>["scene"]): void => {
    const handler = scene.input.once.mock.calls[0][1] as (pointer: {
      worldX: number
      worldY: number
      downTime: number
    }) => void
    handler({ worldX: 10, worldY: 20, downTime: 1 })
  }

  it("reports the Blink scale once at the Blink start and 1 once at the tapped blink", () => {
    const { system, scene, useSkill, onTimeScaleChange } = makeSystem("mage")

    useSkill()
    expect(onTimeScaleChange.mock.calls).toEqual([[BLINK_TIME_SCALE]])
    system.update(500)
    tap(scene)

    expect(onTimeScaleChange.mock.calls).toEqual([[BLINK_TIME_SCALE], [1]])
  })

  it("reports 1 once at the automatic blink", () => {
    const { system, useSkill, onTimeScaleChange } = makeSystem("mage", [], () => 0.9)

    useSkill()
    system.update(BLINK_TARGETING_LIMIT_MS)
    system.update(16)

    expect(onTimeScaleChange.mock.calls).toEqual([[BLINK_TIME_SCALE], [1]])
  })

  it("reports 1 once at a clear() while aiming, and nothing on the clears after it", () => {
    const { system, useSkill, onTimeScaleChange } = makeSystem("mage")

    useSkill()
    system.clear()
    system.clear()
    system.destroy()

    expect(onTimeScaleChange.mock.calls).toEqual([[BLINK_TIME_SCALE], [1]])
  })

  it("a clear() with no Blink open does not call it", () => {
    const { system, scene, useSkill, onTimeScaleChange } = makeSystem("mage")

    system.clear()
    expect(onTimeScaleChange).not.toHaveBeenCalled()

    // After a finished Blink the scale is already 1.
    useSkill()
    tap(scene)
    onTimeScaleChange.mockClear()
    system.clear()
    system.destroy()

    expect(onTimeScaleChange).not.toHaveBeenCalled()
  })

  it.each(["warrior", "archer"])("is never called for the %s's skill", (heroId) => {
    const { system, useSkill, onTimeScaleChange } = makeSystem(heroId)

    useSkill()
    system.update(1000)
    system.clear()
    system.destroy()

    expect(onTimeScaleChange).not.toHaveBeenCalled()
  })
})

describe("SpecialSkillSystem cooldown save and restore (feature 038 T006, FR-008)", () => {
  it("savedCooldownMs is 0 when ready and the remaining time while counting", () => {
    const { system, useSkill } = makeSystem("warrior")
    expect(system.savedCooldownMs).toBe(0)
    useSkill()
    system.update(1000)
    expect(system.savedCooldownMs).toBe(WARRIOR_COOLDOWN_MS - 1000)
  })

  it("savedCooldownMs is the full cooldown while the Mage's Void Blink target is held", () => {
    const { system, useSkill } = makeSystem("mage")
    useSkill()
    system.update(1000)
    expect(system.savedCooldownMs).toBe(MAGE_COOLDOWN_MS)
  })

  it("restoreCooldown sets the remaining time and the next emitCooldownNow reports it", () => {
    const { system, cooldownSpy } = makeSystem("warrior")
    system.restoreCooldown(1800)
    cooldownSpy.mockClear()
    system.emitCooldownNow()
    expect(cooldownSpy).toHaveBeenCalledWith({
      remainingMs: 1800,
      cooldownMs: WARRIOR_COOLDOWN_MS,
    })
  })

  it("restoreCooldown clamps to the cooldown and treats a non-finite value as ready", () => {
    const { system } = makeSystem("warrior")
    system.restoreCooldown(99_999)
    expect(system.savedCooldownMs).toBe(WARRIOR_COOLDOWN_MS)
    system.restoreCooldown(Number.NaN)
    expect(system.savedCooldownMs).toBe(0)
  })

  it("a restored cooldown counts down and then accepts the next command", () => {
    const { system, useSkill, cooldownSpy } = makeSystem("warrior")
    system.restoreCooldown(500)
    cooldownSpy.mockClear()
    useSkill()
    expect(cooldownSpy).not.toHaveBeenCalled()

    system.update(500)
    cooldownSpy.mockClear()
    useSkill()
    expect(cooldownSpy).toHaveBeenCalledWith({
      remainingMs: WARRIOR_COOLDOWN_MS,
      cooldownMs: WARRIOR_COOLDOWN_MS,
    })
  })

  it("restore after setCooldownReduction keeps the restored value", () => {
    const { system } = makeSystem("warrior")
    system.setCooldownReduction(0.25)
    system.restoreCooldown(1000)
    expect(system.savedCooldownMs).toBe(1000)
  })

  it("restoring resets the emit accumulator so the next emit is a full interval away", () => {
    const { system, useSkill, cooldownSpy } = makeSystem("warrior")
    useSkill()
    system.update(60)
    system.restoreCooldown(2000)
    cooldownSpy.mockClear()

    system.update(60)
    expect(cooldownSpy).not.toHaveBeenCalled()
    system.update(40)
    expect(cooldownSpy).toHaveBeenCalledTimes(1)
  })

  it("restoring a Mage cooldown releases the hold, so it counts down", () => {
    const { system, useSkill } = makeSystem("mage")
    useSkill()
    system.restoreCooldown(3000)
    system.update(500)
    expect(system.savedCooldownMs).toBe(2500)
  })
})
