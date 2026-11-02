import { describe, it, expect, vi } from "vitest"
import type * as Phaser from "phaser"
import { ArenaSystem } from "@/game/systems/ArenaSystem"
import { XpSystem } from "@/game/systems/XpSystem"
import { ARENA_RADIUS_PX } from "@/data/arena.rules"
import { createPlayerStub, createSceneStub } from "tests/helpers/phaserStub"
import type { Player } from "@/game/entities/Player"
import type { LevelUpDirector } from "@/game/systems/LevelUpDirector"

// Feature 015 T017 (research R5; FR-011, FR-012): the arena wall keeps the hero and the boss
// inside while the boss fight lasts, and touches nothing else.

const HERO_RADIUS = 13
const BOSS_MARGIN = 40

const makeArena = () => {
  const scene = createSceneStub()
  const arena = new ArenaSystem(scene as unknown as Phaser.Scene, {
    worldMin: -2000,
    worldMax: 2000,
    heroRadius: HERO_RADIUS,
    bossMargin: BOSS_MARGIN,
  })
  return { arena, scene }
}

const makeBossStub = (x: number, y: number) => ({ alive: true, sprite: { x, y } })

describe("ArenaSystem", () => {
  it("close() stores the centre, clamped so the circle fits in the world", () => {
    const { arena } = makeArena()
    arena.close(100, -50)
    expect(arena.isClosed).toBe(true)
    expect(arena.centreX).toBe(100)
    expect(arena.centreY).toBe(-50)

    arena.close(1990, -1990)
    expect(arena.centreX).toBe(2000 - ARENA_RADIUS_PX)
    expect(arena.centreY).toBe(-2000 + ARENA_RADIUS_PX)
  })

  it("restore() closes the arena at the saved centre as is, without the world fit", () => {
    const { arena } = makeArena()
    arena.restore(1990, -1990)
    expect(arena.isClosed).toBe(true)
    expect(arena.centreX).toBe(1990)
    expect(arena.centreY).toBe(-1990)
    const hero = createPlayerStub({ container: { x: 1990 + 900, y: -1990 } })
    arena.constrain(hero as unknown as Player, [])
    expect(hero.container.x).toBeCloseTo(1990 + ARENA_RADIUS_PX - HERO_RADIUS)
  })

  it("constrain() keeps the hero inside radius minus the hero radius", () => {
    const { arena } = makeArena()
    arena.close(0, 0)
    const hero = createPlayerStub({ container: { x: 900, y: 0 } })
    arena.constrain(hero as unknown as Player, [])
    expect(hero.container.x).toBeCloseTo(ARENA_RADIUS_PX - HERO_RADIUS)
    expect(hero.container.y).toBeCloseTo(0)

    const insideHero = createPlayerStub({ container: { x: 100, y: 100 } })
    arena.constrain(insideHero as unknown as Player, [])
    expect(insideHero.container).toEqual({ x: 100, y: 100 })
  })

  it("constrain() keeps a live boss sprite inside too and ignores dead ones", () => {
    const { arena } = makeArena()
    arena.close(0, 0)
    const hero = createPlayerStub({ container: { x: 0, y: 0 } })
    const liveBoss = makeBossStub(0, -1000)
    const deadBoss = { alive: false, sprite: { x: 5000, y: 5000 } }
    arena.constrain(hero as unknown as Player, [liveBoss, deadBoss])
    expect(liveBoss.sprite.y).toBeCloseTo(-(ARENA_RADIUS_PX - BOSS_MARGIN))
    expect(deadBoss.sprite).toEqual({ x: 5000, y: 5000 })
  })

  it("open() stops clamping", () => {
    const { arena } = makeArena()
    arena.close(0, 0)
    arena.open()
    expect(arena.isClosed).toBe(false)
    const hero = createPlayerStub({ container: { x: 900, y: 900 } })
    arena.constrain(hero as unknown as Player, [])
    expect(hero.container).toEqual({ x: 900, y: 900 })
  })

  it("constrain() does nothing before the first close", () => {
    const { arena } = makeArena()
    const hero = createPlayerStub({ container: { x: 900, y: 900 } })
    arena.constrain(hero as unknown as Player, [])
    expect(hero.container).toEqual({ x: 900, y: 900 })
  })

  it("creates the wall graphics once, however often the arena closes", () => {
    const { arena, scene } = makeArena()
    arena.close(0, 0)
    arena.open()
    arena.close(10, 10)
    arena.open()
    arena.close(20, 20)
    expect(scene.add.graphics).toHaveBeenCalledTimes(1)
  })

  it("does not allocate positions per frame (the same hero object is moved in place)", () => {
    const { arena } = makeArena()
    arena.close(0, 0)
    const hero = createPlayerStub({ container: { x: 900, y: 0 } })
    const container = hero.container
    arena.constrain(hero as unknown as Player, [])
    expect(hero.container).toBe(container)
  })
})

describe("XP gems are never clamped (FR-012)", () => {
  it("a gem outside the closed arena still homes to the hero and is collected", () => {
    const scene = createSceneStub()
    const hero = createPlayerStub({ container: { x: 0, y: 0 } })
    const addXp = vi.fn()
    const xp = new XpSystem(
      scene as unknown as Phaser.Scene,
      hero as unknown as Player,
      { addXp } as unknown as LevelUpDirector,
      4
    )
    const arena = new ArenaSystem(scene as unknown as Phaser.Scene, {
      worldMin: -2000,
      worldMax: 2000,
      heroRadius: HERO_RADIUS,
      bossMargin: BOSS_MARGIN,
    })
    arena.close(0, 0)
    xp.spawnGem(1500, 0, 7)

    for (let frame = 0; frame < 600 && addXp.mock.calls.length === 0; frame++) {
      xp.update(16)
      arena.constrain(hero as unknown as Player, [])
    }

    expect(addXp).toHaveBeenCalledWith(7)
  })
})

// Feature 021 T016 (FR-012; research R6): the arena tells its obstacle link when it closes, is
// restored and opens.
describe("ArenaSystem - obstacle link", () => {
  const makeLink = (opens = true) => ({
    closeArena: vi.fn(),
    openArena: vi.fn(() => opens),
  })

  it("close() fades the obstacles in the arena circle", () => {
    const { arena } = makeArena()
    const link = makeLink()
    arena.setObstacleLink(link, vi.fn())

    arena.close(100, -50)

    expect(link.closeArena).toHaveBeenCalledTimes(1)
    expect(link.closeArena).toHaveBeenCalledWith(100, -50, ARENA_RADIUS_PX, false)
  })

  it("close() passes the world-fitted centre", () => {
    const { arena } = makeArena()
    const link = makeLink()
    arena.setObstacleLink(link, vi.fn())

    arena.close(1990, -1990)

    expect(link.closeArena).toHaveBeenCalledWith(
      2000 - ARENA_RADIUS_PX,
      -2000 + ARENA_RADIUS_PX,
      ARENA_RADIUS_PX,
      false
    )
  })

  it("restore() hides them at once", () => {
    const { arena } = makeArena()
    const link = makeLink()
    arena.setObstacleLink(link, vi.fn())

    arena.restore(300, 200)

    expect(link.closeArena).toHaveBeenCalledWith(300, 200, ARENA_RADIUS_PX, true)
  })

  it("open() after a close gives them back and reports it when some returned", () => {
    const { arena } = makeArena()
    const link = makeLink(true)
    const onObstaclesReturned = vi.fn()
    arena.setObstacleLink(link, onObstaclesReturned)
    arena.close(0, 0)

    arena.open()

    expect(link.openArena).toHaveBeenCalledTimes(1)
    expect(onObstaclesReturned).toHaveBeenCalledTimes(1)
  })

  it("open() does not report when no obstacle came back", () => {
    const { arena } = makeArena()
    const link = makeLink(false)
    const onObstaclesReturned = vi.fn()
    arena.setObstacleLink(link, onObstaclesReturned)
    arena.close(0, 0)

    arena.open()

    expect(link.openArena).toHaveBeenCalledTimes(1)
    expect(onObstaclesReturned).not.toHaveBeenCalled()
  })

  it("open() after a restore gives them back too", () => {
    const { arena } = makeArena()
    const link = makeLink()
    const onObstaclesReturned = vi.fn()
    arena.setObstacleLink(link, onObstaclesReturned)
    arena.restore(0, 0)

    arena.open()

    expect(link.openArena).toHaveBeenCalledTimes(1)
    expect(onObstaclesReturned).toHaveBeenCalledTimes(1)
  })

  it("open() when already open calls nothing", () => {
    const { arena } = makeArena()
    const link = makeLink()
    const onObstaclesReturned = vi.fn()
    arena.setObstacleLink(link, onObstaclesReturned)

    arena.open()
    arena.close(0, 0)
    arena.open()
    arena.open()

    expect(link.openArena).toHaveBeenCalledTimes(1)
    expect(onObstaclesReturned).toHaveBeenCalledTimes(1)
  })

  it("a null link is today's behaviour", () => {
    const { arena } = makeArena()
    arena.setObstacleLink(makeLink(), vi.fn())
    arena.setObstacleLink(null, vi.fn())

    expect(() => {
      arena.close(0, 0)
      arena.restore(10, 10)
      arena.open()
    }).not.toThrow()
    expect(arena.isClosed).toBe(false)
  })

  it("works with no link set at all", () => {
    const { arena } = makeArena()
    arena.close(0, 0)
    arena.open()
    expect(arena.isClosed).toBe(false)
  })
})
