import { describe, expect, it, vi } from "vitest"
import { Player } from "@/game/entities/Player"
import { createItem } from "@/data/itemFactory"
import { heroLooks, lookKey } from "@/heroArt/looks"
import { toItemId } from "@/types/ids"
import type { EquipSlot, Item } from "@/types/item"

// Feature 017 T015 (FR-009 to FR-016): Player drives the hero through HeroRig and WeaponSwing.
// A full Player needs a rendering scene, so the methods run against the fields they touch.

interface TimerFake {
  delay: number
  fire: () => void
  remove: ReturnType<typeof vi.fn>
}

const createSubject = () => {
  const timers: TimerFake[] = []
  const fields = {
    aimX: 1,
    aimY: 0,
    hp: 100,
    hurtFlashMs: 0,
    moveSpeed: 100,
    currentWeaponType: undefined as string | undefined,
    lastAuraKey: "",
    lastGlowKey: "",
    lastLookKey: "none|none|none|none|none",
    itemGlow: { apply: vi.fn(), destroy: vi.fn() },
    hitFlashTimer: null as TimerFake | null,
    container: { x: 0, y: 0, scaleX: 1, alpha: 1, destroy: vi.fn() },
    auraSprite: null,
    auraTween: null,
    thrownWeapon: null as { destroy: ReturnType<typeof vi.fn> } | null,
    rig: {
      destroy: vi.fn(),
      setMovement: vi.fn(),
      update: vi.fn(),
      setLooks: vi.fn(),
      setFlash: vi.fn(),
      playDied: vi.fn(() => 500),
      writeBeamStart: vi.fn((_out: { x: number; y: number }) => false),
      writeArrowStart: vi.fn((_out: { x: number; y: number }) => false),
      getFacing: vi.fn((): 1 | -1 => 1),
      playSkillClip: vi.fn(),
      endSkillClip: vi.fn(),
      setWeaponHidden: vi.fn(),
      setLift: vi.fn(),
      writeWeaponPoint: vi.fn((_u: number, _v: number, _out: { x: number; y: number }) => false),
    },
    swing: { trigger: vi.fn(), destroy: vi.fn() },
    scene: {
      cameras: { main: { shake: vi.fn() } },
      time: {
        delayedCall: vi.fn((delay: number, callback: () => void) => {
          const timer: TimerFake = { delay, fire: callback, remove: vi.fn() }
          timers.push(timer)
          return timer
        }),
      },
    },
  }
  // Private helpers (triggerHitFlash, clearHitFlash) come from the real prototype
  const subject = Object.assign(Object.create(Player.prototype) as object, fields) as typeof fields
  return { subject, timers }
}

type Subject = ReturnType<typeof createSubject>["subject"]

const asPlayer = (subject: Subject) => subject as unknown as Player
const clearHitFlash = (subject: Subject) =>
  (subject as unknown as { clearHitFlash: () => void }).clearHitFlash()

describe("Player.move on the rig", () => {
  it("passes the movement to the rig and then updates it", () => {
    const { subject } = createSubject()

    Player.prototype.move.call(asPlayer(subject), { x: 0, y: -1 }, 16, -1000, 1000)

    expect(subject.rig.setMovement).toHaveBeenCalledWith(0, -1)
    expect(subject.rig.update).toHaveBeenCalledWith(16)
    expect(subject.rig.setMovement.mock.invocationCallOrder[0]).toBeLessThan(
      subject.rig.update.mock.invocationCallOrder[0]
    )
  })

  it("tells the rig the hero stands still when there is no movement", () => {
    const { subject } = createSubject()

    Player.prototype.move.call(asPlayer(subject), { x: 0, y: 0 }, 16, -1000, 1000)

    expect(subject.rig.setMovement).toHaveBeenCalledWith(0, 0)
  })
})

// Feature 018 T013 (research R4): the rig gives the point relative to the container; the Player
// adds the container's position.
describe("Player.writeBeamStart", () => {
  it("adds the container position to the rig's point and returns true", () => {
    const { subject } = createSubject()
    subject.container.x = 300
    subject.container.y = -40
    subject.rig.writeBeamStart.mockImplementation((out) => {
      out.x = 5
      out.y = -30
      return true
    })
    const out = { x: 0, y: 0 }

    const written = Player.prototype.writeBeamStart.call(asPlayer(subject), out)

    expect(written).toBe(true)
    expect(out).toEqual({ x: 305, y: -70 })
  })

  it("returns false and leaves `out` untouched when the rig has no beam start", () => {
    const { subject } = createSubject()
    subject.container.x = 300
    const out = { x: 1, y: 2 }

    const written = Player.prototype.writeBeamStart.call(asPlayer(subject), out)

    expect(written).toBe(false)
    expect(out).toEqual({ x: 1, y: 2 })
  })
})

// Feature 023 T007 (research R2, R4): the sword slash mirrors itself with the hero's facing.
describe("Player.getFacing", () => {
  it("returns the rig's facing", () => {
    const { subject } = createSubject()

    expect(Player.prototype.getFacing.call(asPlayer(subject))).toBe(1)

    subject.rig.getFacing.mockReturnValue(-1)
    expect(Player.prototype.getFacing.call(asPlayer(subject))).toBe(-1)
  })
})

// Feature 019 T011 (research R5): same shape as writeBeamStart, for the bow's arrow start.
describe("Player.writeArrowStart", () => {
  it("adds the container position to the rig's point and returns true", () => {
    const { subject } = createSubject()
    subject.container.x = 300
    subject.container.y = -40
    subject.rig.writeArrowStart.mockImplementation((out) => {
      out.x = -4
      out.y = -12
      return true
    })
    const out = { x: 0, y: 0 }

    const written = Player.prototype.writeArrowStart.call(asPlayer(subject), out)

    expect(written).toBe(true)
    expect(out).toEqual({ x: 296, y: -52 })
  })

  it("returns false and leaves `out` untouched when the rig has no arrow start", () => {
    const { subject } = createSubject()
    subject.container.x = 300
    const out = { x: 1, y: 2 }

    const written = Player.prototype.writeArrowStart.call(asPlayer(subject), out)

    expect(written).toBe(false)
    expect(out).toEqual({ x: 1, y: 2 })
  })
})

// Feature 027 T010 (contracts/hero-rig.md "Player"): the skill controls go straight to the rig.
describe("Player skill clip, weapon hide and lift (feature 027)", () => {
  it("forwards playSkillClip, endSkillClip, setWeaponHidden and setLift to the rig", () => {
    const { subject } = createSubject()
    const player = asPlayer(subject)

    Player.prototype.playSkillClip.call(player, "JumpStart", "JumpLoop")
    Player.prototype.playSkillClip.call(player, "Throwing", null)
    Player.prototype.endSkillClip.call(player)
    Player.prototype.setWeaponHidden.call(player, true)
    Player.prototype.setLift.call(player, 30)

    expect(subject.rig.playSkillClip).toHaveBeenNthCalledWith(1, "JumpStart", "JumpLoop")
    expect(subject.rig.playSkillClip).toHaveBeenNthCalledWith(2, "Throwing", null)
    expect(subject.rig.endSkillClip).toHaveBeenCalledTimes(1)
    expect(subject.rig.setWeaponHidden).toHaveBeenCalledWith(true)
    expect(subject.rig.setLift).toHaveBeenCalledWith(30)
  })

  it("writeWeaponLocalPoint forwards the rig's point as it is, relative to the container", () => {
    const { subject } = createSubject()
    subject.container.x = 300
    subject.container.y = -40
    subject.rig.writeWeaponPoint.mockImplementation((_u, _v, out) => {
      out.x = 5
      out.y = -30
      return true
    })
    const out = { x: 0, y: 0 }

    const written = Player.prototype.writeWeaponLocalPoint.call(asPlayer(subject), 0.4, 0.6, out)

    expect(written).toBe(true)
    expect(subject.rig.writeWeaponPoint).toHaveBeenCalledWith(0.4, 0.6, out)
    // no container offset is added
    expect(out).toEqual({ x: 5, y: -30 })
  })

  it("writeWeaponLocalPoint returns false and leaves `out` alone when the rig has no weapon", () => {
    const { subject } = createSubject()
    const out = { x: 1, y: 2 }

    expect(Player.prototype.writeWeaponLocalPoint.call(asPlayer(subject), 0.5, 0.5, out)).toBe(
      false
    )
    expect(out).toEqual({ x: 1, y: 2 })
  })
})

describe("Player.playAttack", () => {
  it("triggers the swing with the current weapon type and the aim", () => {
    const { subject } = createSubject()
    subject.currentWeaponType = "bow"
    subject.aimY = 0.5

    Player.prototype.playAttack.call(asPlayer(subject))
    Player.prototype.playAttack.call(asPlayer(subject), -1)

    expect(subject.swing.trigger).toHaveBeenNthCalledWith(1, "bow", 0.5)
    expect(subject.swing.trigger).toHaveBeenNthCalledWith(2, "bow", -1)
  })
})

// feature 017: T056 re-check, R19.11 ("the attack animation should always show, even when
// walking"): nothing in Player gates the swing on movement. Checked: Player.move only moves the
// container and feeds the rig, and playAttack triggers the swing whether or not the hero moves.
// The swing is a separate offset object that the rig adds to the weapon in every clip.
describe("Player.playAttack while moving (R19.11)", () => {
  it("triggers the swing during a move and move() never stops or resets it", () => {
    const { subject } = createSubject()
    subject.currentWeaponType = "sword"

    Player.prototype.move.call(asPlayer(subject), { x: 1, y: 0 }, 16, -1000, 1000)
    Player.prototype.playAttack.call(asPlayer(subject), 0)
    Player.prototype.move.call(asPlayer(subject), { x: 1, y: 0 }, 16, -1000, 1000)
    Player.prototype.move.call(asPlayer(subject), { x: -1, y: 0 }, 16, -1000, 1000)

    expect(subject.swing.trigger).toHaveBeenCalledTimes(1)
    expect(subject.swing.trigger).toHaveBeenCalledWith("sword", 0)
    expect(subject.swing.destroy).not.toHaveBeenCalled()
  })
})

describe("Player.takeDamage", () => {
  it("dims the container for 90 ms and flashes the rig for 100 ms", () => {
    const { subject, timers } = createSubject()

    Player.prototype.takeDamage.call(asPlayer(subject), 10)

    expect(subject.hp).toBe(90)
    expect(subject.hurtFlashMs).toBe(90)
    expect(subject.container.alpha).toBe(0.55)
    expect(subject.rig.setFlash).toHaveBeenCalledWith(true)
    expect(timers).toHaveLength(1)
    expect(timers[0].delay).toBe(100)
  })

  it("restores the alpha through move once the 90 ms have passed", () => {
    const { subject } = createSubject()
    Player.prototype.takeDamage.call(asPlayer(subject), 10)

    Player.prototype.move.call(asPlayer(subject), { x: 0, y: 0 }, 50, -1000, 1000)
    expect(subject.container.alpha).toBe(0.55)
    Player.prototype.move.call(asPlayer(subject), { x: 0, y: 0 }, 50, -1000, 1000)
    expect(subject.container.alpha).toBe(1)
  })

  it("extends an overlapping flash instead of starting a second one", () => {
    const { subject, timers } = createSubject()

    Player.prototype.takeDamage.call(asPlayer(subject), 5)
    Player.prototype.takeDamage.call(asPlayer(subject), 5)

    expect(subject.rig.setFlash).toHaveBeenCalledTimes(1)
    expect(timers).toHaveLength(2)
    expect(timers[0].remove).toHaveBeenCalledTimes(1)
  })

  it("clears the flash when the timer fires", () => {
    const { subject, timers } = createSubject()
    Player.prototype.takeDamage.call(asPlayer(subject), 5)

    timers[0].fire()

    expect(subject.rig.setFlash).toHaveBeenLastCalledWith(false)
    expect(subject.hitFlashTimer).toBeNull()
  })

  it("clearHitFlash puts the rig back to normal", () => {
    const { subject } = createSubject()

    clearHitFlash(subject)

    expect(subject.rig.setFlash).toHaveBeenCalledWith(false)
  })
})

describe("Player.playDied", () => {
  it("starts the rig's Died clip and returns its length", () => {
    const { subject } = createSubject()

    expect(Player.prototype.playDied.call(asPlayer(subject))).toBe(500)
  })
})

// Feature 017 T019 (FR-011, FR-012, FR-018): the loadout becomes the rig's looks.
describe("Player.updateAppearance", () => {
  const gear = (baseId: string, slot: EquipSlot, rarity: Item["rarity"] = "common"): Item =>
    createItem({ id: toItemId(`${slot}-${baseId}`), baseId, rarity })
  const snapshotOf = (items: Item[]) => {
    const equipped: Partial<Record<EquipSlot, Item["id"]>> = {}
    for (const item of items) equipped[item.slot] = item.id
    return { inventory: items, equipped }
  }
  const update = (subject: Subject, items: Item[]) =>
    Player.prototype.updateAppearance.call(asPlayer(subject), snapshotOf(items))

  // feature 017: art source change (R19): look ids are characters (a common plate_helm = knight1)
  it("passes heroLooks(inventory, equipped) to the rig", () => {
    const { subject } = createSubject()
    const items = [gear("dex_bow", "weapon", "epic"), gear("plate_helm", "helmet")]

    update(subject, items)

    const snapshot = snapshotOf(items)
    expect(subject.rig.setLooks).toHaveBeenCalledTimes(1)
    expect(subject.rig.setLooks).toHaveBeenCalledWith(
      heroLooks(snapshot.inventory, snapshot.equipped)
    )
    expect(lookKey(subject.rig.setLooks.mock.calls[0][0])).toBe("bow|knight1|none|none|none")
  })

  it("calls setLooks only when the look key changed", () => {
    const { subject } = createSubject()
    const items = [gear("dex_sword", "weapon")]

    update(subject, items)
    update(subject, items)
    // The weapon look is the weapon type at every rarity (research R17): no change either
    update(subject, [gear("dex_sword", "weapon", "rare")])
    update(subject, [gear("dex_sword", "weapon", "epic")])
    expect(subject.rig.setLooks).toHaveBeenCalledTimes(1)

    update(subject, [gear("dex_bow", "weapon", "epic")])
    expect(subject.rig.setLooks).toHaveBeenCalledTimes(2)
  })

  it("does not call setLooks for an empty loadout at the start (the rig starts empty)", () => {
    const { subject } = createSubject()

    update(subject, [])

    expect(subject.rig.setLooks).not.toHaveBeenCalled()
  })

  describe("item outline (feature 017 T020, FR-019)", () => {
    const leveled = (baseId: string, slot: EquipSlot, level: number): Item => ({
      ...gear(baseId, slot),
      level,
    })

    it("applies the item levels to the glow when a glow step changes", () => {
      const { subject } = createSubject()

      update(subject, [leveled("dex_sword", "weapon", 9), leveled("plate_cuirass", "armor", 7)])

      expect(subject.itemGlow.apply).toHaveBeenCalledTimes(1)
      expect(subject.itemGlow.apply).toHaveBeenCalledWith(9, 7)
    })

    it("does not rebuild when a level changes without changing the glow step", () => {
      const { subject } = createSubject()
      update(subject, [leveled("dex_sword", "weapon", 15), leveled("plate_cuirass", "armor", 2)])
      subject.itemGlow.apply.mockClear()

      // Above +15 clamps to +15, and +2 to +5 are all "no glow"
      update(subject, [leveled("dex_sword", "weapon", 17), leveled("plate_cuirass", "armor", 5)])
      update(subject, [leveled("dex_sword", "weapon", 15), leveled("plate_cuirass", "armor", 0)])

      expect(subject.itemGlow.apply).not.toHaveBeenCalled()
    })

    it("rebuilds when a step is crossed, and never glows for other slots", () => {
      const { subject } = createSubject()
      update(subject, [leveled("dex_sword", "weapon", 5)])
      expect(subject.itemGlow.apply).not.toHaveBeenCalled()

      update(subject, [leveled("dex_sword", "weapon", 13), leveled("plate_helm", "helmet", 15)])
      expect(subject.itemGlow.apply).toHaveBeenCalledTimes(1)
      expect(subject.itemGlow.apply).toHaveBeenLastCalledWith(13, 0)
    })
  })

  it("applies the looks before the glow, so the first glow has the right weapon scale", () => {
    const { subject } = createSubject()

    update(subject, [{ ...gear("dex_bow", "weapon"), level: 9 }])

    expect(subject.rig.setLooks.mock.invocationCallOrder[0]).toBeLessThan(
      subject.itemGlow.apply.mock.invocationCallOrder[0]
    )
  })

  it("applies no tint anywhere", () => {
    const { subject } = createSubject()

    update(subject, [gear("dex_sword", "weapon", "legendary"), gear("plate_cuirass", "armor")])

    expect(subject.rig.setFlash).not.toHaveBeenCalled()
  })

  it("keeps the weapon type for the swing from the equipped weapon", () => {
    const { subject } = createSubject()

    update(subject, [gear("dex_staff", "weapon")])
    Player.prototype.playAttack.call(asPlayer(subject), 0)
    expect(subject.swing.trigger).toHaveBeenLastCalledWith("staff", 0)

    update(subject, [])
    Player.prototype.playAttack.call(asPlayer(subject), 0)
    expect(subject.swing.trigger).toHaveBeenLastCalledWith(undefined, 0)
  })
})

describe("Player.destroy", () => {
  it("tears down the item glow, then the rig, then the container, each once", () => {
    const { subject } = createSubject()

    Player.prototype.destroy.call(asPlayer(subject))

    expect(subject.swing.destroy).toHaveBeenCalledTimes(1)
    expect(subject.itemGlow.destroy).toHaveBeenCalledTimes(1)
    expect(subject.rig.destroy).toHaveBeenCalledTimes(1)
    expect(subject.container.destroy).toHaveBeenCalledTimes(1)
    expect(subject.itemGlow.destroy.mock.invocationCallOrder[0]).toBeLessThan(
      subject.rig.destroy.mock.invocationCallOrder[0]
    )
    expect(subject.rig.destroy.mock.invocationCallOrder[0]).toBeLessThan(
      subject.container.destroy.mock.invocationCallOrder[0]
    )
  })

  // Feature 027 T011: the Archer's thrown bow goes before the rig and the container
  it("destroys the thrown bow once, after the item glow and before the container", () => {
    const { subject } = createSubject()
    subject.thrownWeapon = { destroy: vi.fn() }

    Player.prototype.destroy.call(asPlayer(subject))

    expect(subject.thrownWeapon.destroy).toHaveBeenCalledTimes(1)
    expect(subject.itemGlow.destroy.mock.invocationCallOrder[0]).toBeLessThan(
      subject.thrownWeapon.destroy.mock.invocationCallOrder[0]
    )
    expect(subject.thrownWeapon.destroy.mock.invocationCallOrder[0]).toBeLessThan(
      subject.container.destroy.mock.invocationCallOrder[0]
    )
  })
})
