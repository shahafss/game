import { defineComponent, ref, onMounted } from "vue";
import { css } from "@emotion/css";
import { useBridge } from "@/composables/useBridge";
import { useRunSession } from "@/composables/useRunSession";
import { useStageManager } from "@/composables/useStageManager";
import { useGameState } from "@/composables/useGameState";
import type { Difficulty } from "@/types/stages";
import {
  colors,
  fontSize,
  radius,
  shadow,
  spacing,
  transition,
  zIndex,
  rarityPalette,
} from "@/styles/tokens";
import type { Item } from "@/types/item";

interface RunSummary {
  survivedWaves: number;
  items: Item[];
  gold: number;
  diamonds: number;
  passivePointsEarned: number;
  victory: boolean;
}

/**
 * Passive points awarded at the end of a run, scaled by waves survived
 * and a hard-mode bonus. Min: 1 point for any completion.
 */
const computePassivePointsReward = (survivedWaves: number, difficulty: Difficulty): number => {
  let points = survivedWaves >= 1 ? 1 : 0;
  if (survivedWaves >= 5) points += 1;
  if (survivedWaves >= 10) points += 1;
  if (survivedWaves >= 20) points += 1;
  if (difficulty === "hard") points += 1;
  return points;
};

/**
 * RunResultModal — full-screen post-run summary.
 *
 * Appears when `run:ended` fires. Displays:
 *   - Waves survived badge
 *   - List of items collected from chests (rarity-coloured)
 *   - Gold and Diamond totals
 * All loot has already been persisted to useGameState by this point.
 * The modal is purely informational — no user action grants currency.
 */
export const RunResultModal = defineComponent({
  name: "RunResultModal",
  setup() {
    const bridge = useBridge();
    const runSession = useRunSession();
    const stageManager = useStageManager();
    const game = useGameState();
    const visible = ref(false);
    const newlyUnlockedStages = ref<string[]>([]);
    const summary = ref<RunSummary>({
      survivedWaves: 0,
      items: [],
      gold: 0,
      diamonds: 0,
      passivePointsEarned: 0,
      victory: false,
    });

    onMounted(() => {
      bridge.on("run:ended", (event) => {
        const passivePointsEarned = computePassivePointsReward(
          event.survivedWaves,
          game.state.selectedDifficulty,
        );

        summary.value = {
          survivedWaves: event.survivedWaves,
          items: event.rewards.items ?? [],
          gold: event.rewards.currency?.gold ?? 0,
          diamonds: event.rewards.currency?.diamonds ?? 0,
          passivePointsEarned,
          victory: event.victory,
        };

        game.recordHighestWave(event.survivedWaves);
        game.grantPassivePoints(passivePointsEarned);

        // Unlock the next stage explicitly on victory (regardless of
        // highestWave thresholds) then evaluate any condition-based
        // unlocks on top.
        const newlyUnlockedIds = new Set<string>();
        if (event.victory && event.stageId) {
          const next = stageManager.markStageCompleted(event.stageId);
          if (next) newlyUnlockedIds.add(next);
        }
        for (const id of stageManager.evaluateUnlocks()) {
          newlyUnlockedIds.add(id);
        }
        newlyUnlockedStages.value = Array.from(newlyUnlockedIds).map((id) => {
          const stage = stageManager.getStage(id);
          return stage?.name ?? id;
        });
        visible.value = true;
      });
    });

    const handleContinue = (): void => {
      visible.value = false;
      newlyUnlockedStages.value = [];
      // Reset Vue run state first so the UI is already in "lobby" mode before
      // Phaser's synchronous shutdown cascade runs (prevents stale HUD flicker).
      runSession.endRun();
      // Signal Phaser to stop the RunScene. This is last so that if the shutdown
      // throws unexpectedly, the Vue state is already clean and won't be left in
      // a broken "still in run" state.
      try {
        bridge.emit({ type: "cmd:return-to-lobby" });
      } catch (err) {
        console.error("RunResultModal: cmd:return-to-lobby handler threw", err);
      }
    };

    const rarityLabel: Record<string, string> = {
      common: "Common",
      uncommon: "Uncommon",
      rare: "Rare",
      epic: "Epic",
      legendary: "Legendary",
    };

    return () => {
      if (!visible.value) return null;

      const {
        survivedWaves,
        items,
        gold,
        diamonds,
        passivePointsEarned,
        victory,
      } = summary.value;
      const unlocked = newlyUnlockedStages.value;

      return (
        <div class={overlayStyle}>
          <div class={panelStyle}>
            {/* ── Header ── */}
            <div class={headerStyle}>
              {victory ? (
                <div class={victoryBadgeStyle}>★ VICTORY!</div>
              ) : (
                <div class={defeatedBadgeStyle}>☠ RUN ENDED</div>
              )}
              <h2 class={titleStyle}>
                {victory ? "Stage Cleared" : "Battle Report"}
              </h2>

              <div class={waveBadgeStyle}>
                <span class={waveLabelStyle}>
                  {victory ? "Waves Cleared" : "Waves Survived"}
                </span>
                <span class={waveCountStyle}>{survivedWaves}</span>
              </div>
            </div>

            {/* ── Loot summary ── */}
            <div class={sectionStyle}>
              <h3 class={sectionTitleStyle}>Loot Collected</h3>

              {/* Currency row */}
              <div class={currencyRowStyle}>
                <div class={currencyChipStyle(colors.gold)}>
                  <span class={currencyIconStyle}>⚙</span>
                  <span class={currencyValueStyle}>{gold}</span>
                  <span class={currencyLabelStyle}>Gold</span>
                </div>
                <div class={currencyChipStyle(colors.diamond)}>
                  <span class={currencyIconStyle}>◆</span>
                  <span class={currencyValueStyle}>{diamonds}</span>
                  <span class={currencyLabelStyle}>Diamonds</span>
                </div>
                {passivePointsEarned > 0 && (
                  <div class={currencyChipStyle("#d4a548")}>
                    <span class={currencyIconStyle}>✦</span>
                    <span class={currencyValueStyle}>+{passivePointsEarned}</span>
                    <span class={currencyLabelStyle}>Skill Pts</span>
                  </div>
                )}
              </div>

              {/* Items */}
              {items.length > 0 ? (
                <div class={itemsGridStyle}>
                  {items.map((item, i) => {
                    const pal = rarityPalette[item.rarity];
                    return (
                      <div key={`${item.id}-${i}`} class={itemCardStyle(pal.bg, pal.glow)}>
                        <span class={itemRarityStyle(pal.fg)}>
                          {rarityLabel[item.rarity]}
                        </span>
                        <span class={itemNameStyle}>{item.baseId.replace(/_/g, " ")}</span>
                        <span class={itemSlotStyle}>{item.slot}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p class={emptyLootStyle}>No items found — defeat bosses to earn loot!</p>
              )}
            </div>

            {/* ── Newly unlocked stages ── */}
            {unlocked.length > 0 && (
              <div class={unlockedSectionStyle}>
                <h3 class={sectionTitleStyle}>New Stage Unlocked!</h3>
                {unlocked.map((name) => (
                  <div key={name} class={unlockedStageStyle}>
                    <span>⚔</span>
                    <span>{name}</span>
                  </div>
                ))}
              </div>
            )}

            {/* ── CTA ── */}
            <button
              type="button"
              class={continueButtonStyle}
              onClick={handleContinue}
            >
              Return to Camp
            </button>
          </div>
        </div>
      );
    };
  },
});

// ─── Styles ──────────────────────────────────────────────────────────────────

const overlayStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.modal,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "rgba(8, 4, 2, 0.93)",
  backdropFilter: "blur(6px)",
  padding: spacing.lg,
  overflowY: "auto",
});

const panelStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.xl,
  width: "100%",
  maxWidth: "520px",
  padding: spacing.xxl,
  background: colors.bgPanel,
  border: `1px solid ${colors.borderStrong}`,
  borderRadius: radius.xl,
  boxShadow: shadow.floating,
});

const headerStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.md,
  textAlign: "center",
  width: "100%",
});

const defeatedBadgeStyle = css({
  padding: `${spacing.xs} ${spacing.xl}`,
  background: `linear-gradient(135deg, #6b0f0f, #a01b1b)`,
  borderRadius: radius.pill,
  fontSize: fontSize.xs,
  fontWeight: 900,
  letterSpacing: "0.25em",
  color: "#ffcccc",
  boxShadow: `0 0 20px rgba(160, 27, 27, 0.5)`,
  textTransform: "uppercase" as const,
});

const victoryBadgeStyle = css({
  padding: `${spacing.xs} ${spacing.xl}`,
  background: `linear-gradient(135deg, #8b4f10, ${colors.gold})`,
  borderRadius: radius.pill,
  fontSize: fontSize.xs,
  fontWeight: 900,
  letterSpacing: "0.25em",
  color: colors.stoneDark,
  boxShadow: `0 0 24px rgba(212, 165, 72, 0.6)`,
  textTransform: "uppercase" as const,
});

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xxl,
  fontWeight: 900,
  color: colors.parchment,
  letterSpacing: "0.04em",
  textShadow: `0 2px 16px rgba(212, 165, 72, 0.4)`,
});

const waveBadgeStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.xxs,
  padding: `${spacing.md} ${spacing.xxl}`,
  background: `linear-gradient(135deg, rgba(212,165,72,0.15), rgba(212,165,72,0.05))`,
  border: `1px solid ${colors.borderStrong}`,
  borderRadius: radius.lg,
  minWidth: "140px",
});

const waveLabelStyle = css({
  fontSize: fontSize.xs,
  color: colors.textMuted,
  letterSpacing: "0.1em",
  textTransform: "uppercase" as const,
  fontWeight: 600,
});

const waveCountStyle = css({
  fontSize: fontSize.hero,
  fontWeight: 900,
  color: colors.gold,
  lineHeight: 1,
  textShadow: shadow.glow(colors.accentSoft),
});

const sectionStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
  width: "100%",
});

const sectionTitleStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  fontWeight: 700,
  color: colors.textMuted,
  letterSpacing: "0.15em",
  textTransform: "uppercase" as const,
  borderBottom: `1px solid ${colors.border}`,
  paddingBottom: spacing.sm,
});

const currencyRowStyle = css({
  display: "flex",
  gap: spacing.md,
  justifyContent: "center",
});

const currencyChipStyle = (color: string) =>
  css({
    display: "flex",
    alignItems: "center",
    gap: spacing.xs,
    padding: `${spacing.sm} ${spacing.lg}`,
    background: `rgba(0,0,0,0.3)`,
    border: `1px solid ${color}44`,
    borderRadius: radius.pill,
    minWidth: "110px",
    justifyContent: "center",
  });

const currencyIconStyle = css({
  fontSize: fontSize.md,
});

const currencyValueStyle = css({
  fontSize: fontSize.lg,
  fontWeight: 900,
  color: colors.text,
});

const currencyLabelStyle = css({
  fontSize: fontSize.xs,
  color: colors.textMuted,
  textTransform: "uppercase" as const,
  letterSpacing: "0.08em",
});

const itemsGridStyle = css({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))",
  gap: spacing.sm,
});

const itemCardStyle = (bg: string, glow: string) =>
  css({
    display: "flex",
    flexDirection: "column",
    gap: spacing.xxs,
    padding: spacing.md,
    background: bg,
    border: `1px solid ${glow}`,
    borderRadius: radius.md,
    boxShadow: `0 0 8px ${glow}`,
  });

const itemRarityStyle = (fg: string) =>
  css({
    fontSize: "9px",
    fontWeight: 900,
    letterSpacing: "0.18em",
    color: fg,
    textTransform: "uppercase" as const,
    opacity: 0.9,
  });

const itemNameStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: colors.text,
  textTransform: "capitalize" as const,
  lineHeight: 1.3,
});

const itemSlotStyle = css({
  fontSize: "9px",
  color: colors.textDim,
  textTransform: "uppercase" as const,
  letterSpacing: "0.1em",
});

const emptyLootStyle = css({
  fontSize: fontSize.sm,
  color: colors.textDim,
  textAlign: "center",
  padding: spacing.lg,
  fontStyle: "italic",
});

const unlockedSectionStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
  width: "100%",
  padding: spacing.md,
  background: `rgba(110,167,74,0.1)`,
  border: `1px solid rgba(110,167,74,0.4)`,
  borderRadius: radius.lg,
});

const unlockedStageStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.sm,
  fontSize: fontSize.sm,
  fontWeight: 700,
  color: "#6ea74a",
  letterSpacing: "0.06em",
});

const continueButtonStyle = css({
  padding: `${spacing.md} ${spacing.xxxl}`,
  background: `linear-gradient(135deg, #6b3a0f, ${colors.gold})`,
  borderRadius: radius.pill,
  fontSize: fontSize.sm,
  fontWeight: 900,
  letterSpacing: "0.12em",
  textTransform: "uppercase" as const,
  color: colors.stoneDark,
  cursor: "pointer",
  boxShadow: `0 0 24px rgba(212, 165, 72, 0.4)`,
  transition: `transform ${transition.fast}, box-shadow ${transition.fast}`,
  "&:hover": {
    transform: "translateY(-2px)",
    boxShadow: `0 0 36px rgba(212, 165, 72, 0.6)`,
  },
  "&:active": {
    transform: "translateY(0)",
  },
});
