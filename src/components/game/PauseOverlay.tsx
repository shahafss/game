import { defineComponent, ref, onMounted } from "vue";
import { css } from "@emotion/css";
import { useBridge } from "@/composables/useBridge";
import { getSkillDefinition } from "@/data/skills.catalog";
import { rarityPalette } from "@/styles/tokens";
import { colors, fontSize, radius, shadow, spacing, transition, zIndex } from "@/styles/tokens";

interface AcquiredSkill {
  cardKey: string;
  title: string;
  description: string;
  rarity: string;
}

/**
 * PauseOverlay — always mounted, shows itself when run:paused fires.
 *
 * Tracks acquired skills via run:levelup-applied events so the skill
 * list persists across multiple pause sessions within a run.
 *
 * Buttons:
 *   Resume   → cmd:resume  (Phaser unpauses, overlay hides)
 *   Restart  → cmd:restart-run (Phaser restarts from wave 1)
 *   Surrender → cmd:end-run (ends run with current loot, returns to lobby)
 */
export const PauseOverlay = defineComponent({
  name: "PauseOverlay",
  setup() {
    const bridge = useBridge();
    const visible = ref(false);
    const acquiredSkills = ref<AcquiredSkill[]>([]);

    onMounted(() => {
      bridge.on("run:paused", () => {
        visible.value = true;
      });

      bridge.on("run:resumed", () => {
        visible.value = false;
      });

      // Reset skill list when a fresh run starts.
      bridge.on("run:started", () => {
        acquiredSkills.value = [];
        visible.value = false;
      });

      // Track every skill card the player picks.
      bridge.on("run:levelup-applied", (e) => {
        const def = getSkillDefinition(e.cardKey);
        if (!def) return;
        acquiredSkills.value.push({
          cardKey: def.cardKey,
          title: def.title,
          description: def.description,
          rarity: def.rarity,
        });
      });

      bridge.on("run:ended", () => {
        visible.value = false;
      });
    });

    const handleResume = (): void => {
      bridge.emit({ type: "cmd:resume" });
    };

    const handleRestart = (): void => {
      visible.value = false;
      acquiredSkills.value = [];
      try {
        bridge.emit({ type: "cmd:restart-run" });
      } catch (err) {
        console.error("PauseOverlay: cmd:restart-run handler threw", err);
      }
    };

    const handleSurrender = (): void => {
      visible.value = false;
      acquiredSkills.value = [];
      // cmd:end-run triggers RunScene.endRun() → run:ended → RunResultModal
      try {
        bridge.emit({ type: "cmd:end-run" });
      } catch (err) {
        console.error("PauseOverlay: cmd:end-run handler threw", err);
      }
    };

    return () => {
      if (!visible.value) return null;

      return (
        <div class={overlayStyle}>
          <div class={panelStyle}>
            {/* ── Header ── */}
            <div class={headerStyle}>
              <span class={pauseIconStyle}>⏸</span>
              <h2 class={titleStyle}>PAUSED</h2>
            </div>

            {/* ── Acquired Skills ── */}
            <div class={sectionStyle}>
              <h3 class={sectionTitleStyle}>Skills Acquired</h3>
              {acquiredSkills.value.length === 0 ? (
                <p class={emptySkillsStyle}>No skills yet — keep fighting!</p>
              ) : (
                <div class={skillsListStyle}>
                  {acquiredSkills.value.map((skill, i) => {
                    const pal = rarityPalette[skill.rarity as keyof typeof rarityPalette]
                      ?? rarityPalette.common;
                    return (
                      <div key={`${skill.cardKey}-${i}`} class={skillRowStyle(pal.bg, pal.glow)}>
                        <span class={skillRarityDotStyle(pal.fg)} />
                        <div class={skillTextStyle}>
                          <span class={skillTitleStyle}>{skill.title}</span>
                          <span class={skillDescStyle}>{skill.description}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* ── Actions ── */}
            <div class={actionsStyle}>
              <button
                type="button"
                class={resumeBtnStyle}
                onClick={handleResume}
              >
                ▶ Resume
              </button>

              <button
                type="button"
                class={restartBtnStyle}
                onClick={handleRestart}
              >
                ↺ Restart
              </button>

              <button
                type="button"
                class={surrenderBtnStyle}
                onClick={handleSurrender}
              >
                🏳 Surrender
              </button>
            </div>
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
  background: "rgba(8, 4, 2, 0.88)",
  backdropFilter: "blur(8px)",
  padding: spacing.lg,
});

const panelStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xl,
  width: "100%",
  maxWidth: "420px",
  padding: spacing.xxl,
  background: colors.bgPanel,
  border: `1px solid ${colors.borderStrong}`,
  borderRadius: radius.xl,
  boxShadow: shadow.floating,
});

const headerStyle = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: spacing.md,
});

const pauseIconStyle = css({
  fontSize: "28px",
  opacity: 0.8,
});

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xxl,
  fontWeight: 900,
  color: colors.parchment,
  letterSpacing: "0.2em",
  textShadow: `0 2px 16px rgba(212,165,72,0.35)`,
});

const sectionStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
});

const sectionTitleStyle = css({
  margin: 0,
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: colors.textMuted,
  letterSpacing: "0.15em",
  textTransform: "uppercase",
  borderBottom: `1px solid ${colors.border}`,
  paddingBottom: spacing.xs,
});

const emptySkillsStyle = css({
  fontSize: fontSize.sm,
  color: colors.textDim,
  textAlign: "center",
  padding: spacing.md,
  fontStyle: "italic",
});

const skillsListStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xs,
  maxHeight: "240px",
  overflowY: "auto",
  paddingRight: spacing.xs,
});

const skillRowStyle = (bg: string, glow: string) =>
  css({
    display: "flex",
    alignItems: "center",
    gap: spacing.md,
    padding: `${spacing.sm} ${spacing.md}`,
    background: bg,
    border: `1px solid ${glow}`,
    borderRadius: radius.md,
    boxShadow: `0 0 6px ${glow}`,
  });

const skillRarityDotStyle = (color: string) =>
  css({
    width: "8px",
    height: "8px",
    borderRadius: "50%",
    background: color,
    flexShrink: 0,
    boxShadow: `0 0 6px ${color}`,
  });

const skillTextStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: "1px",
  minWidth: 0,
});

const skillTitleStyle = css({
  fontSize: fontSize.sm,
  fontWeight: 700,
  color: colors.text,
});

const skillDescStyle = css({
  fontSize: fontSize.xs,
  color: colors.textMuted,
  lineHeight: 1.3,
});

const actionsStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
});

const baseBtnStyle = css({
  width: "100%",
  padding: `${spacing.md} ${spacing.xl}`,
  borderRadius: radius.lg,
  fontSize: fontSize.sm,
  fontWeight: 900,
  letterSpacing: "0.1em",
  textTransform: "uppercase",
  cursor: "pointer",
  transition: `transform ${transition.fast}, box-shadow ${transition.fast}`,
  "&:hover": { transform: "translateY(-1px)" },
  "&:active": { transform: "translateY(0)" },
});

const resumeBtnStyle = css(baseBtnStyle, {
  background: `linear-gradient(135deg, #3a6b18, #6aa143)`,
  border: `1px solid #6aa143`,
  color: "#e8f5d8",
  boxShadow: `0 0 14px rgba(106,161,67,0.35)`,
  "&:hover": {
    transform: "translateY(-1px)",
    boxShadow: `0 0 22px rgba(106,161,67,0.5)`,
  },
});

const restartBtnStyle = css(baseBtnStyle, {
  background: `rgba(36,25,15,0.8)`,
  border: `1px solid ${colors.borderStrong}`,
  color: colors.text,
  "&:hover": {
    transform: "translateY(-1px)",
    background: `rgba(60,45,25,0.9)`,
  },
});

const surrenderBtnStyle = css(baseBtnStyle, {
  background: `rgba(60,10,10,0.6)`,
  border: `1px solid rgba(160,27,27,0.6)`,
  color: "#ff9999",
  "&:hover": {
    transform: "translateY(-1px)",
    background: `rgba(90,15,15,0.7)`,
    boxShadow: `0 0 16px rgba(160,27,27,0.4)`,
  },
});
