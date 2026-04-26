import { computePassiveBonus } from "@/composables/useCharacterStats";
import type { StatBlock } from "@/types/character";

/**
 * SkillTreeSystem — Phaser-side utility that translates the persisted
 * passive skill tree into a StatBlock applied to the player at run start.
 *
 * This is intentionally stateless: it reads from the save on demand rather
 * than subscribing reactively, since passive bonuses only change between
 * runs (never mid-run).
 *
 * Usage inside RunScene.create():
 *   const passiveBonus = SkillTreeSystem.readBonus(gameState.snapshot().skillTree);
 *   player.addRunBonus(passiveBonus);
 *
 * However, because computeCharacterStats already merges passive bonuses
 * (via useCharacterStats), and RunScene reads stats via snapshot().stats,
 * the player's base stats at run start already include the passive tree.
 * This system is exposed for explicit Phaser-side access if needed.
 */
export class SkillTreeSystem {
  /**
   * Compute the aggregate StatBlock from all currently unlocked passive nodes.
   * Returns an empty object if no nodes are unlocked.
   */
  static readBonus(skillTree: Record<string, boolean>): StatBlock {
    return computePassiveBonus(skillTree);
  }
}
