import { defineComponent } from "vue";
import { css } from "@emotion/css";
import { colors, fontSize, radius, spacing } from "@/styles/tokens";

export const CharacterUpgradesView = defineComponent({
  name: "CharacterUpgradesView",
  setup() {
    return () => (
      <div class={containerStyle}>
        <div class={headerStyle}>
          <h1 class={titleStyle}>Upgrades</h1>
        </div>

        <div class={comingSoonStyle}>
          <span class={comingSoonIconStyle}>⭐</span>
          <h2 class={comingSoonTitleStyle}>Passive Skill Tree — M9</h2>
          <p class={comingSoonDescStyle}>
            Invest Passive Points earned from runs into permanent upgrades.
            Unlock powerful passive bonuses across four tiers of abilities.
          </p>
          <div class={previewGridStyle}>
            {Array.from({ length: 9 }).map((_, i) => (
              <div key={i} class={nodePreviewStyle(i === 0)}>
                <span class={nodeIconStyle}>{i === 0 ? "⚔" : "🔒"}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  },
});

// ─── Styles ──────────────────────────────────────────────────────────────────

const containerStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.lg,
  padding: `${spacing.lg} ${spacing.lg} calc(env(safe-area-inset-bottom, 0px) + 90px)`,
  overflowY: "auto",
  height: "100%",
  boxSizing: "border-box",
});

const headerStyle = css({
  paddingTop: spacing.xl,
});

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xl,
  fontWeight: 900,
  color: colors.parchment,
  letterSpacing: "0.04em",
  textShadow: `0 2px 12px rgba(212,165,72,0.3)`,
});

const comingSoonStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.lg,
  flex: 1,
  padding: spacing.xxl,
  background: `rgba(20,16,10,0.4)`,
  border: `1px dashed ${colors.border}`,
  borderRadius: radius.xl,
  textAlign: "center",
});

const comingSoonIconStyle = css({
  fontSize: "48px",
  opacity: 0.6,
});

const comingSoonTitleStyle = css({
  margin: 0,
  fontSize: fontSize.lg,
  fontWeight: 700,
  color: colors.textMuted,
});

const comingSoonDescStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  color: colors.textDim,
  lineHeight: 1.6,
  maxWidth: "300px",
});

const previewGridStyle = css({
  display: "grid",
  gridTemplateColumns: "repeat(3, 1fr)",
  gap: spacing.md,
  opacity: 0.35,
  marginTop: spacing.md,
});

const nodePreviewStyle = (first: boolean) =>
  css({
    width: "48px",
    height: "48px",
    borderRadius: radius.md,
    background: first
      ? `linear-gradient(135deg, rgba(212,165,72,0.3), rgba(212,165,72,0.1))`
      : `rgba(40,30,20,0.5)`,
    border: `1px solid ${first ? colors.borderStrong : colors.border}`,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    margin: "0 auto",
  });

const nodeIconStyle = css({
  fontSize: fontSize.lg,
});
