import { describe, expect, it, vi } from "vitest"
import { RunScene } from "@/game/scenes/RunScene"
import { BasicAttackSystem } from "@/game/systems/BasicAttackSystem"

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
