import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { SpecialSkillSystem } from "@/game/systems/SpecialSkillSystem"
import { phaserBridge } from "@/game/PhaserBridge"
import { getHeroConfig } from "@/data/heroes.config"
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

// The warrior gets a distinct cooldown so the tests prove where the length comes from.
// A file-level vi.mock of the hero config cannot work here: tests/setup.ts imports
// PhaserBridge (and with it SpecialSkillSystem and the hero config) before this file's mocks
// register, so the already-cached module would win. The config entry is patched and restored.
const WARRIOR_COOLDOWN_MS = 3000
const MAGE_COOLDOWN_MS = 5000

const warriorSkillConfig = getHeroConfig("warrior")?.specialSkill
const originalWarriorCooldownMs = warriorSkillConfig?.cooldownMs

beforeEach(() => {
  if (warriorSkillConfig) warriorSkillConfig.cooldownMs = WARRIOR_COOLDOWN_MS
})

afterEach(() => {
  if (warriorSkillConfig && originalWarriorCooldownMs !== undefined) {
    warriorSkillConfig.cooldownMs = originalWarriorCooldownMs
  }
})

// ─── Helpers ──────────────────────────────────────────────────────────────────

const makeSystem = (heroId = "warrior") => {
  const sceneBase = createSceneStub()
  const scene = {
    ...sceneBase,
    // tearDownBlink stops and removes the aura tween; VFX tweens complete immediately.
    tweens: {
      add: vi.fn((config?: { onComplete?: () => void }) => {
        config?.onComplete?.()
        return { stop: vi.fn(), remove: vi.fn() }
      }),
    },
    // Arrow Storm schedules its waves here; run them immediately.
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
  }
  const enemyPool = createEnemyPoolStub()
  const projectilePool = { ...createProjectilePoolStub(), pool: { all: [] } }
  const onEnemyKilled = vi.fn()

  const system = new SpecialSkillSystem(
    scene as unknown as Phaser.Scene,
    player as unknown as Player,
    enemyPool as unknown as EnemyPool,
    projectilePool as unknown as ProjectilePool,
    { onEnemyKilled }
  )
  system.wireCommand()
  const cooldownSpy = spyOnBridge("run:special-cooldown")

  const useSkill = (): void => phaserBridge.emit("cmd:use-special-skill", {})

  return { system, scene, player, projectilePool, cooldownSpy, useSkill }
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("SpecialSkillSystem cooldown", () => {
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

    system.update(10_000)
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
    const { useSkill, projectilePool, cooldownSpy } = makeSystem("archer")
    useSkill()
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
