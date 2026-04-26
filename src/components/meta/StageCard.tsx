import { defineComponent, type PropType } from "vue";
import { css } from "@emotion/css";
import type { StageConfig } from "@/types/stages";
import type { StageId } from "@/types/ids";
import { colors, fontSize, radius, shadow, spacing, transition } from "@/styles/tokens";

export const StageCard = defineComponent({
  name: "StageCard",
  props: {
    stage: {
      type: Object as PropType<StageConfig>,
      required: true,
    },
    unlocked: {
      type: Boolean,
      default: false,
    },
    selected: {
      type: Boolean,
      default: false,
    },
  },
  emits: {
    select: (_id: StageId) => true,
  },
  setup(props, { emit }) {
    const handleClick = (): void => {
      if (props.unlocked) emit("select", props.stage.id);
    };

    const unlockHint = (): string => {
      const cond = props.stage.unlockCondition;
      if (!cond) return "";
      if ("highestWave" in cond) return `Reach wave ${cond.highestWave}`;
      return "Complete previous stage";
    };

    return () => {
      const { stage, unlocked, selected } = props;
      return (
        <button
          type="button"
          class={cardStyle(unlocked, selected)}
          onClick={handleClick}
          disabled={!unlocked}
        >
          <div class={thumbnailStyle(unlocked)}>
            {unlocked ? (
              <span class={thumbnailIconStyle}>⚔</span>
            ) : (
              <span class={thumbnailIconStyle}>🔒</span>
            )}
          </div>

          <div class={infoStyle}>
            <span class={nameStyle(unlocked)}>{stage.name}</span>
            <span class={descStyle}>{stage.description}</span>

            <div class={metaRowStyle}>
              <span class={wavePillStyle(unlocked)}>
                {stage.waveCount} Waves
              </span>
              {!unlocked && (
                <span class={lockHintStyle}>{unlockHint()}</span>
              )}
            </div>
          </div>

          {selected && unlocked && (
            <div class={selectedBadgeStyle}>SELECTED</div>
          )}
        </button>
      );
    };
  },
});

// ─── Styles ──────────────────────────────────────────────────────────────────

const cardStyle = (unlocked: boolean, selected: boolean) =>
  css({
    display: "flex",
    alignItems: "center",
    gap: spacing.md,
    width: "100%",
    padding: spacing.md,
    background: selected
      ? `linear-gradient(135deg, rgba(212,165,72,0.18), rgba(212,165,72,0.06))`
      : unlocked
        ? `rgba(36, 25, 15, 0.9)`
        : `rgba(20, 16, 10, 0.6)`,
    border: selected
      ? `1px solid ${colors.borderStrong}`
      : `1px solid ${colors.border}`,
    borderRadius: radius.lg,
    textAlign: "left",
    cursor: unlocked ? "pointer" : "not-allowed",
    opacity: unlocked ? 1 : 0.55,
    transition: `transform ${transition.fast}, box-shadow ${transition.fast}`,
    boxShadow: selected ? shadow.glow(colors.accentSoft) : "none",
    position: "relative",
    "&:hover:not(:disabled)": {
      transform: "translateY(-2px)",
      boxShadow: shadow.glow(colors.accentSoft),
    },
    "&:active:not(:disabled)": {
      transform: "translateY(0)",
    },
  });

const thumbnailStyle = (unlocked: boolean) =>
  css({
    flexShrink: 0,
    width: "48px",
    height: "48px",
    borderRadius: radius.md,
    background: unlocked
      ? `linear-gradient(135deg, rgba(212,165,72,0.3), rgba(100,70,30,0.4))`
      : `rgba(50,40,30,0.5)`,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    border: `1px solid ${unlocked ? colors.borderStrong : colors.border}`,
  });

const thumbnailIconStyle = css({
  fontSize: "22px",
});

const infoStyle = css({
  flex: 1,
  display: "flex",
  flexDirection: "column",
  gap: spacing.xxs,
  minWidth: 0,
});

const nameStyle = (unlocked: boolean) =>
  css({
    fontSize: fontSize.md,
    fontWeight: 700,
    color: unlocked ? colors.text : colors.textMuted,
    lineHeight: 1.2,
  });

const descStyle = css({
  fontSize: fontSize.xs,
  color: colors.textDim,
  lineHeight: 1.4,
  overflow: "hidden",
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
});

const metaRowStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.sm,
  marginTop: spacing.xxs,
});

const wavePillStyle = (unlocked: boolean) =>
  css({
    padding: `${spacing.xxs} ${spacing.sm}`,
    background: unlocked ? `rgba(212,165,72,0.15)` : `rgba(100,90,70,0.2)`,
    border: `1px solid ${unlocked ? colors.border : "transparent"}`,
    borderRadius: radius.pill,
    fontSize: fontSize.xs,
    color: unlocked ? colors.accent : colors.textDim,
    fontWeight: 600,
    letterSpacing: "0.06em",
  });

const lockHintStyle = css({
  fontSize: fontSize.xs,
  color: colors.textDim,
  fontStyle: "italic",
});

const selectedBadgeStyle = css({
  position: "absolute",
  top: spacing.sm,
  right: spacing.sm,
  padding: `${spacing.xxs} ${spacing.sm}`,
  background: `linear-gradient(135deg, ${colors.gold}, #a97728)`,
  borderRadius: radius.pill,
  fontSize: "9px",
  fontWeight: 900,
  letterSpacing: "0.14em",
  color: colors.stoneDark,
});
