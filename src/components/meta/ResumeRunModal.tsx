import { computed, defineComponent, ref, type Ref } from "vue"
import { css } from "@emotion/css"
import { useGameState } from "@/composables/useGameState"
import { RunItemsList } from "@/components/game/RunItemsList"
import { resumeRun, surrenderRun } from "@/composables/useRunSync"
import { AcquiredSkillIcons } from "@/components/game/acquiredSkills/AcquiredSkillIcons"
import { busySpinnerStyle } from "@/components/shared/busySpinner"
import { acquiredSkillsOf } from "@/components/game/acquiredSkills/acquiredSkills"
import { formatStageTime } from "@/data/stageClock.rules"
import { colors, fontSize, radius, shadow, spacing, transition, zIndex } from "@/styles/tokens"

interface BusyLabels {
  idleLabel: string
  busyLabel: string
  busy: boolean
  labelTestId: string
  spinnerTestId: string
}

// Both labels share one grid cell, so the button keeps its size while it is busy.
const renderBusyLabels = ({
  idleLabel,
  busyLabel,
  busy,
  labelTestId,
  spinnerTestId,
}: BusyLabels) => (
  <span class={labelsStyle}>
    <span
      class={labelStyle(!busy)}
      data-testid={labelTestId}
      aria-hidden={busy ? "true" : undefined}
    >
      {idleLabel}
    </span>
    <span
      class={labelStyle(busy)}
      data-testid={labelTestId}
      aria-hidden={busy ? undefined : "true"}
    >
      {busy ? (
        <span class={busySpinnerStyle} data-testid={spinnerTestId} aria-hidden="true" />
      ) : null}
      {busyLabel}
    </span>
  </span>
)

export const ResumeRunModal = defineComponent({
  name: "ResumeRunModal",
  setup() {
    const gameState = useGameState()
    // Names the pressed button while the server is asked; while set, both buttons are locked, so a
    // second tap on either sends nothing.
    const busyAction: Ref<"resume" | "surrender" | null> = ref(null)
    const errorMessage = ref<string | null>(null)

    // Asks the server first; useRunSync starts Phaser from the stored snapshot on its yes.
    const handleResume = async (): Promise<void> => {
      if (busyAction.value !== null) return
      busyAction.value = "resume"
      errorMessage.value = null
      try {
        const outcome = await resumeRun()
        if (!outcome.ok) errorMessage.value = outcome.message
      } finally {
        busyAction.value = null
      }
    }

    // The server grants the collected gold and the stage-time XP; this dialog grants nothing.
    const handleSurrender = async (): Promise<void> => {
      if (busyAction.value !== null) return
      busyAction.value = "surrender"
      errorMessage.value = null
      try {
        const outcome = await surrenderRun()
        if (!outcome.ok) errorMessage.value = outcome.message
      } finally {
        busyAction.value = null
      }
    }

    // The saved upgrades repeat a key per level; the view model counts them into levels
    const acquiredSkills = computed(() =>
      acquiredSkillsOf(gameState.state.activeRun?.activeUpgrades ?? [])
    )

    // No-op: lets iOS Safari deliver taps on empty areas as clicks, so the icon tooltip's document
    // click listener can close it (no visual change)
    const ignoreClick = (): void => undefined

    return () => {
      const activeRun = gameState.state.activeRun
      if (!activeRun) return null

      return (
        <div class={overlayStyle} data-testid="resume-run-modal" onClick={ignoreClick}>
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

            {acquiredSkills.value.length > 0 && (
              <div class={skillsSectionStyle}>
                <h3 class={sectionTitleStyle}>Skills Acquired</h3>
                <AcquiredSkillIcons skills={acquiredSkills.value} />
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
                disabled={busyAction.value !== null}
                aria-busy={busyAction.value === "resume" ? "true" : undefined}
                data-testid="resume-run-confirm"
              >
                {renderBusyLabels({
                  idleLabel: "▶ Resume Run",
                  busyLabel: "Resuming…",
                  busy: busyAction.value === "resume",
                  labelTestId: "resume-run-confirm-label",
                  spinnerTestId: "resume-run-confirm-spinner",
                })}
              </button>
              <button
                type="button"
                class={surrenderBtnStyle}
                onClick={handleSurrender}
                disabled={busyAction.value !== null}
                aria-busy={busyAction.value === "surrender" ? "true" : undefined}
                data-testid="resume-run-surrender"
              >
                {renderBusyLabels({
                  idleLabel: "🏳 Surrender & Collect",
                  busyLabel: "Surrendering…",
                  busy: busyAction.value === "surrender",
                  labelTestId: "resume-run-surrender-label",
                  spinnerTestId: "resume-run-surrender-spinner",
                })}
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

const actionsStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
})

const labelsStyle = css({
  display: "grid",
})

// Both labels sit in the same grid cell; the inactive one is hidden but still takes its room.
const labelStyle = (active: boolean) =>
  css({
    gridArea: "1 / 1",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    // The spinner is taller than the text line; both labels get its height so the button keeps its size.
    minHeight: fontSize.lg,
    visibility: active ? "visible" : "hidden",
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
  "&:hover:not(:disabled)": { transform: "translateY(-0.125rem)" },
  "&:active:not(:disabled)": { transform: "translateY(0)" },
  "&:disabled": { cursor: "progress" },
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
