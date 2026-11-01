import { describe, it, expect, vi } from "vitest"
import { MeleeCleave } from "@/game/systems/attacks/MeleeCleave"
import { BASIC_ATTACK_CONFIG } from "@/data/basicAttack.config"
import { SWORD_SLASH_TIMING } from "@/data/heroArt.config"
import {
  createSceneStub,
  createPlayerStub,
  createEnemyStub,
  createEnemyPoolStub,
  createProjectilePoolStub,
} from "tests/helpers/phaserStub"
import type { AttackContext } from "@/game/systems/attacks/AttackStrategy"
import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import { makeTestRng } from "../../../helpers/runRandomFixture"

const createTargetStub = (x: number, y: number) => ({
  ...createEnemyStub(x, y),
  applyDamage: vi.fn(() => false),
})

type Target = ReturnType<typeof createTargetStub>

const swing = (aim: { x: number; y: number }, targets: Target[], weapon: "sword" | "none" = "sword") => {
  const player = {
    ...createPlayerStub(),
    getAimDirection: vi.fn(() => aim),
  }
  const scene = createSceneStub()
  const ctx: AttackContext = {
    scene: scene as unknown as Phaser.Scene,
    player: player as unknown as Player,
    enemies: createEnemyPoolStub(targets) as unknown as EnemyPool,
    projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
    stats: { ...BASIC_ATTACK_CONFIG[weapon] },
    random: makeTestRng("combat"),
    onEnemyKilled: vi.fn(),
    onBossKilled: vi.fn(),
  }
  new MeleeCleave(weapon).execute(ctx)
  return { player }
}

describe("sword config (feature 014 Phase D)", () => {
  it("uses range 90 and arc 90", () => {
    expect(BASIC_ATTACK_CONFIG.sword.range).toBe(90)
    expect(BASIC_ATTACK_CONFIG.sword.arcDeg).toBe(90)
  })
  it("keeps the fist unchanged", () => {
    expect(BASIC_ATTACK_CONFIG.none.range).toBe(70)
    expect(BASIC_ATTACK_CONFIG.none.arcDeg).toBe(90)
  })
})

describe("MeleeCleave knockback (feature 014 T021)", () => {
  it("pushes a sword-hit enemy away from the hero by the sword distance", () => {
    const hit = createTargetStub(60, 0)
    swing({ x: 1, y: 0 }, [hit])
    expect(hit.applyKnockback).toHaveBeenCalledWith(60, 0, 24)
  })
  it("does not push with the fist", () => {
    const hit = createTargetStub(50, 0)
    swing({ x: 1, y: 0 }, [hit], "none")
    expect(hit.applyDamage).toHaveBeenCalledTimes(1)
    expect(hit.applyKnockback).not.toHaveBeenCalled()
  })
  it("damages a boss in the wedge but never moves or pushes it", () => {
    const boss = {
      alive: true,
      sprite: { x: 60, y: 0 },
      applyDamage: vi.fn(() => false),
      applyKnockback: vi.fn(),
    }
    const player = { ...createPlayerStub(), getAimDirection: vi.fn(() => ({ x: 1, y: 0 })) }
    const ctx: AttackContext = {
      scene: createSceneStub() as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub([]) as unknown as EnemyPool,
      bosses: { allBosses: [boss] } as unknown as AttackContext["bosses"],
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...BASIC_ATTACK_CONFIG.sword },
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
    }
    new MeleeCleave("sword").execute(ctx)
    expect(boss.applyDamage).toHaveBeenCalledTimes(1)
    expect(boss.applyKnockback).not.toHaveBeenCalled()
    expect(boss.sprite).toEqual({ x: 60, y: 0 })
  })
  it("does not push an enemy outside the wedge", () => {
    const miss = createTargetStub(0, 60)
    swing({ x: 1, y: 0 }, [miss])
    expect(miss.applyKnockback).not.toHaveBeenCalled()
  })
})

describe("MeleeCleave aim", () => {
  it("after moving up, hits an enemy above and misses one to the side", () => {
    const above = createTargetStub(0, -60)
    const side = createTargetStub(60, 0)
    swing({ x: 0, y: -1 }, [above, side])
    expect(above.applyDamage).toHaveBeenCalledTimes(1)
    expect(side.applyDamage).not.toHaveBeenCalled()
  })

  it("after moving down-left, hits an enemy down-left and misses one to the right", () => {
    const aim = { x: -Math.SQRT1_2, y: Math.SQRT1_2 }
    const downLeft = createTargetStub(-50, 50)
    const right = createTargetStub(60, 0)
    swing(aim, [downLeft, right])
    expect(downLeft.applyDamage).toHaveBeenCalledTimes(1)
    expect(right.applyDamage).not.toHaveBeenCalled()
  })

  it("uses the stored direction when the hero has stopped (getAimDirection is the source)", () => {
    const left = createTargetStub(-60, 0)
    const { player } = swing({ x: -1, y: 0 }, [left])
    expect(player.getAimDirection).toHaveBeenCalled()
    expect(left.applyDamage).toHaveBeenCalledTimes(1)
  })

  it("does not snap to 8 directions: a 20 degree aim hits 64 degrees but misses -30 degrees", () => {
    const at = (deg: number) => {
      const rad = (deg * Math.PI) / 180
      return createTargetStub(Math.cos(rad) * 60, Math.sin(rad) * 60)
    }
    const rad = (20 * Math.PI) / 180
    const hit = at(64)
    const miss = at(-30)
    swing({ x: Math.cos(rad), y: Math.sin(rad) }, [hit, miss])
    expect(hit.applyDamage).toHaveBeenCalledTimes(1)
    expect(miss.applyDamage).not.toHaveBeenCalled()
  })

  it("misses an enemy at 100 px and hits one at 80 px in front", () => {
    const tooFar = createTargetStub(100, 0)
    const inRange = createTargetStub(80, 0)
    swing({ x: 1, y: 0 }, [tooFar, inRange])
    expect(tooFar.applyDamage).not.toHaveBeenCalled()
    expect(inRange.applyDamage).toHaveBeenCalledTimes(1)
  })

  it("the fist follows the aim too", () => {
    const above = createTargetStub(0, -50)
    const side = createTargetStub(50, 0)
    swing({ x: 0, y: -1 }, [above, side], "none")
    expect(above.applyDamage).toHaveBeenCalledTimes(1)
    expect(side.applyDamage).not.toHaveBeenCalled()
  })

  it("passes the aim to the swing animation", () => {
    const { player } = swing({ x: 0, y: -1 }, [])
    expect(player.playAttack).toHaveBeenCalledWith(-1)
  })
})

// Feature 017 T054 (research R19.10): the sword swing and the slash effect share one timing
// value (SWORD_SLASH_TIMING). The damage lands at once; the arc shows when the sword starts to
// slash and fades while the sword slashes and comes back, so both end together.
describe("MeleeCleave slash effect timing (T054)", () => {
  const sweepTween = (weapon: "sword" | "none") => {
    const player = { ...createPlayerStub(), getAimDirection: vi.fn(() => ({ x: 1, y: 0 })) }
    const scene = createSceneStub({ holdTweens: true })
    const graphics = {
      fillStyle: vi.fn().mockReturnThis(),
      slice: vi.fn().mockReturnThis(),
      fillPath: vi.fn().mockReturnThis(),
      lineStyle: vi.fn().mockReturnThis(),
      beginPath: vi.fn().mockReturnThis(),
      arc: vi.fn().mockReturnThis(),
      strokePath: vi.fn().mockReturnThis(),
      setDepth: vi.fn().mockReturnThis(),
      setPosition: vi.fn().mockReturnThis(),
      setVisible: vi.fn().mockReturnThis(),
      destroy: vi.fn(),
    }
    scene.add.graphics.mockReturnValue(graphics)
    const ctx: AttackContext = {
      scene: scene as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub([]) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...BASIC_ATTACK_CONFIG[weapon] },
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
    }
    new MeleeCleave(weapon).execute(ctx)
    return { tween: scene.tweens.__held[0] as Record<string, unknown>, graphics }
  }

  it("shows the sword's arc when the slash starts and fades it until the sword is back", () => {
    const { tween, graphics } = sweepTween("sword")
    const { windUpMs, slashMs, recoverMs } = SWORD_SLASH_TIMING
    expect(tween.delay).toBe(windUpMs)
    expect(tween.duration).toBe(slashMs + recoverMs)
    // The whole effect lasts as long as the swing
    expect((tween.delay as number) + (tween.duration as number)).toBe(
      windUpMs + slashMs + recoverMs
    )
    // Hidden until the delay is over
    expect(graphics.setVisible).toHaveBeenCalledWith(false)
    ;(tween.onStart as () => void)()
    expect(graphics.setVisible).toHaveBeenLastCalledWith(true)
  })

  it("keeps the fist's effect as it was: at once, 220 ms", () => {
    const { tween } = sweepTween("none")
    expect(tween.delay ?? 0).toBe(0)
    expect(tween.duration).toBe(220)
  })
})
