import type * as Phaser from "phaser";
import { nanoid } from "nanoid";
import { phaserBridge } from "@/game/PhaserBridge";
import { SKILL_CATALOG } from "@/data/skills.catalog";
import { toSkillCardId } from "@/types/ids";
import type { Player } from "@/game/entities/Player";
import type { SkillCard } from "@/types/skills";
import type { WeaponRegistry } from "@/game/systems/CombatSystem";

/** XP required = XP_BASE × XP_GROWTH^(level-1)  (level 1 → 10 xp) */
const XP_BASE = 10;
const XP_GROWTH = 1.2;

/** Number of skill cards offered per level-up. */
const OFFER_COUNT = 3;

/**
 * LevelUpDirector — owns the XP curve, the pause/resume handshake, and
 * the in-run skill progression system (M11 + M12).
 *
 * Flow:
 *   XpSystem.collectGem → addXp(n) → threshold met → triggerLevelUp()
 *   → scene.pause() + run:levelup-offer
 *   → Vue LevelUpModal → cmd:select-levelup-card
 *   → applySkill() → level++ → scene.resume() + run:levelup-applied
 *
 * Skill levelling (M11):
 *   pickedSkills tracks which cardKeys have been picked and at what level.
 *   pickCards() offers upgrades for already-picked multi-level skills.
 *   Weapons use `new-weapon` on first pick, then `weapon-upgrade` for Lvl 2-4.
 *   Reaching Lvl 4 on a weapon triggers a Mega Evolution:
 *   emits run:skill-mega + run:weapons-changed.
 */
export class LevelUpDirector {
  private readonly scene: Phaser.Scene;
  private readonly player: Player;
  private readonly weaponRegistry: WeaponRegistry;

  private xp = 0;
  private level = 1;
  private xpRequired: number;
  private waitingForChoice = false;

  /**
   * cardKey → current level (1..maxLevel) for all skills picked this run.
   */
  private readonly pickedSkills = new Map<string, number>();

  private readonly unsubCard: () => void;

  constructor(
    scene: Phaser.Scene,
    player: Player,
    weaponRegistry: WeaponRegistry,
  ) {
    this.scene = scene;
    this.player = player;
    this.weaponRegistry = weaponRegistry;
    this.xpRequired = this.calcRequired(1);

    this.unsubCard = phaserBridge.on("cmd:select-levelup-card", (event) => {
      this.onCardSelected(event.cardKey);
    });

    this.emitXpNow();
  }

  addXp(amount: number): void {
    if (this.waitingForChoice) return;
    this.xp += amount;
    if (this.xp >= this.xpRequired) {
      this.triggerLevelUp();
    } else {
      this.emitXpNow();
    }
  }

  destroy(): void {
    this.unsubCard();
  }

  // ─── private ────────────────────────────────────────────────────────────────

  private triggerLevelUp(): void {
    this.waitingForChoice = true;
    this.xp = this.xpRequired - 1;
    this.emitXpNow();

    this.scene.scene.pause();

    const cards = this.pickCards(OFFER_COUNT);
    phaserBridge.emit({ type: "run:levelup-offer", cards });
  }

  private onCardSelected(cardKey: string): void {
    if (!this.waitingForChoice) return;

    this.applySkill(cardKey);

    this.level++;
    this.xp = 0;
    this.xpRequired = this.calcRequired(this.level);
    this.waitingForChoice = false;

    phaserBridge.emit({
      type: "run:stats-changed",
      stats: {
        atk: this.player.atk,
        hp: this.player.maxHp,
        def: this.player.def,
        moveSpeed: this.player.moveSpeed,
        attackSpeed: this.player.attackSpeed,
        critChance: this.player.critChance,
        critDmg: this.player.critDmg,
        pickupRadius: this.player.pickupRadius,
      },
    });

    phaserBridge.emit({ type: "run:levelup-applied", cardKey });
    this.emitXpNow();
    this.scene.scene.resume();
  }

  private applySkill(cardKey: string): void {
    const def = SKILL_CATALOG.find((c) => c.cardKey === cardKey);
    if (!def) return;

    const currentLevel = this.pickedSkills.get(cardKey) ?? 0;
    const nextLevel = currentLevel + 1;
    this.pickedSkills.set(cardKey, nextLevel);

    const isWeaponCard =
      def.effect.kind === "new-weapon" || def.effect.kind === "weapon-upgrade";

    if (isWeaponCard) {
      const weaponId =
        def.effect.kind === "new-weapon"
          ? def.effect.weaponId
          : def.effect.kind === "weapon-upgrade"
            ? def.effect.weaponId
            : "";

      if (nextLevel === 1) {
        // First pick — register the weapon
        this.weaponRegistry.registerWeapon(weaponId);
      } else {
        // Upgrade — level it up in the combat system
        this.weaponRegistry.upgradeWeapon(weaponId);

        if (nextLevel === def.maxLevel) {
          // Mega Evolution!
          phaserBridge.emit({ type: "run:skill-mega", weaponId });
        }
      }

      this.emitWeaponsChanged();
      return;
    }

    // Stat-based effects — apply each time the card is picked (stacking)
    switch (def.effect.kind) {
      case "stat-bonus":
        this.player.addRunBonus(def.effect.bonuses);
        break;
      case "stat-multiplier":
        this.player.addRunMultiplier(def.effect.multipliers);
        break;
      default:
        break;
    }
  }

  /**
   * Emit the current active-weapons list to the HUD.
   * Uses the registry's live snapshot (includes base_arrow).
   */
  private emitWeaponsChanged(): void {
    const weapons: Array<{ weaponId: string; level: number; isMega: boolean }> = [];
    for (const [weaponId, level] of this.weaponRegistry.getActiveWeapons()) {
      // Skip the base arrow — it's always present and not displayed as a skill
      if (weaponId === "base_arrow") continue;
      const def = SKILL_CATALOG.find(
        (c) =>
          (c.effect.kind === "new-weapon" || c.effect.kind === "weapon-upgrade") &&
          "weaponId" in c.effect &&
          c.effect.weaponId === weaponId,
      );
      const isMega = !!def && level >= def.maxLevel;
      weapons.push({ weaponId, level, isMega });
    }
    phaserBridge.emit({ type: "run:weapons-changed", weapons });
  }

  /**
   * Weighted-random sampling without replacement from the eligible skill pool.
   *
   * Eligibility rules:
   *   - Skills already at maxLevel are excluded.
   *   - Weapons offer an upgraded title/description when currentLevel > 0.
   *   - Stat-boost skills reuse the same effect at each level pick (stacking).
   */
  private pickCards(count: number): SkillCard[] {
    // Build eligible pool
    const eligibleDefs = SKILL_CATALOG.filter((def) => {
      const currentLevel = this.pickedSkills.get(def.cardKey) ?? 0;
      return currentLevel < def.maxLevel;
    });

    const result: SkillCard[] = [];
    const pool = [...eligibleDefs];

    for (let i = 0; i < count && pool.length > 0; i++) {
      const totalWeight = pool.reduce((sum, c) => sum + c.weight, 0);
      let roll = Math.random() * totalWeight;

      for (let j = 0; j < pool.length; j++) {
        roll -= pool[j].weight;
        if (roll <= 0) {
          const def = pool.splice(j, 1)[0];
          const currentLevel = this.pickedSkills.get(def.cardKey) ?? 0;
          const nextLevel = currentLevel + 1;
          const isMega = nextLevel === def.maxLevel && nextLevel === 4;

          // Derive the display title, description, and effect for this level
          let title = def.title;
          let description =
            def.levelDescriptions[nextLevel - 1] ??
            def.levelDescriptions[def.levelDescriptions.length - 1] ??
            def.description;
          let effect = def.effect;

          if (def.effect.kind === "new-weapon" && nextLevel > 1) {
            // Re-present a weapon upgrade card
            effect = {
              kind: "weapon-upgrade",
              weaponId: def.effect.weaponId,
              nextLevel,
            };
            title = isMega
              ? `✦ MEGA — ${def.title}`
              : `${def.title} Lv.${nextLevel}`;
          } else if (nextLevel > 1 && def.effect.kind !== "new-weapon") {
            title = `${def.title} Lv.${nextLevel}`;
          }

          result.push({
            id: toSkillCardId(nanoid(8)),
            cardKey: def.cardKey,
            title,
            description,
            rarity: isMega ? "legendary" : def.rarity,
            effect,
            weight: def.weight,
            level: nextLevel,
            maxLevel: def.maxLevel,
            isMega,
          });
          break;
        }
      }
    }

    return result;
  }

  private calcRequired(level: number): number {
    return Math.round(XP_BASE * Math.pow(XP_GROWTH, level - 1));
  }

  private emitXpNow(): void {
    phaserBridge.emit({
      type: "run:xp-changed",
      xp: this.xp,
      needed: this.xpRequired,
      level: this.level,
    });
  }
}
