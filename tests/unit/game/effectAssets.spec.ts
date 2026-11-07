import { describe, expect, it } from "vitest"
import * as skillAssets from "@/game/effects/skillAssets"
import {
  EARTH_SPIKE_FRAME_COUNT,
  GROUND_HIT_FRAME_COUNT,
  MANA_SHIELD_FRAME_COUNT,
  SLASH_FRAME_COUNT,
  SPARK_FRAME_COUNT,
  VOID_BLAST_FRAME_COUNT,
} from "@/data/effectArt.config"
import {
  ARROW_FRAME,
  BLOOD_FRAMES,
  EARTH_SPIKE_FRAMES,
  GROUND_HIT_FRAMES,
  MANA_SHIELD_FRAMES,
  SLASH_FRAMES,
  VOID_BLAST_FRAMES,
} from "@/game/effects/effectAssets"
import {
  DAGGER_FRAME_COUNT,
  DAGGER_MEGA_FRAME_COUNT,
  FIRE_EXPLOSION_FRAME_COUNT,
  FIREBALL_BURST_FRAME_COUNT,
  TYPHOON_FRAME_COUNT,
  FIREBALL_FRAME_COUNT,
  HALO_ORB_FRAME_COUNT,
  METEOR_FRAME_COUNT,
  SHURIKEN_FRAME_COUNT,
  WIND_FRAME_COUNT,
} from "@/data/skillArt.config"
import {
  DAGGER_FRAME,
  DAGGER_MEGA_FRAME,
  FIRE_EXPLOSION_FRAMES,
  FIREBALL_BURST_FRAMES,
  SHURIKEN_MEGA_FRAME,
  TOXIC_MEGA_FRAME,
  TYPHOON_FRAMES,
  FIREBALL_FRAMES,
  HALO_ORB_FRAMES,
  METEOR_FRAMES,
  SHURIKEN_FRAME,
  SKILLS_ATLAS_KEY,
  TOXIC_FRAME,
  WIND_FRAMES,
} from "@/game/effects/skillAssets"

// Feature 019 T005 (research R10): the frame names of the arrow and the hit splash in the effects
// atlas, as the effects build names them (`${key}/${index}`).

describe("effect asset frame names", () => {
  it("names the arrow frame arrow/0", () => {
    expect(ARROW_FRAME).toBe("arrow/0")
  })

  it("names the splash frames blood/0 to blood/7, one per SPARK_FRAME_COUNT", () => {
    expect(BLOOD_FRAMES).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((index) => `blood/${index}`))
    expect(BLOOD_FRAMES).toHaveLength(SPARK_FRAME_COUNT)
  })

  // feature 023 T005 (research R8): the fire slash frames
  it("names the slash frames slash/0 to slash/11, one per SLASH_FRAME_COUNT", () => {
    expect(SLASH_FRAMES).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((index) => `slash/${index}`)
    )
    expect(SLASH_FRAMES).toHaveLength(SLASH_FRAME_COUNT)
  })

  // feature 027: the Void Blink blast, the Titan's Cleave crack and spikes
  it("names the voidBlast frames voidBlast/0 to voidBlast/9, one per VOID_BLAST_FRAME_COUNT", () => {
    expect(VOID_BLAST_FRAMES).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((index) => `voidBlast/${index}`)
    )
    expect(VOID_BLAST_FRAMES).toHaveLength(VOID_BLAST_FRAME_COUNT)
  })

  it("names the groundHit frames groundHit/0 to groundHit/7, one per GROUND_HIT_FRAME_COUNT", () => {
    expect(GROUND_HIT_FRAMES).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((index) => `groundHit/${index}`))
    expect(GROUND_HIT_FRAMES).toHaveLength(GROUND_HIT_FRAME_COUNT)
  })

  it("names the earthSpike frames earthSpike/0 to earthSpike/11, one per EARTH_SPIKE_FRAME_COUNT", () => {
    expect(EARTH_SPIKE_FRAMES).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((index) => `earthSpike/${index}`)
    )
    expect(EARTH_SPIKE_FRAMES).toHaveLength(EARTH_SPIKE_FRAME_COUNT)
  })

  it("names the manaShield frames manaShield/0 to manaShield/11, one per MANA_SHIELD_FRAME_COUNT", () => {
    expect(MANA_SHIELD_FRAMES).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((index) => `manaShield/${index}`)
    )
    expect(MANA_SHIELD_FRAMES).toHaveLength(MANA_SHIELD_FRAME_COUNT)
  })
})

// Feature 028 T010 (contracts/skills-atlas.md): the skills atlas key and frame names
describe("skills asset frame names", () => {
  const range = (prefix: string, count: number) =>
    Array.from({ length: count }, (_unused, index) => `${prefix}/${index}`)

  it("uses its own texture key", () => {
    expect(SKILLS_ATLAS_KEY).toBe("skills_atlas")
  })

  it("names the single frames dagger/0, daggerMega/0, shuriken/0 and toxic/0", () => {
    expect(DAGGER_FRAME).toBe("dagger/0")
    expect(DAGGER_MEGA_FRAME).toBe("daggerMega/0")
    expect(SHURIKEN_FRAME).toBe("shuriken/0")
    expect(TOXIC_FRAME).toBe("toxic/0")
    expect(SHURIKEN_MEGA_FRAME).toBe("shurikenMega/0")
    expect(TOXIC_MEGA_FRAME).toBe("toxicMega/0")
    expect(DAGGER_FRAME_COUNT).toBe(1)
    expect(DAGGER_MEGA_FRAME_COUNT).toBe(1)
    expect(SHURIKEN_FRAME_COUNT).toBe(1)
  })

  it("names the animation frames, one per frame count", () => {
    expect(METEOR_FRAMES).toEqual(range("meteor", 12))
    expect(METEOR_FRAMES).toHaveLength(METEOR_FRAME_COUNT)
    expect(FIREBALL_FRAMES).toEqual(range("fireball", 8))
    expect(FIREBALL_FRAMES).toHaveLength(FIREBALL_FRAME_COUNT)
    // Revision 2: the Fire Explosion and Typhoon frames (they replace Flame and Explosion_1)
    expect(FIRE_EXPLOSION_FRAMES).toEqual(range("fireExplosion", 12))
    expect(FIRE_EXPLOSION_FRAMES).toHaveLength(FIRE_EXPLOSION_FRAME_COUNT)
    // Revision 3: the flame2 burst, the Fireball's explosion
    expect(FIREBALL_BURST_FRAMES).toEqual(range("fireballBurst", 14))
    expect(FIREBALL_BURST_FRAMES).toHaveLength(FIREBALL_BURST_FRAME_COUNT)
    expect(FIREBALL_BURST_FRAME_COUNT).toBe(14)
    expect(TYPHOON_FRAMES).toEqual(range("typhoon", 12))
    expect(TYPHOON_FRAMES).toHaveLength(TYPHOON_FRAME_COUNT)
    expect(HALO_ORB_FRAMES).toEqual(range("haloOrb", 12))
    expect(HALO_ORB_FRAMES).toHaveLength(HALO_ORB_FRAME_COUNT)
    expect(WIND_FRAMES).toEqual(range("wind", 18))
    expect(WIND_FRAMES).toHaveLength(WIND_FRAME_COUNT)
    // Revision 4: the ward sparks are drawn from glow_mask, so no wardOrb frames exist
    expect(Object.keys(skillAssets)).not.toContain("WARD_ORB_FRAMES")
  })
})
