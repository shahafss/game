import { describe, it, expect, afterEach, vi } from "vitest"
import { makeSystem } from "tests/helpers/specialSkillHarness"
import type { BlinkEnemyStub } from "tests/helpers/specialSkillHarness"
import { countSceneCreations } from "tests/helpers/phaserStub"

// Feature 027 T021 (FR-027, SC-007; research R15): the pools are built with the skill. 100 casts of
// each skill, each stepped until its art has ended and the cooldown is ready, make no creating call
// (add.*, make.*, tweens.add, time.delayedCall, texture creation) after construction.

afterEach(() => {
  vi.restoreAllMocks()
})

const CAST_COUNT = 100
const STEP_MS = 50
const MAX_STEPS_PER_CAST = 1000
/** Extra play time after the cooldown is ready, so the longest art (the Cleave impact) is over. */
const SETTLE_MS = 2_000

const makeEnemy = (x: number, y: number): BlinkEnemyStub => ({
  alive: true,
  spawnCount: 1,
  hp: 1000,
  takeDamage: vi.fn(() => false),
  sprite: { x, y, body: { velocity: { x: 0, y: 0 }, setVelocity: vi.fn() } },
  applyDamage: vi.fn(() => false),
})

describe("special skills allocate nothing per cast (SC-007)", () => {
  it.each(["warrior", "archer", "mage"])(
    "%s: 100 casts create no object, timer, tween or texture",
    (heroId) => {
      const enemies = [makeEnemy(60, 0), makeEnemy(-80, 40), makeEnemy(0, -120)]
      const subject = makeSystem(heroId, enemies)
      const creationsAfterConstruction = countSceneCreations(subject.scene)

      let acceptedCasts = 0
      for (let cast = 0; cast < CAST_COUNT; cast++) {
        const cooldownCallsBefore = subject.cooldownSpy.mock.calls.length
        subject.useSkill()
        if (subject.cooldownSpy.mock.calls.length > cooldownCallsBefore) acceptedCasts++

        const isCooldownReady = (): boolean => {
          const lastCall = subject.cooldownSpy.mock.calls.at(-1)
          return lastCall !== undefined && lastCall[0].remainingMs === 0
        }
        let steps = 0
        while (!isCooldownReady() && steps < MAX_STEPS_PER_CAST) {
          subject.system.update(STEP_MS)
          steps++
        }
        expect(isCooldownReady()).toBe(true)
        for (let settled = 0; settled < SETTLE_MS; settled += STEP_MS)
          subject.system.update(STEP_MS)
      }

      expect(acceptedCasts).toBe(CAST_COUNT)
      expect(countSceneCreations(subject.scene)).toBe(creationsAfterConstruction)
    }
  )

  it("counts what it should: a stray creating call is seen", () => {
    const subject = makeSystem("warrior")
    const before = countSceneCreations(subject.scene)
    const addImage = subject.scene.add.image as unknown as (...args: unknown[]) => unknown
    addImage(0, 0, "x")
    subject.scene.tweens.add({})
    expect(countSceneCreations(subject.scene)).toBe(before + 2)
  })
})
