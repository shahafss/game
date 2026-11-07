import { describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { ProjectilePool } from "@/game/pools/ProjectilePool"
import type { ProjectileFireOptions } from "@/game/entities/Projectile"
import type { ActiveSkill } from "@/game/systems/ActiveSkillSystem"
import { createSceneStub } from "../../helpers/phaserStub"

// Feature 028 T016 (contracts/active-skills.md "Projectile seam"): the expired listener.

const fireOptions = (overrides: Partial<ProjectileFireOptions> = {}): ProjectileFireOptions => ({
  x: 0,
  y: 0,
  dirX: 1,
  dirY: 0,
  speed: 100,
  damage: 5,
  crit: false,
  rangeMs: 100,
  ...overrides,
})

const makeSkill = (): ActiveSkill => ({
  id: "twin_fang",
  setLevel: vi.fn(),
  update: vi.fn(),
  clear: vi.fn(),
})

const makePool = () => new ProjectilePool(createSceneStub() as unknown as Phaser.Scene, 4)

describe("ProjectilePool expired listener (feature 028)", () => {
  it("runs for an active projectile at range end, before the release", () => {
    const pool = makePool()
    const skill = makeSkill()
    const projectile = pool.acquire()
    if (!projectile) throw new Error("pool is empty")
    projectile.fire(fireOptions({ activeSkill: skill, damageMultiplier: 1 }))
    const seen: { alive: boolean; skill: ActiveSkill | null }[] = []
    pool.setExpiredListener((expired) => {
      seen.push({ alive: expired.alive, skill: expired.activeSkill })
    })

    pool.update(60)
    expect(seen).toHaveLength(0)
    pool.update(60)

    // The listener saw the projectile still alive and still owned by its skill
    expect(seen).toEqual([{ alive: true, skill }])
    expect(projectile.alive).toBe(false)
    expect(projectile.activeSkill).toBeNull()
  })

  it("never runs for a basic projectile", () => {
    const pool = makePool()
    const listener = vi.fn()
    pool.setExpiredListener(listener)
    const projectile = pool.acquire()
    projectile?.fire(fireOptions())

    pool.update(200)

    expect(listener).not.toHaveBeenCalled()
    expect(projectile?.alive).toBe(false)
  })

  it("does not run for an active projectile that is still flying or was released by a hit", () => {
    const pool = makePool()
    const listener = vi.fn()
    pool.setExpiredListener(listener)
    const flying = pool.acquire()
    const hit = pool.acquire()
    flying?.fire(fireOptions({ activeSkill: makeSkill(), rangeMs: 1000 }))
    hit?.fire(fireOptions({ activeSkill: makeSkill() }))
    if (hit) pool.release(hit)

    pool.update(200)

    expect(listener).not.toHaveBeenCalled()
    expect(flying?.alive).toBe(true)
  })

  it("releases an active projectile when no listener is set", () => {
    const pool = makePool()
    const projectile = pool.acquire()
    projectile?.fire(fireOptions({ activeSkill: makeSkill() }))

    pool.update(200)

    expect(projectile?.alive).toBe(false)
  })
})
