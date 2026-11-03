import { beforeEach, describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { WeaponSwing } from "@/game/entities/player/WeaponSwing"
import { BOW_KICK_TIMING, SWORD_SLASH_TIMING } from "@/data/heroArt.config"

// Feature 017 T014 (research R6), T040 (R17): the attack tweens run on a plain offset object,
// never on a sprite; the fist motion is today's.

interface TweenConfig {
  targets: unknown
  duration: number
  yoyo?: boolean
  ease: string
  onComplete?: () => void
  x?: { from: number; to: number }
  y?: { from: number; to: number }
  rotation?: { from: number; to: number }
  scaleMul?: { from: number; to: number }
}

interface MockTween {
  config: TweenConfig
  stop: ReturnType<typeof vi.fn>
  remove: ReturnType<typeof vi.fn>
}

const createScene = () => {
  const tweens: MockTween[] = []
  const scene = {
    tweens: {
      add: vi.fn((config: TweenConfig) => {
        const tween: MockTween = { config, stop: vi.fn(), remove: vi.fn() }
        tweens.push(tween)
        return tween
      }),
    },
  } as unknown as Phaser.Scene
  return { scene, tweens }
}

describe("WeaponSwing", () => {
  let subject: ReturnType<typeof createScene>
  let swing: WeaponSwing

  beforeEach(() => {
    subject = createScene()
    swing = new WeaponSwing(subject.scene)
  })

  it("starts at rest", () => {
    expect(swing.offset).toEqual({ x: 0, y: 0, rotation: 0, scaleMul: 1 })
  })

  // Feature 017 T040 (spec Clarifications "Phase C, T039"): the user replaced the values moved
  // from PlayerAnimator. One motion per weapon type, nothing else moves.
  it("sword: only a rotation about the handle, in steps that start and end at 0 (220 ms)", () => {
    swing.trigger("sword", 0.5)

    const steps: TweenConfig[] = [subject.tweens[0].config]
    // Finishing a step starts the next one (at most 6 steps in this loop)
    for (let guard = 0; guard < 6; guard++) {
      steps[steps.length - 1].onComplete?.()
      if (subject.tweens.length === steps.length) break
      steps.push(subject.tweens[steps.length].config)
    }

    expect(steps.length).toBeGreaterThanOrEqual(3)
    expect(steps[0].rotation?.from).toBe(0)
    for (let index = 1; index < steps.length; index++) {
      // No jump between two steps
      expect(steps[index].rotation?.from).toBe(steps[index - 1].rotation?.to)
    }
    expect(steps[steps.length - 1].rotation?.to).toBe(0)
    expect(Math.min(...steps.map((step) => step.rotation?.to ?? 0))).toBeLessThan(0)
    expect(Math.max(...steps.map((step) => step.rotation?.to ?? 0))).toBeCloseTo(1.1, 6)
    expect(steps.reduce((total, step) => total + step.duration, 0)).toBe(220)
    for (const step of steps) {
      expect(step.targets).toBe(swing.offset)
      expect(step.yoyo).toBeFalsy()
      expect(step.x).toBeUndefined()
      expect(step.y).toBeUndefined()
      expect(step.scaleMul).toBeUndefined()
    }
  })

  // Feature 017 T054 (research R19.10): the sword's phases come from the value the slash effect
  // (SwordSlashSystem) uses too, so the swing and the slash stay in sync.
  it("sword: the steps last the shared slash timing, wind-up then slash then recovery", () => {
    swing.trigger("sword", 0)

    const steps: TweenConfig[] = [subject.tweens[0].config]
    for (let guard = 0; guard < 6; guard++) {
      steps[steps.length - 1].onComplete?.()
      if (subject.tweens.length === steps.length) break
      steps.push(subject.tweens[steps.length].config)
    }

    expect(steps.map((step) => step.duration)).toEqual([
      SWORD_SLASH_TIMING.windUpMs,
      SWORD_SLASH_TIMING.slashMs,
      SWORD_SLASH_TIMING.recoverMs,
    ])
  })

  it.each([-1, 0, 1])("sword: no x or y movement with the aim at %s", (aimY) => {
    swing.trigger("sword", aimY)

    const { config } = subject.tweens[0]
    expect(config.x).toBeUndefined()
    expect(config.y).toBeUndefined()
    expect(swing.offset.x).toBe(0)
    expect(swing.offset.y).toBe(0)
  })

  // feature 017: T052 check, R19.10: the kick went backwards (x 0 to -4); the user wants the bow
  // to pop forward on an attack. +x is the facing direction (the art faces right and the parts
  // container mirrors it with the facing, like the fist's bump).
  // feature 017: T056 re-check, R19.11 (T059): the kick was one 110 ms tween out and back (its
  // peak 110 ms after the attack, with the arrow gone at once); it is two steps now, out over
  // BOW_KICK_TIMING.releaseMs and back over BOW_KICK_TIMING.recoverMs, so the peak is the release.
  const bowSteps = (): TweenConfig[] => {
    swing.trigger("bow", 1)
    const steps: TweenConfig[] = [subject.tweens[0].config]
    for (let guard = 0; guard < 4; guard++) {
      steps[steps.length - 1].onComplete?.()
      if (subject.tweens.length === steps.length) break
      steps.push(subject.tweens[steps.length].config)
    }
    return steps
  }

  it("bow: only a slight horizontal move forward, x 0 to +4 and back, in two steps", () => {
    const steps = bowSteps()

    expect(steps).toHaveLength(2)
    expect(steps[0].x).toEqual({ from: 0, to: 4 })
    expect(steps[0].x?.to).toBeGreaterThan(0)
    // no jump between the steps, and it ends at rest
    expect(steps[1].x).toEqual({ from: 4, to: 0 })
    for (const step of steps) {
      expect(step.targets).toBe(swing.offset)
      expect(step.rotation).toBeUndefined()
      expect(step.y).toBeUndefined()
      expect(step.scaleMul).toBeUndefined()
      expect(step.yoyo).toBeFalsy()
    }
  })

  it("bow: the forward peak comes after the shared release time, the way back after the recovery", () => {
    const steps = bowSteps()

    expect(steps.map((step) => step.duration)).toEqual([
      BOW_KICK_TIMING.releaseMs,
      BOW_KICK_TIMING.recoverMs,
    ])
    // the whole kick lasts as long as the other attacks' swings (220 ms), so nothing else moves
    expect(steps.reduce((total, step) => total + step.duration, 0)).toBe(220)
  })

  it("bow: a new attack restarts the kick from rest", () => {
    swing.trigger("bow", 0)
    swing.offset.x = 3
    swing.trigger("bow", 0)

    expect(subject.tweens[0].stop).toHaveBeenCalled()
    expect(swing.offset.x).toBe(0)
  })

  it("staff: only a slight scale-up, scaleMul 1 to 1.15 and back", () => {
    swing.trigger("staff", 1)

    const { config } = subject.tweens[0]
    expect(config.scaleMul).toEqual({ from: 1, to: 1.15 })
    expect(config.x).toBeUndefined()
    expect(config.y).toBeUndefined()
    expect(config.rotation).toBeUndefined()
    expect(config.yoyo).toBe(true)
  })

  it.each([undefined, "none" as const])("%s: x 0 to 4 and the vertical lunge", (weaponType) => {
    swing.trigger(weaponType, -1)

    const { config } = subject.tweens[0]
    expect(config.x).toEqual({ from: 0, to: 4 })
    expect(config.y).toEqual({ from: 0, to: -6 })
  })

  it("a new trigger stops the running tween and resets the offset", () => {
    swing.trigger("sword", 0)
    swing.offset.x = 5
    swing.offset.rotation = 0.9
    swing.offset.scaleMul = 1.2

    swing.trigger("bow", 0)

    expect(subject.tweens[0].stop).toHaveBeenCalledTimes(1)
    expect(subject.tweens[0].remove).toHaveBeenCalledTimes(1)
    expect(subject.tweens).toHaveLength(2)
    expect(swing.offset).toEqual({ x: 0, y: 0, rotation: 0, scaleMul: 1 })
  })

  it("puts the offset back to rest when the tween completes", () => {
    swing.trigger("staff", 0)
    swing.offset.x = -2
    swing.offset.scaleMul = 1.1

    subject.tweens[0].config.onComplete?.()

    expect(swing.offset).toEqual({ x: 0, y: 0, rotation: 0, scaleMul: 1 })
  })

  it("destroy stops the tween, and is safe to repeat", () => {
    swing.trigger("sword", 0)

    swing.destroy()
    swing.destroy()

    expect(subject.tweens[0].stop).toHaveBeenCalledTimes(1)
    expect(subject.tweens[0].remove).toHaveBeenCalledTimes(1)
  })
})
