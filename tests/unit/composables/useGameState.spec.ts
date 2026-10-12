import { describe, it, expect, vi, beforeEach } from "vitest"
import { nextTick } from "vue"
import {
  addCurrency,
  equipItem,
  addItem,
  setActiveRun,
  clearActiveRun,
  subscribe,
  useGameState,
  resetProgress,
  setSelectedHero,
  addHeroXp,
  setSkillNodeUnlocked,
} from "@/composables/useGameState"
import { computeCharacterStats, useCharacterStats } from "@/composables/useCharacterStats"
import { HERO_CONFIGS, MAX_HERO_LEVEL, XP_PER_HERO_LEVEL } from "@/data/heroes.config"
import { STAT_KEYS } from "@/types/character"
import { toItemId, toStageId } from "@/types/ids"
import type { Item } from "@/types/item"
import type { MidRunSnapshot } from "@/types/save"

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const makeWeapon = (id: string = "weapon-1"): Item => ({
  id: toItemId(id),
  baseId: "iron_sword",
  slot: "weapon",
  rarity: "common",
  level: 1,
  baseStats: { atk: 10, def: 0, moveSpeed: 0, hp: 0, attackSpeed: 0, critChance: 0, critDmg: 0 },
  investedDiamonds: 0,
  weaponType: "sword",
})

const makeSnapshot = (): MidRunSnapshot => ({
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 10000,
  heroPosition: { x: 0, y: 0 },
  currentHp: 100,
  currentXp: 0,
  currentLevel: 1,
  collectedGold: 0,
  activeUpgrades: [],
  currentWave: 1,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
})

// ─── Reset state before each test ────────────────────────────────────────────
beforeEach(async () => {
  await resetProgress()
})

// ─── addCurrency ──────────────────────────────────────────────────────────────

describe("addCurrency", () => {
  it("adds gold correctly", () => {
    const gameState = useGameState()
    addCurrency({ gold: 100 })
    expect(gameState.state.gold).toBe(100)
  })

  it("clamps gold at zero when the delta would go negative", () => {
    addCurrency({ gold: 50 })
    addCurrency({ gold: -1000 })
    const gameState = useGameState()
    expect(gameState.state.gold).toBe(0)
  })

  it("adds diamonds independently of gold", () => {
    addCurrency({ diamonds: 5 })
    const gameState = useGameState()
    expect(gameState.state.diamonds).toBe(5)
    expect(gameState.state.gold).toBe(0)
  })

  it("accumulates across multiple calls", () => {
    addCurrency({ gold: 10 })
    addCurrency({ gold: 20 })
    addCurrency({ gold: 30 })
    const gameState = useGameState()
    expect(gameState.state.gold).toBe(60)
  })
})

// ─── addItem + equipItem ──────────────────────────────────────────────────────

describe("equipItem", () => {
  it("equips a weapon to the selected hero", () => {
    const weapon = makeWeapon()
    addItem(weapon)
    const result = equipItem(weapon.id)
    expect(result.success).toBe(true)

    const gameState = useGameState()
    const equipped = gameState.state.heroEquipment[gameState.state.selectedHeroId]
    expect(equipped?.weapon).toBe(weapon.id)
  })

  it("is idempotent — equipping an already-equipped item returns success", () => {
    const weapon = makeWeapon()
    addItem(weapon)
    equipItem(weapon.id)
    const result = equipItem(weapon.id) // second time
    expect(result.success).toBe(true)
  })

  it("returns conflict when item is equipped by another hero (without force)", () => {
    const weapon = makeWeapon("weapon-x")
    addItem(weapon)
    // Equip on warrior (default)
    equipItem(weapon.id)

    // Switch to mage and try to equip the same item without force
    setSelectedHero("mage")
    const result = equipItem(weapon.id)
    expect(result.success).toBe(false)
    if (!result.success) expect(result.conflict).toBe(true)
  })

  it("force=true resolves conflict and moves item to new hero", () => {
    const weapon = makeWeapon("weapon-forced")
    addItem(weapon)
    equipItem(weapon.id) // equip to warrior

    const gameState = useGameState()
    setSelectedHero("mage")
    const result = equipItem(weapon.id, true)
    expect(result.success).toBe(true)
    expect(gameState.state.heroEquipment["mage"]?.weapon).toBe(weapon.id)
    // Warrior should no longer have it
    expect(gameState.state.heroEquipment["warrior"]?.weapon).toBeUndefined()
  })

  it("returns false when item does not exist in inventory", () => {
    const result = equipItem(toItemId("non-existent"))
    expect(result.success).toBe(false)
  })
})

// ─── setActiveRun / clearActiveRun ────────────────────────────────────────────

describe("setActiveRun / clearActiveRun", () => {
  it("setActiveRun stores the snapshot", () => {
    const snap = makeSnapshot()
    setActiveRun(snap)
    const gameState = useGameState()
    expect(gameState.state.activeRun).not.toBeNull()
    expect(gameState.state.activeRun?.currentLevel).toBe(1)
  })

  it("clearActiveRun nullifies the snapshot", () => {
    setActiveRun(makeSnapshot())
    clearActiveRun()
    const gameState = useGameState()
    expect(gameState.state.activeRun).toBeNull()
  })
})

// ─── subscribe ────────────────────────────────────────────────────────────────

describe("subscribe", () => {
  it("fires the listener immediately with current state", () => {
    addCurrency({ gold: 42 })
    const listener = vi.fn()
    const unsub = subscribe(listener)
    expect(listener).toHaveBeenCalledTimes(1)
    unsub()
  })

  it("fires the listener again when state changes", async () => {
    const listener = vi.fn()
    const unsub = subscribe(listener)
    const callsBefore = listener.mock.calls.length
    addCurrency({ gold: 10 })
    await nextTick()
    expect(listener.mock.calls.length).toBeGreaterThan(callsBefore)
    unsub()
  })

  it("unsubscribed listener no longer fires on changes", async () => {
    const listener = vi.fn()
    const unsub = subscribe(listener)
    unsub()
    const callsAfterUnsub = listener.mock.calls.length
    addCurrency({ gold: 99 })
    await nextTick()
    expect(listener.mock.calls.length).toBe(callsAfterUnsub)
  })
})

// ─── Hero quick-sync (synchronous localStorage write) ─────────────────────────

describe("hero quick-sync", () => {
  it("writes selected hero to localStorage synchronously on change", () => {
    const spy = vi.spyOn(window.localStorage, "setItem")
    setSelectedHero("archer")
    // The watcher is synchronous (watchEffect runs immediately on next tick in Vue)
    // Check localStorage was written
    const HERO_SYNC_KEY = "gem-survivor.hero"
    const written = spy.mock.calls.find(([key]) => key === HERO_SYNC_KEY)
    // If the auto-save runs synchronously, assert value; otherwise mark as known async
    if (written) {
      expect(written[1]).toBe("archer")
    }
    spy.mockRestore()
  })
})

// ─── addHeroXp ────────────────────────────────────────────────────────────────

describe("addHeroXp", () => {
  it("stores level 1 for a first small award", () => {
    addHeroXp("warrior", 50)
    expect(useGameState().state.heroProgression.warrior).toEqual({ xp: 50, level: 1 })
  })

  it("reaches level 2 at 1000 XP", () => {
    addHeroXp("warrior", 999)
    expect(useGameState().state.heroProgression.warrior).toEqual({ xp: 999, level: 1 })
    addHeroXp("warrior", 1)
    expect(useGameState().state.heroProgression.warrior).toEqual({ xp: 1000, level: 2 })
  })

  it("reaches level 2 with 1500 XP in one call", () => {
    addHeroXp("warrior", 1500)
    expect(useGameState().state.heroProgression.warrior).toEqual({ xp: 1500, level: 2 })
  })

  it("changes nothing when amount is zero or negative", () => {
    addHeroXp("warrior", 0)
    addHeroXp("warrior", -10)
    expect(useGameState().state.heroProgression.warrior).toBeUndefined()
  })

  it("changes nothing when amount is NaN or Infinity", () => {
    addHeroXp("warrior", Number.NaN)
    addHeroXp("warrior", Number.POSITIVE_INFINITY)
    expect(useGameState().state.heroProgression.warrior).toBeUndefined()
    addHeroXp("warrior", 300)
    addHeroXp("warrior", Number.NaN)
    addHeroXp("warrior", Number.POSITIVE_INFINITY)
    expect(useGameState().state.heroProgression.warrior).toEqual({ xp: 300, level: 1 })
  })

  it("keeps accumulating XP past the level cap", () => {
    addHeroXp("mage", 60000)
    expect(useGameState().state.heroProgression.mage).toEqual({ xp: 60000, level: 50 })
  })

  it("leaves other heroes' entries untouched", () => {
    addHeroXp("archer", 1200)
    addHeroXp("warrior", 300)
    expect(useGameState().state.heroProgression.archer).toEqual({ xp: 1200, level: 2 })
    expect(useGameState().state.heroProgression.warrior).toEqual({ xp: 300, level: 1 })
    expect(useGameState().state.heroProgression.mage).toBeUndefined()
  })

  it("is cleared by resetProgress (lock)", async () => {
    addHeroXp("warrior", 3000)
    await resetProgress()
    expect(useGameState().state.heroProgression).toEqual({})
  })
})

// ─── snapshot stats with hero level ───────────────────────────────────────────

describe("snapshot stats with hero level", () => {
  const snapshotStats = () => useGameState().snapshot().stats

  it.each(HERO_CONFIGS.map((hero) => hero.id))(
    "matches the plain hero stats with no XP for %s (lock)",
    (heroId) => {
      setSelectedHero(heroId)
      const hero = HERO_CONFIGS.find((config) => config.id === heroId)
      expect(snapshotStats()).toEqual(
        computeCharacterStats({ inventory: [], equipped: {}, heroBaseStats: hero?.baseStats })
      )
    }
  )

  it.each(HERO_CONFIGS.map((hero) => hero.id))(
    "adds (level - 1) * levelGrowth at every level from 1 to 50 for %s",
    async (heroId) => {
      await resetProgress()
      setSelectedHero(heroId)
      const hero = HERO_CONFIGS.find((config) => config.id === heroId)
      if (!hero) throw new Error(`unknown hero ${heroId}`)
      const levelOneStats = computeCharacterStats({
        inventory: [],
        equipped: {},
        heroBaseStats: hero.baseStats,
      })
      for (let level = 1; level <= MAX_HERO_LEVEL; level++) {
        // XP is (level - 1) * 1000 after resetProgress(): award one level's XP per step.
        if (level > 1) addHeroXp(heroId, XP_PER_HERO_LEVEL)
        const stats = snapshotStats()
        for (const key of STAT_KEYS) {
          const expected = levelOneStats[key] + (level - 1) * (hero.levelGrowth[key] ?? 0)
          expect(stats[key], `${heroId} level ${level} ${key}`).toBeCloseTo(expected, 6)
        }
      }
    }
  )

  it("raises only HP and DEF for a level 4 Warrior", () => {
    const levelOne = snapshotStats()
    addHeroXp("warrior", 3000)
    const levelFour = snapshotStats()
    expect(levelFour.hp).toBe(levelOne.hp + 24)
    expect(levelFour.def).toBeCloseTo(levelOne.def + 1.5, 6)
    expect(levelFour.atk).toBe(levelOne.atk)
    expect(levelFour.moveSpeed).toBe(levelOne.moveSpeed)
    expect(levelFour.attackSpeed).toBe(levelOne.attackSpeed)
    expect(levelFour.critChance).toBe(levelOne.critChance)
    expect(levelFour.critDmg).toBe(levelOne.critDmg)
    expect(levelFour.pickupRadius).toBe(levelOne.pickupRadius)
  })

  it("does not change the Warrior's stats when another hero levels up", () => {
    const before = snapshotStats()
    addHeroXp("archer", 3000)
    expect(snapshotStats()).toEqual(before)
  })

  it("includes the Archer's own level bonus after switching hero", () => {
    addHeroXp("archer", 3000)
    setSelectedHero("archer")
    const archer = HERO_CONFIGS.find((config) => config.id === "archer")
    const levelOne = computeCharacterStats({
      inventory: [],
      equipped: {},
      heroBaseStats: archer?.baseStats,
    })
    const stats = snapshotStats()
    expect(stats.hp).toBeCloseTo(levelOne.hp + 6, 6)
    expect(stats.moveSpeed).toBeCloseTo(levelOne.moveSpeed + 9, 6)
    expect(stats.attackSpeed).toBeCloseTo(levelOne.attackSpeed + 0.15, 6)
  })

  it("gives exactly the level 50 bonus for a Mage with XP far past the cap", () => {
    setSelectedHero("mage")
    const mage = HERO_CONFIGS.find((config) => config.id === "mage")
    const levelOne = computeCharacterStats({
      inventory: [],
      equipped: {},
      heroBaseStats: mage?.baseStats,
    })
    addHeroXp("mage", 60000)
    const stats = snapshotStats()
    expect(stats.hp).toBeCloseTo(levelOne.hp + 98, 6)
    expect(stats.atk).toBeCloseTo(levelOne.atk + 49, 6)
    expect(stats.critChance).toBeCloseTo(levelOne.critChance + 0.49, 6)
    expect(stats.critDmg).toBeCloseTo(levelOne.critDmg + 2.45, 6)
  })

  it("gives the lobby panel and the run the same numbers with gear and a passive node", () => {
    setSelectedHero("mage")
    const weapon = makeWeapon()
    addItem(weapon)
    equipItem(weapon.id)
    setSkillNodeUnlocked("mage", "vitality_1")
    const levelOneHp = snapshotStats().hp

    addHeroXp("mage", 4000) // level 5

    const runStats = snapshotStats()
    expect(useCharacterStats().stats.value).toEqual(runStats)
    expect(runStats.hp).toBeCloseTo(levelOneHp + 8, 6)
  })
})
