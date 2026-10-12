import { describe, it, expect } from "vitest"
import {
  createEmptySave,
  normalizeSave,
  isSaveFileV1,
  SAVE_VERSION,
  DEFAULT_STAGE_ID,
  DEFAULT_DIFFICULTY,
  type SaveFileV1,
  type MidRunSnapshot,
} from "@/types/save"
import { toItemId, toStageId } from "@/types/ids"
import type { Item } from "@/types/item"

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const makeItem = (overrides: Partial<Item> = {}): Item => ({
  id: toItemId("item-1"),
  baseId: "iron_sword",
  slot: "weapon",
  rarity: "common",
  level: 1,
  baseStats: { atk: 5, def: 0, moveSpeed: 0, hp: 0, attackSpeed: 0, critChance: 0, critDmg: 0 },
  investedDiamonds: 0,
  weaponType: "sword",
  ...overrides,
})

const makeSnapshot = (overrides: Partial<MidRunSnapshot> = {}): MidRunSnapshot => ({
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 45000,
  heroPosition: { x: 400, y: 300 },
  currentHp: 80,
  currentXp: 120,
  currentLevel: 2,
  collectedGold: 50,
  activeUpgrades: ["base_arrow_dmg", "base_arrow_count"],
  currentWave: 3,
  enemies: [
    { archetypeId: "grunt", isElite: false, x: 200, y: 100, hp: 8 },
  ],
  loot: [
    { type: "xp", value: 10, x: 150, y: 200 },
  ],
  pendingLevelUpChoices: null,
  equippedWeapon: { weaponType: "bow", damage: 10, cooldown: 800, range: 300 },
  ...overrides,
})

const makeFullSave = (): SaveFileV1 => ({
  version: SAVE_VERSION,
  gold: 250,
  diamonds: 10,
  passivePoints: 5,
  inventory: [
    makeItem({ id: toItemId("item-1"), baseId: "iron_sword" }),
    makeItem({ id: toItemId("item-2"), baseId: "leather_armor", slot: "armor", weaponType: undefined }),
    makeItem({ id: toItemId("item-3"), baseId: "magic_ring", slot: "ring", rarity: "rare", weaponType: undefined }),
  ],
  heroEquipment: {
    warrior: { weapon: toItemId("item-1"), armor: toItemId("item-2") },
    archer: { ring: toItemId("item-3") },
  },
  selectedHeroId: "warrior",
  heroProgression: {
    warrior: { xp: 800, level: 5 },
    archer: { xp: 200, level: 2 },
    mage: { xp: 0, level: 1 },
  },
  skillTree: {
    warrior: { "node_hp_1": true, "node_atk_1": true, "node_atk_2": false },
    archer: { "node_spd_1": true },
  },
  highestWave: 12,
  updatedAt: 1700000000000,
  unlockedStages: [toStageId("stage_1"), toStageId("stage_2")],
  selectedStage: toStageId("stage_1"),
  selectedDifficulty: "hard",
  activeRun: makeSnapshot(),
})

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("createEmptySave", () => {
  it("produces a valid SaveFileV1 with sensible defaults", () => {
    const save = createEmptySave()
    expect(save.version).toBe(SAVE_VERSION)
    expect(save.gold).toBe(0)
    expect(save.diamonds).toBe(0)
    expect(save.inventory).toEqual([])
    expect(save.activeRun).toBeNull()
    expect(save.unlockedStages).toContain(DEFAULT_STAGE_ID)
    expect(save.selectedDifficulty).toBe(DEFAULT_DIFFICULTY)
  })

  it("round-trips through JSON.stringify/parse and remains valid", () => {
    const original = createEmptySave()
    const parsed: unknown = JSON.parse(JSON.stringify(original))
    expect(isSaveFileV1(parsed)).toBe(true)
    const normalized = normalizeSave(parsed as Partial<SaveFileV1>)
    expect(normalized.version).toBe(original.version)
    expect(normalized.gold).toBe(0)
    expect(normalized.activeRun).toBeNull()
    expect(normalized.inventory).toEqual([])
  })
})

describe("isSaveFileV1", () => {
  it("accepts a valid full save", () => {
    expect(isSaveFileV1(makeFullSave())).toBe(true)
  })

  it("rejects null", () => {
    expect(isSaveFileV1(null)).toBe(false)
  })

  it("rejects a non-object", () => {
    expect(isSaveFileV1("string")).toBe(false)
    expect(isSaveFileV1(42)).toBe(false)
  })

  it("rejects wrong version", () => {
    expect(isSaveFileV1({ ...makeFullSave(), version: 0 })).toBe(false)
    expect(isSaveFileV1({ ...makeFullSave(), version: 2 })).toBe(false)
  })

  it("rejects missing required numeric fields", () => {
    const { gold: _gold, ...withoutGold } = makeFullSave()
    expect(isSaveFileV1(withoutGold)).toBe(false)
  })

  it("rejects missing inventory array", () => {
    const { inventory: _inv, ...withoutInv } = makeFullSave()
    expect(isSaveFileV1(withoutInv)).toBe(false)
  })
})

describe("normalizeSave — full populated save round-trip", () => {
  it("preserves all fields across JSON serialize → normalize", () => {
    const original = makeFullSave()
    const parsed: unknown = JSON.parse(JSON.stringify(original))
    const restored = normalizeSave(parsed as Partial<SaveFileV1>)

    expect(restored.gold).toBe(original.gold)
    expect(restored.diamonds).toBe(original.diamonds)
    expect(restored.passivePoints).toBe(original.passivePoints)
    expect(restored.inventory).toHaveLength(3)
    expect(restored.heroEquipment.warrior?.weapon).toBe("item-1")
    // Level is now derived from XP on load (feature 003, FR-010); the fixture's stored level 5
    // was inconsistent with 800 XP.
    expect(restored.heroProgression.warrior?.level).toBe(1)
    expect(restored.heroProgression.warrior?.xp).toBe(800)
    expect(restored.skillTree.warrior?.["node_hp_1"]).toBe(true)
    expect(restored.highestWave).toBe(12)
    expect(restored.unlockedStages).toHaveLength(2)
    expect(restored.selectedDifficulty).toBe("hard")
  })

  it("preserves activeRun snapshot fields across round-trip", () => {
    const original = makeFullSave()
    const parsed: unknown = JSON.parse(JSON.stringify(original))
    const restored = normalizeSave(parsed as Partial<SaveFileV1>)

    expect(restored.activeRun).not.toBeNull()
    if (!restored.activeRun) throw new Error("activeRun is null")
    const snap = restored.activeRun
    expect(snap.currentLevel).toBe(2)
    expect(snap.activeUpgrades).toEqual(["base_arrow_dmg", "base_arrow_count"])
    expect(snap.enemies).toHaveLength(1)
    expect(snap.enemies[0].archetypeId).toBe("grunt")
    expect(snap.loot).toHaveLength(1)
    expect(snap.equippedWeapon?.weaponType).toBe("bow")
    expect(snap.pendingLevelUpChoices).toBeNull()
  })
})

describe("normalizeSave — hero progression (feature 003)", () => {
  const normalizeJson = (json: string): SaveFileV1 =>
    normalizeSave(JSON.parse(json) as Partial<SaveFileV1>)

  it("re-derives a 1-based level from XP for an old 0-based entry", () => {
    const restored = normalizeJson('{"heroProgression":{"warrior":{"xp":2400,"level":2}}}')
    expect(restored.heroProgression.warrior).toEqual({ xp: 2400, level: 3 })
  })

  it("replaces a mismatched stored level with the derived one", () => {
    const restored = normalizeJson('{"heroProgression":{"warrior":{"xp":0,"level":7}}}')
    expect(restored.heroProgression.warrior).toEqual({ xp: 0, level: 1 })
  })

  it("resets negative XP to 0", () => {
    const restored = normalizeJson('{"heroProgression":{"warrior":{"xp":-50,"level":1}}}')
    expect(restored.heroProgression.warrior).toEqual({ xp: 0, level: 1 })
  })

  it("loads corrupt entries as XP 0 without throwing and keeps the rest of the save", () => {
    const json = `{
      "gold": 321,
      "inventory": [
        {
          "id": "item-kept",
          "baseId": "iron_sword",
          "slot": "weapon",
          "rarity": "common",
          "level": 1,
          "baseStats": { "atk": 10 },
          "investedDiamonds": 0,
          "weaponType": "sword"
        }
      ],
      "heroProgression": {
        "warrior": null,
        "mage": {},
        "rogue": { "xp": null },
        "knight": { "xp": "2400" },
        "archer": { "xp": 1500, "level": 1 }
      }
    }`
    const parsed = JSON.parse(json) as Partial<SaveFileV1>
    expect(() => normalizeSave(parsed)).not.toThrow()
    const restored = normalizeSave(parsed)
    expect(restored.gold).toBe(321)
    expect(restored.inventory).toHaveLength(1)
    expect(restored.inventory[0].id).toBe("item-kept")
    expect(restored.heroProgression.warrior).toEqual({ xp: 0, level: 1 })
    expect(restored.heroProgression.mage).toEqual({ xp: 0, level: 1 })
    expect(restored.heroProgression.rogue).toEqual({ xp: 0, level: 1 })
    // A numeric string deliberately resets to 0: the app never writes strings.
    expect(restored.heroProgression.knight).toEqual({ xp: 0, level: 1 })
    expect(restored.heroProgression.archer).toEqual({ xp: 1500, level: 2 })
  })

  it("keeps XP past the cap and clamps the level to 50", () => {
    const restored = normalizeJson('{"heroProgression":{"mage":{"xp":60000,"level":0}}}')
    expect(restored.heroProgression.mage).toEqual({ xp: 60000, level: 50 })
  })

  it("derives the level for an entry with valid XP and no level", () => {
    const restored = normalizeJson('{"heroProgression":{"warrior":{"xp":2400}}}')
    expect(restored.heroProgression.warrior).toEqual({ xp: 2400, level: 3 })
  })

  it.each(["null", "[]", "5", '"abc"'])(
    "treats a heroProgression of %s as empty without throwing",
    (rawValue) => {
      const restored = normalizeJson(`{"gold":77,"heroProgression":${rawValue}}`)
      expect(restored.heroProgression).toEqual({})
      expect(restored.gold).toBe(77)
    }
  )

  it("keeps every hero's XP across a JSON round trip of a full save", () => {
    const original = makeFullSave()
    const restored = normalizeSave(JSON.parse(JSON.stringify(original)) as Partial<SaveFileV1>)
    expect(restored.heroProgression.warrior?.xp).toBe(800)
    expect(restored.heroProgression.archer?.xp).toBe(200)
    expect(restored.heroProgression.mage?.xp).toBe(0)
  })
})

describe("normalizeSave — backward compatibility (partial saves)", () => {
  it("fills missing activeRun as null", () => {
    const partial: Partial<SaveFileV1> = {
      version: SAVE_VERSION,
      gold: 100,
      diamonds: 0,
      inventory: [],
      selectedHeroId: "warrior",
      heroProgression: {},
      skillTree: {},
      highestWave: 0,
    }
    const result = normalizeSave(partial)
    expect(result.activeRun).toBeNull()
    expect(result.passivePoints).toBe(0)
    expect(result.heroEquipment).toEqual({})
  })

  it("fills missing unlockedStages with the default stage", () => {
    const partial: Partial<SaveFileV1> = {
      version: SAVE_VERSION,
      gold: 0,
      diamonds: 0,
      inventory: [],
      selectedHeroId: "warrior",
      heroProgression: {},
      skillTree: {},
      highestWave: 0,
    }
    const result = normalizeSave(partial)
    expect(result.unlockedStages).toContain(DEFAULT_STAGE_ID)
    expect(result.unlockedStages.length).toBeGreaterThan(0)
  })

  it("fills partial activeRun with empty enemies/loot/pendingChoices", () => {
    const snap = makeSnapshot()
    // Simulate an old save that didn't persist enemies/loot arrays
    const partialSnap = {
      ...snap,
      enemies: undefined as unknown as typeof snap.enemies,
      loot: undefined as unknown as typeof snap.loot,
      pendingLevelUpChoices: undefined as unknown as null,
    }
    const result = normalizeSave({ ...makeFullSave(), activeRun: partialSnap })
    if (!result.activeRun) throw new Error("activeRun is null")
    expect(result.activeRun.enemies).toEqual([])
    expect(result.activeRun.loot).toEqual([])
    expect(result.activeRun.pendingLevelUpChoices).toBeNull()
  })

  it("drops activeRun when the field is null explicitly", () => {
    const result = normalizeSave({ ...createEmptySave(), activeRun: null })
    expect(result.activeRun).toBeNull()
  })

  it("preserves unknown future fields transparently (spread passthrough)", () => {
    // Fields added in a future version should survive normalizeSave so old
    // clients can safely round-trip a save from a newer client.
    const withExtra = { ...makeFullSave(), futureField: "new-feature" } as unknown as Partial<SaveFileV1>
    const result = normalizeSave(withExtra) as unknown as Record<string, unknown>
    expect(result["futureField"]).toBe("new-feature")
  })
})

describe("normalizeSave — version mismatch / corrupt data", () => {
  it("version 0 save does not satisfy isSaveFileV1 (consumer falls back to empty)", () => {
    const v0 = { version: 0, gold: 500 }
    expect(isSaveFileV1(v0)).toBe(false)
    // loadSave would call createEmptySave() — verify that path works
    const fallback = createEmptySave()
    expect(fallback.gold).toBe(0)
  })

  it("version 2 save does not satisfy isSaveFileV1", () => {
    const v2 = { ...makeFullSave(), version: 2 }
    expect(isSaveFileV1(v2)).toBe(false)
  })

  it("corrupt (non-JSON) raw string causes loadSave to return empty save", async () => {
    // Simulates the try/catch in loadSave when JSON.parse throws
    const corruptRaw = "NOT_VALID_JSON{"
    let result: SaveFileV1
    try {
      const parsed: unknown = JSON.parse(corruptRaw)
      if (isSaveFileV1(parsed)) {
        result = normalizeSave(parsed)
      } else {
        result = createEmptySave()
      }
    } catch {
      result = createEmptySave()
    }
    expect(result.gold).toBe(0)
    expect(result.activeRun).toBeNull()
  })
})

describe("MidRunSnapshot — pendingLevelUpChoices", () => {
  it("preserves non-null pendingLevelUpChoices across round-trip", () => {
    const snap = makeSnapshot({ pendingLevelUpChoices: ["card_a", "card_b", "card_c"] })
    const save = { ...makeFullSave(), activeRun: snap }
    const parsed: unknown = JSON.parse(JSON.stringify(save))
    const restored = normalizeSave(parsed as Partial<SaveFileV1>)
    if (!restored.activeRun) throw new Error("activeRun is null")
    expect(restored.activeRun.pendingLevelUpChoices).toEqual(["card_a", "card_b", "card_c"])
  })

  it("normalizes undefined pendingLevelUpChoices to null", () => {
    const snap = makeSnapshot()
    const snapWithUndefined = {
      ...snap,
      pendingLevelUpChoices: undefined as unknown as null,
    }
    const result = normalizeSave({ ...makeFullSave(), activeRun: snapWithUndefined })
    if (!result.activeRun) throw new Error("activeRun is null")
    expect(result.activeRun.pendingLevelUpChoices).toBeNull()
  })
})

describe("normalizeSave — collectedLoot (feature 005)", () => {
  const emptyLoot = { items: [], gold: 0, diamonds: 0 }

  it("defaults a missing collectedLoot to an empty record", () => {
    const result = normalizeSave({ ...makeFullSave(), activeRun: makeSnapshot() })
    expect(result.activeRun?.collectedLoot).toEqual(emptyLoot)
  })

  it("defaults a missing items array to []", () => {
    const malformed = { gold: 5, diamonds: 1 } as unknown as MidRunSnapshot["collectedLoot"]
    const result = normalizeSave({
      ...makeFullSave(),
      activeRun: makeSnapshot({ collectedLoot: malformed }),
    })
    expect(result.activeRun?.collectedLoot).toEqual({ items: [], gold: 5, diamonds: 1 })
  })

  it.each([
    { label: "NaN", value: Number.NaN },
    { label: "Infinity", value: Number.POSITIVE_INFINITY },
    { label: "negative", value: -4 },
  ])("turns a $label gold or diamonds value into 0", ({ value }) => {
    const result = normalizeSave({
      ...makeFullSave(),
      activeRun: makeSnapshot({ collectedLoot: { items: [], gold: value, diamonds: value } }),
    })
    expect(result.activeRun?.collectedLoot).toEqual(emptyLoot)
  })

  it("round-trips chest loot and collectedLoot through JSON unchanged", () => {
    const snapshot = makeSnapshot({
      loot: [{ type: "chest", x: 10, y: 20 }],
      collectedLoot: { items: [makeItem({ id: toItemId("got-1") })], gold: 50, diamonds: 2 },
    })
    const save = { ...makeFullSave(), activeRun: snapshot }
    const parsed: unknown = JSON.parse(JSON.stringify(save))
    const restored = normalizeSave(parsed as Partial<SaveFileV1>)
    expect(restored.activeRun).toEqual(snapshot)
  })

  it("keeps activeRun null when there is no run", () => {
    const result = normalizeSave({ ...makeFullSave(), activeRun: null })
    expect(result.activeRun).toBeNull()
  })

  it("leaves every other field of a pre-005 save unchanged (lock)", () => {
    const base = makeSnapshot()
    const result = normalizeSave({ ...makeFullSave(), activeRun: base })
    expect(result.activeRun).toEqual({ ...base, collectedLoot: emptyLoot })
    expect(result.gold).toBe(250)
    expect(result.inventory).toHaveLength(3)
  })
})
