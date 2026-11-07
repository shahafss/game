import { defineComponent, ref } from "vue"
import { css } from "@emotion/css"
import { useGameState } from "@/composables/useGameState"
import { RunItemsList } from "@/components/game/RunItemsList"
import { resumeRun, surrenderRun } from "@/composables/useRunSync"
import { getSkillDefinitionByKey } from "@/data/skills.catalog"
import type { ActiveCardDefinition, PassiveCardDefinition } from "@/types/skills"
import { formatStageTime } from "@/data/stageClock.rules"
import { colors, fontSize, radius, shadow, spacing, transition, zIndex } from "@/styles/tokens"

export const ResumeRunModal = defineComponent({
  name: "ResumeRunModal",
  setup() {
    const gameState = useGameState()
    // Set while the server is asked, so a second tap sends nothing.
    const busy = ref(false)
    const errorMessage = ref<string | null>(null)

    // Asks the server first; useRunSync starts Phaser from the stored snapshot on its yes.
    const handleResume = async (): Promise<void> => {
      if (busy.value) return
      busy.value = true
      errorMessage.value = null
      try {
        const outcome = await resumeRun()
        if (!outcome.ok) errorMessage.value = outcome.message
      } finally {
        busy.value = false
      }
    }

    // The server grants the collected gold and the stage-time XP; this dialog grants nothing.
    const handleSurrender = async (): Promise<void> => {
      if (busy.value) return
      busy.value = true
      errorMessage.value = null
      try {
        const outcome = await surrenderRun()
        if (!outcome.ok) errorMessage.value = outcome.message
      } finally {
        busy.value = false
      }
    }

    return () => {
      const activeRun = gameState.state.activeRun
      if (!activeRun) return null

      const uniqueUpgrades = [...new Set(activeRun.activeUpgrades)]
        .map((key) => getSkillDefinitionByKey(key))
        .filter(
          (def): def is ActiveCardDefinition | PassiveCardDefinition =>
            def !== undefined && def.kind !== "fallback"
        )

      return (
        <div class={overlayStyle} data-testid="resume-run-modal">
          <div class={panelStyle}>
            <div class={headerStyle}>
              <span class={iconStyle}>⚔</span>
              <h2 class={titleStyle}>RUN IN PROGRESS</h2>
            </div>

            <p class={subtitleStyle}>
              You have an unfinished run. Would you like to continue or collect your loot?
            </p>

            <div class={statsGridStyle}>
              <div class={statItemStyle}>
                <span class={statLabelStyle}>Time</span>
                <span class={statValueStyle}>{formatStageTime(activeRun.stageTimeMs)}</span>
              </div>
              <div class={statItemStyle}>
                <span class={statLabelStyle}>Level</span>
                <span class={statValueStyle}>{activeRun.currentLevel}</span>
              </div>
              <div class={statItemStyle}>
                <span class={statLabelStyle}>Gold</span>
                <span class={statValueStyle} style={{ color: colors.gold }}>
                  {activeRun.collectedGold}
                </span>
              </div>
              <div class={statItemStyle}>
                <span class={statLabelStyle}>Kills</span>
                <span class={statValueStyle}>{activeRun.kills}</span>
              </div>
            </div>

            {uniqueUpgrades.length > 0 && (
              <div class={skillsSectionStyle}>
                <h3 class={sectionTitleStyle}>Skills Acquired</h3>
                <div class={skillsListStyle}>
                  {uniqueUpgrades.map((def) => (
                    <span
                      key={def.cardKey}
                      class={skillChipStyle}
                      data-testid="resume-skill-chip"
                    >
                      <span data-testid="resume-skill-title">{def.title}</span>
                      <span class={skillDescStyle} data-testid="resume-skill-desc">
                        {def.description}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div class={skillsSectionStyle}>
              <h3 class={sectionTitleStyle}>Items Collected</h3>
              <RunItemsList
                items={activeRun.collectedLoot?.items ?? []}
                emptyText="No items yet — keep exploring!"
              />
            </div>

            {errorMessage.value !== null && (
              <p class={errorStyle} role="alert" data-testid="resume-run-error">
                {errorMessage.value}
              </p>
            )}

            <div class={actionsStyle}>
              <button
                type="button"
                class={resumeBtnStyle}
                onClick={handleResume}
                data-testid="resume-run-confirm"
              >
                ▶ Resume Run
              </button>
              <button
                type="button"
                class={surrenderBtnStyle}
                onClick={handleSurrender}
                data-testid="resume-run-surrender"
              >
                🏳 Surrender & Collect
              </button>
            </div>
          </div>
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const errorStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  lineHeight: 1.4,
  color: colors.warning,
  textAlign: "center",
})

const overlayStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.modal,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "rgba(8, 4, 2, 0.92)",
  backdropFilter: "blur(0.5rem)",
  padding: spacing.lg,
})

const panelStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.lg,
  width: "100%",
  maxWidth: "26.25rem",
  maxHeight: "100%",
  overflowY: "auto",
  padding: spacing.xxl,
  background: colors.bgPanel,
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.xl,
  boxShadow: shadow.floating,
})

const headerStyle = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: spacing.md,
})

const iconStyle = css({
  fontSize: "1.75rem",
  opacity: 0.85,
})

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xxl,
  fontWeight: 900,
  color: colors.gold,
  letterSpacing: "0.15em",
  textShadow: `0 0.125rem 1rem rgba(212,165,72,0.4)`,
})

const subtitleStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  color: colors.textMuted,
  textAlign: "center",
  lineHeight: 1.4,
})

const statsGridStyle = css({
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  gap: spacing.sm,
})

const statItemStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.xxs,
  padding: `${spacing.sm} ${spacing.md}`,
  background: "rgba(255,255,255,0.04)",
  border: `0.0625rem solid ${colors.border}`,
  borderRadius: radius.md,
})

const statLabelStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: colors.textDim,
  letterSpacing: "0.12em",
  textTransform: "uppercase",
})

const statValueStyle = css({
  fontSize: fontSize.lg,
  fontWeight: 900,
  color: colors.parchment,
})

const skillsSectionStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xs,
})

const sectionTitleStyle = css({
  margin: 0,
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: colors.textMuted,
  letterSpacing: "0.15em",
  textTransform: "uppercase",
  borderBottom: `0.125rem solid ${colors.border}`,
  paddingBottom: spacing.xs,
})

const skillsListStyle = css({
  display: "flex",
  flexWrap: "wrap",
  gap: spacing.xs,
})

const skillChipStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xxs,
  padding: `${spacing.xxs} ${spacing.sm}`,
  background: "rgba(212,165,72,0.12)",
  border: `0.0625rem solid rgba(212,165,72,0.35)`,
  borderRadius: radius.lg,
  fontSize: fontSize.xs,
  fontWeight: 600,
  color: colors.accent,
})

const skillDescStyle = css({
  fontWeight: 400,
  color: colors.textMuted,
  lineHeight: 1.3,
})

const actionsStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
})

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
  "&:hover": { transform: "translateY(-0.125rem)" },
  "&:active": { transform: "translateY(0)" },
})

const resumeBtnStyle = css(baseBtnStyle, {
  background: `linear-gradient(135deg, #3a6b18, #6aa143)`,
  border: `0.125rem solid #6aa143`,
  color: "#e8f5d8",
  boxShadow: `0 0 0.875rem rgba(106,161,67,0.35)`,
  "&:hover": {
    transform: "translateY(-0.125rem)",
    boxShadow: `0 0 1.375rem rgba(106,161,67,0.5)`,
  },
})

const surrenderBtnStyle = css(baseBtnStyle, {
  background: `rgba(60,10,10,0.6)`,
  border: `0.125rem solid rgba(160,27,27,0.6)`,
  color: "#ff9999",
  "&:hover": {
    transform: "translateY(-0.125rem)",
    background: `rgba(90,15,15,0.7)`,
    boxShadow: `0 0 1rem rgba(160,27,27,0.4)`,
  },
})
