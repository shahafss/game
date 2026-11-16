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
  // Feature 036: no `crit` fire option any more (the crit is rolled at each hit)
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

// Feature 029 T006 (research R2): the wrapper starts at initialSize and grows to the capacity.
describe("ProjectilePool growth (feature 029)", () => {
  it("builds only initialSize projectiles at the start, then grows when they are all alive", () => {
    const pool = new ProjectilePool(createSceneStub() as unknown as Phaser.Scene, 100, 2)
    expect(pool.pool.all).toHaveLength(2)

    const first = pool.acquire()
    const second = pool.acquire()
    const third = pool.acquire()

    expect(first).not.toBeNull()
    expect(second).not.toBeNull()
    expect(third).not.toBeNull()
    expect(pool.pool.all.length).toBeGreaterThan(2)
    expect(pool.countAlive()).toBe(3)
  })

  it("puts a projectile built by growth in the physics group", () => {
    const scene = createSceneStub()
    const pool = new ProjectilePool(scene as unknown as Phaser.Scene, 10, 1)
    const group = pool.group as unknown as { add: ReturnType<typeof vi.fn> }
    pool.acquire()
    expect(group.add).toHaveBeenCalledTimes(1)

    pool.acquire()

    expect(group.add).toHaveBeenCalledTimes(pool.pool.all.length)
    expect(pool.pool.all.length).toBeGreaterThan(1)
  })

  it("returns null at the capacity", () => {
    const pool = new ProjectilePool(createSceneStub() as unknown as Phaser.Scene, 3, 1)

    for (let taken = 0; taken < 3; taken++) expect(pool.acquire()).not.toBeNull()

    expect(pool.acquire()).toBeNull()
  })
})
