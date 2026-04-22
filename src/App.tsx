import { defineComponent } from "vue";
import { css } from "@emotion/css";
import { colors, fontSize, spacing } from "@/styles/tokens";

const App = defineComponent({
  name: "App",
  setup() {
    return () => (
      <div class={rootStyle}>
        <div class={placeholderStyle}>
          <div class={titleStyle}>Gem Survivor</div>
          <div class={subtitleStyle}>Scaffolding ready — M0 + M1 complete.</div>
        </div>
      </div>
    );
  },
});

export default App;

const rootStyle = css({
  position: "fixed",
  inset: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: `radial-gradient(ellipse at center, ${colors.bgElevated} 0%, ${colors.bg} 80%)`,
  color: colors.text,
});

const placeholderStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.sm,
  padding: spacing.xl,
  textAlign: "center",
});

const titleStyle = css({
  fontSize: fontSize.hero,
  fontWeight: 700,
  letterSpacing: "0.04em",
  background: `linear-gradient(135deg, ${colors.accent}, ${colors.diamond})`,
  WebkitBackgroundClip: "text",
  WebkitTextFillColor: "transparent",
  backgroundClip: "text",
});

const subtitleStyle = css({
  fontSize: fontSize.sm,
  color: colors.textMuted,
});
