import type * as Phaser from "phaser";
import { nanoid } from "nanoid";
import { phaserBridge } from "@/game/PhaserBridge";
import { SKILL_CATALOG } from "@/data/skills.catalog";
import { toSkillCardId } from "@/types/ids";
import type { Player } from "@/game/entities/Player";
import type { SkillCard } from "@/types/skills";

/** XP required = XP_BASE × XP_GROWTH^(level-1)  (level 1 → 15 xp) */
const XP_BASE = 10;
const XP_GROWTH = 1.2;

/** Number of skill cards offered per level-up. */
const OFFER_COUNT = 3;

/**
 * LevelUpDirector — owns the XP curve and the pause/resume handshake.
 *
 * Flow:
 *   XpSystem.collectGem → addXp(n) → threshold met → triggerLevelUp()
 *   → scene.pause() + run:levelup-offer
 *   → Vue LevelUpModal → cmd:select-levelup-card
 *   → applySkill() → level++ → scene.resume() + run:levelup-applied
 */
export class LevelUpDirector {
  private readonly scene: Phaser.Scene;
  private readonly player: Player;

  private xp = 0;
  private level = 1;
  private xpRequired: number;
  private waitingForChoice = false;

  private readonly unsubCard: () => void;

  constructor(scene: Phaser.Scene, player: Player) {
    this.scene = scene;
    this.player = player;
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
    // Cap displayed XP at threshold so the bar doesn't overflow
    this.xp = this.xpRequired - 1;
    this.emitXpNow();

    // Pause the entire Phaser scene — update loop + physics stop.
    // Bridge listeners are plain callbacks and remain active while paused.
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

    // Emit updated stats so the HUD reflects run bonuses immediately.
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

    const { effect } = def;
    switch (effect.kind) {
      case "stat-bonus":
        this.player.addRunBonus(effect.bonuses);
        break;
      case "stat-multiplier":
        this.player.addRunMultiplier(effect.multipliers);
        break;
      // weapon / passive effects are M7+ — gracefully ignored for now
      default:
        break;
    }
  }

  /**
   * Weighted-random sampling without replacement from the skill catalog.
   * Higher-weight cards appear more often (common > uncommon > rare > …).
   */
  private pickCards(count: number): SkillCard[] {
    const pool = [...SKILL_CATALOG];
    const result: SkillCard[] = [];

    for (let i = 0; i < count && pool.length > 0; i++) {
      const totalWeight = pool.reduce((sum, c) => sum + c.weight, 0);
      let roll = Math.random() * totalWeight;

      for (let j = 0; j < pool.length; j++) {
        roll -= pool[j].weight;
        if (roll <= 0) {
          const def = pool.splice(j, 1)[0];
          result.push({
            id: toSkillCardId(nanoid(8)),
            cardKey: def.cardKey,
            title: def.title,
            description: def.description,
            rarity: def.rarity,
            effect: def.effect,
            weight: def.weight,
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
