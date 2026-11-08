import { getHeroConfig } from "@/data/heroes.config"
import { ITEM_OPTIONS } from "@/data/itemOptions.config"
import { effectiveSkillCooldownMs } from "@/data/itemOptions.rules"
import { BLINK_SHIELD_MS } from "@/data/specialSkills.config"
import { describe, expect, it, vi, afterEach } from "vitest"
import {
  blinkCirclePulseAlpha,
  blinkCircleScale,
  cleaveImpactEndMs,
  cleaveJumpHeight,
  cleaveShadowScale,
  crackAlpha,
  crackFrame,
  isInsideEllipse,
  isInsideRadius,
  skillHitDamage,
  spikeFrame,
  spikeRingPoint,
  stormArrowsDue,
  stormArrowTimeMs,
  stormOrbitOffset,
} from "@/data/specialSkills.rules"
import { DUST_RING_MS, SPIKE_OUTER_DELAY_MS } from "@/data/specialSkills.config"
import { EARTH_SPIKE_FRAME_COUNT, GROUND_HIT_FRAME_COUNT } from "@/data/effectArt.config"

// Feature 027 (data-model.md section 2): the pure rules of the three special skills.

describe("skillHitDamage", () => {
  it("multiplies attack by the skill multiplier", () => {
    expect(skillHitDamage(10, 12, false, 1.5)).toBe(120)
  })

  it("applies the crit damage on a crit", () => {
    expect(skillHitDamage(10, 12, true, 1.5)).toBe(180)
  })

  it("never returns less than 1", () => {
    expect(skillHitDamage(0, 12, false, 1.5)).toBe(1)
    expect(skillHitDamage(0, 12, true, 1.5)).toBe(1)
  })
})

describe("isInsideRadius", () => {
  it("is true inside and on the edge, false outside", () => {
    expect(isInsideRadius(3, 4, 5)).toBe(true)
    expect(isInsideRadius(1, 1, 5)).toBe(true)
    expect(isInsideRadius(3, 4.01, 5)).toBe(false)
  })
})

describe("isInsideEllipse", () => {
  it("is true inside and on the edge of the flat ellipse, false outside", () => {
    // x radius 100, y radius 42
    expect(isInsideEllipse(100, 0, 100, 0.42)).toBe(true)
    expect(isInsideEllipse(0, 42, 100, 0.42)).toBe(true)
    expect(isInsideEllipse(0, 43, 100, 0.42)).toBe(false)
    expect(isInsideEllipse(101, 0, 100, 0.42)).toBe(false)
    // A point on the circle's diagonal is outside the squashed ellipse
    expect(isInsideEllipse(70, 70, 100, 0.42)).toBe(false)
    expect(isInsideEllipse(70, 20, 100, 0.42)).toBe(true)
  })

  it("equals isInsideRadius when yScale is 1", () => {
    for (const [dx, dy] of [
      [3, 4],
      [1, 1],
      [3, 4.01],
      [-5, 0],
      [0, -5.5],
    ]) {
      expect(isInsideEllipse(dx, dy, 5, 1)).toBe(isInsideRadius(dx, dy, 5))
    }
  })

  it("has no inside for a non-positive yScale", () => {
    expect(isInsideEllipse(0, 0, 100, 0)).toBe(false)
    expect(isInsideEllipse(0, 0, 100, -1)).toBe(false)
  })
})

describe("stormOrbitOffset", () => {
  const out = { x: 0, y: 0 }
  const radiusAt = (ms: number): number => {
    stormOrbitOffset(ms, 0.7, out)
    return Math.hypot(out.x, out.y)
  }

  // The radius was 70 -> 170 -> 70 before the play-test of 2026-11-05 (FR-018); it is a fixed 50.
  it("has radius 50 at the start, the middle and the end", () => {
    expect(radiusAt(0)).toBeCloseTo(50, 6)
    expect(radiusAt(2400)).toBeCloseTo(50, 6)
    expect(radiusAt(1200)).toBeCloseTo(50, 6)
  })

  it("makes 3 full turns over the orbit", () => {
    stormOrbitOffset(0, 0.7, out)
    const startX = out.x
    const startY = out.y
    stormOrbitOffset(2400, 0.7, out)
    expect(out.x).toBeCloseTo(startX, 6)
    expect(out.y).toBeCloseTo(startY, 6)
    // A third of the orbit is exactly one turn: back at the start angle, at the same radius.
    stormOrbitOffset(800, 0.7, out)
    expect(Math.atan2(out.y, out.x)).toBeCloseTo(Math.atan2(startY, startX), 6)
  })

  it("starts at the start angle and runs clockwise on screen", () => {
    stormOrbitOffset(0, 0, out)
    expect(out.x).toBeCloseTo(50, 6)
    expect(out.y).toBeCloseTo(0, 6)
    stormOrbitOffset(25, 0, out)
    expect(out.y).toBeGreaterThan(0)
  })

  it("clamps the time and returns the out object", () => {
    expect(stormOrbitOffset(-100, 0, out)).toBe(out)
    expect(radiusAt(-100)).toBeCloseTo(50, 6)
    expect(radiusAt(9999)).toBeCloseTo(50, 6)
  })
})

describe("stormArrowTimeMs and stormArrowsDue", () => {
  it("fires arrow k at 50 x k ms for k 0 to 47", () => {
    for (let k = 0; k < 48; k++) expect(stormArrowTimeMs(k)).toBeCloseTo(50 * k, 9)
  })

  it("fires arrow 0 on the first orbit update at orbit time 0", () => {
    expect(stormArrowsDue(0, 0, 0)).toBe(1)
  })

  it("fires the arrows reached in a step and not again", () => {
    expect(stormArrowsDue(0, 49, 1)).toBe(0)
    expect(stormArrowsDue(0, 50, 1)).toBe(1)
    expect(stormArrowsDue(50, 120, 2)).toBe(1)
  })

  it("fires several arrows on one long step", () => {
    expect(stormArrowsDue(0, 500, 1)).toBe(10)
  })

  it("never exceeds 48 in all", () => {
    expect(stormArrowsDue(0, 2400, 0)).toBe(48)
    expect(stormArrowsDue(0, 99_999, 0)).toBe(48)
    expect(stormArrowsDue(0, 99_999, 48)).toBe(0)
  })

  it("fires nothing when time goes backwards", () => {
    expect(stormArrowsDue(100, 50, 0)).toBe(0)
  })
})

describe("cleaveJumpHeight", () => {
  it("is 0 at the start and at the end of the jump, and 0 outside", () => {
    expect(cleaveJumpHeight(0)).toBe(0)
    expect(cleaveJumpHeight(600)).toBe(0)
    expect(cleaveJumpHeight(-10)).toBe(0)
    expect(cleaveJumpHeight(900)).toBe(0)
  })

  it("peaks at 55 px at 400 ms", () => {
    expect(cleaveJumpHeight(400)).toBeCloseTo(55, 6)
  })

  it("rises monotonically, then falls monotonically", () => {
    let previous = 0
    for (let ms = 10; ms <= 400; ms += 10) {
      const height = cleaveJumpHeight(ms)
      expect(height).toBeGreaterThan(previous)
      previous = height
    }
    for (let ms = 410; ms < 600; ms += 10) {
      const height = cleaveJumpHeight(ms)
      expect(height).toBeLessThan(previous)
      previous = height
    }
  })
})

describe("cleaveShadowScale", () => {
  it("is 1 on the ground and 0.5 at the apex", () => {
    expect(cleaveShadowScale(0)).toBe(1)
    expect(cleaveShadowScale(55)).toBe(0.5)
  })
})

describe("crackFrame and crackAlpha", () => {
  it("plays frames 0 to 7 at 24 fps, then holds the last", () => {
    expect(crackFrame(0, 8)).toBe(0)
    expect(crackFrame(42, 8)).toBe(1)
    expect(crackFrame(333, 8)).toBe(7)
    expect(crackFrame(500, 8)).toBe(7)
  })

  it("is done (-1) after the frames, the hold and the fade", () => {
    // 8 frames at 24 fps = 333.3 ms, hold 200, fade 500.
    expect(crackFrame(1033, 8)).toBe(7)
    expect(crackFrame(1034, 8)).toBe(-1)
    expect(crackAlpha(1034, 8)).toBe(-1)
    expect(crackFrame(-1, 8)).toBe(-1)
  })

  it("keeps alpha 1 until the hold ends, then fades linearly to 0", () => {
    expect(crackAlpha(0, 8)).toBe(1)
    expect(crackAlpha(533, 8)).toBe(1)
    expect(crackAlpha(533.33 + 250, 8)).toBeCloseTo(0.5, 2)
    expect(crackAlpha(1033, 8)).toBeCloseTo(0, 2)
  })
})

describe("spikeFrame", () => {
  it("is hidden (-1) before its start", () => {
    expect(spikeFrame(-1, 12)).toBe(-1)
  })

  it("rises from 0 to 11 at 30 fps", () => {
    expect(spikeFrame(0, 12)).toBe(0)
    expect(spikeFrame(34, 12)).toBe(1)
    expect(spikeFrame(399, 12)).toBe(11)
  })

  it("holds the last frame for the hold", () => {
    expect(spikeFrame(400, 12)).toBe(11)
    expect(spikeFrame(649, 12)).toBe(11)
  })

  it("sinks from 11 to 0 at 40 fps, then is hidden", () => {
    expect(spikeFrame(650, 12)).toBe(11)
    expect(spikeFrame(675, 12)).toBe(10)
    expect(spikeFrame(924, 12)).toBe(1)
    expect(spikeFrame(925, 12)).toBe(0)
    expect(spikeFrame(950, 12)).toBe(-1)
  })

  it("takes the frame count as a parameter", () => {
    expect(spikeFrame(0, 6)).toBe(0)
    expect(spikeFrame(199, 6)).toBe(5)
    expect(spikeFrame(200, 6)).toBe(5)
  })
})

describe("spikeRingPoint", () => {
  const out = { x: 0, y: 0 }

  it("puts 8 spikes on the inner ring at 110 px", () => {
    for (let index = 0; index < 8; index++) {
      spikeRingPoint("inner", index, out)
      expect(Math.hypot(out.x, out.y)).toBeCloseTo(110, 6)
    }
    spikeRingPoint("inner", 0, out)
    expect(out.x).toBeCloseTo(110, 6)
    expect(out.y).toBeCloseTo(0, 6)
  })

  it("puts 12 spikes on the outer ring at 190 px, offset by half a step", () => {
    for (let index = 0; index < 12; index++) {
      spikeRingPoint("outer", index, out)
      expect(Math.hypot(out.x, out.y)).toBeCloseTo(190, 6)
    }
    spikeRingPoint("outer", 0, out)
    expect(Math.atan2(out.y, out.x)).toBeCloseTo(Math.PI / 12, 6)
  })
})

describe("blink circle rules", () => {
  it("shrinks from 1 at share 0 to 0.25 at share 1", () => {
    expect(blinkCircleScale(0)).toBe(1)
    expect(blinkCircleScale(1)).toBe(0.25)
    expect(blinkCircleScale(0.5)).toBeCloseTo(0.625, 6)
  })

  it("pulses the alpha between 0.35 and 1 over 960 ms", () => {
    expect(blinkCirclePulseAlpha(0)).toBeCloseTo(0.35, 6)
    expect(blinkCirclePulseAlpha(480)).toBeCloseTo(1, 6)
    expect(blinkCirclePulseAlpha(960)).toBeCloseTo(0.35, 6)
  })
})

// blinkCoreFrame cases removed with the rule: the Void Blink core sprite was dropped at the play-test
// (2026-11-05, FR-012), so nothing picks a core frame any more.

describe("cleaveImpactEndMs", () => {
  const crackCount = GROUND_HIT_FRAME_COUNT
  const spikeCount = EARTH_SPIKE_FRAME_COUNT

  it("is the latest end of the crack, the dust ring and the last (outer) spike", () => {
    const end = cleaveImpactEndMs(crackCount, spikeCount)
    expect(end).toBeGreaterThanOrEqual(DUST_RING_MS)
    // Just before the end something still shows; at the end every part is done.
    const lastSpikeMs = end - SPIKE_OUTER_DELAY_MS
    expect(spikeFrame(lastSpikeMs, spikeCount)).toBe(-1)
    expect(crackFrame(end, crackCount)).toBe(-1)
    const stillShowing =
      crackFrame(end - 1, crackCount) >= 0 ||
      spikeFrame(end - 1 - SPIKE_OUTER_DELAY_MS, spikeCount) >= 0
    expect(stillShowing).toBe(true)
  })

  describe("with a tuned config", () => {
    afterEach(() => {
      vi.doUnmock("@/data/specialSkills.config")
      vi.resetModules()
    })

    it("still lets the last spike play down to frame 0 before the end", async () => {
      vi.resetModules()
      vi.doMock("@/data/specialSkills.config", async (importOriginal) => ({
        ...(await importOriginal<Record<string, unknown>>()),
        SPIKE_HOLD_MS: 900,
      }))
      const rules = await import("@/data/specialSkills.rules")
      const config = await import("@/data/specialSkills.config")
      expect(config.SPIKE_HOLD_MS).toBe(900)

      const end = rules.cleaveImpactEndMs(crackCount, spikeCount)
      const lastSpikeMs = end - 1 - config.SPIKE_OUTER_DELAY_MS
      expect(rules.spikeFrame(lastSpikeMs, spikeCount)).toBe(0)
      expect(rules.spikeFrame(end - config.SPIKE_OUTER_DELAY_MS, spikeCount)).toBe(-1)
    })

    it("waits for the crack when its fade is the longest part", async () => {
      vi.resetModules()
      vi.doMock("@/data/specialSkills.config", async (importOriginal) => ({
        ...(await importOriginal<Record<string, unknown>>()),
        CRACK_FADE_MS: 1500,
      }))
      const rules = await import("@/data/specialSkills.rules")
      const config = await import("@/data/specialSkills.config")
      expect(config.CRACK_FADE_MS).toBe(1500)

      const end = rules.cleaveImpactEndMs(crackCount, spikeCount)
      // The crack is the only part still on screen just before the end.
      expect(end).toBeGreaterThan(config.DUST_RING_MS)
      expect(rules.spikeFrame(end - 1 - config.SPIKE_OUTER_DELAY_MS, spikeCount)).toBe(-1)
      expect(rules.crackFrame(end - 1, crackCount)).toBeGreaterThanOrEqual(0)
      expect(rules.crackFrame(end, crackCount)).toBe(-1)
    })

    it("waits for the dust ring when it is the longest part", async () => {
      vi.resetModules()
      vi.doMock("@/data/specialSkills.config", async (importOriginal) => ({
        ...(await importOriginal<Record<string, unknown>>()),
        DUST_RING_MS: 3000,
      }))
      const rules = await import("@/data/specialSkills.rules")
      const config = await import("@/data/specialSkills.config")
      expect(config.DUST_RING_MS).toBe(3000)

      const end = rules.cleaveImpactEndMs(crackCount, spikeCount)
      // The crack and the spikes are done well before; only the dust ring sets the end.
      expect(rules.crackFrame(end - 1, crackCount)).toBe(-1)
      expect(rules.spikeFrame(end - 1 - config.SPIKE_OUTER_DELAY_MS, spikeCount)).toBe(-1)
      expect(end).toBe(3000)
    })
  })
})

// The shield counts game delta and assumes the time scale is back to 1, so it must end before the
// Mage can aim (and slow time) again.
describe("blink shield length", () => {
  it("is shorter than the Mage's shortest cooldown", () => {
    const cap = ITEM_OPTIONS.find((option) => option.kind === "skillCooldown")?.cap ?? 0
    const baseMs = getHeroConfig("mage")?.specialSkill.cooldownMs ?? 0
    expect(baseMs).toBeGreaterThan(0)
    expect(BLINK_SHIELD_MS).toBeLessThan(effectiveSkillCooldownMs(baseMs, cap / 100))
  })
})
