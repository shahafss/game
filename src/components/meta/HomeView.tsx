import { computed, defineComponent, onMounted, ref } from "vue"
import { css } from "@emotion/css"
import { useStageManager } from "@/composables/useStageManager"
import { startRun, useRunSync } from "@/composables/useRunSync"
import { refreshLobby } from "@/composables/useLobbyRefresh"
import { useGameState } from "@/composables/useGameState"
import { useAuth } from "@/composables/useAuth"
import type { Difficulty } from "@/types/stages"
import type { StageId } from "@/types/ids"
import { bestStageTimeFor } from "@/data/bestStageTimes.rules"
import { PlayerActionNotice } from "@/components/meta/PlayerActionNotice"
import { HeroSelectCarousel } from "@/components/meta/HeroSelectCarousel"
import { StageCard } from "@/components/meta/StageCard"
import { StagePickerModal } from "@/components/meta/StagePickerModal"
import { RunActiveElsewhereDialog } from "@/components/meta/RunActiveElsewhereDialog"
import { ResumeRunModal } from "@/components/meta/ResumeRunModal"
import { AccountButton } from "@/components/meta/AccountButton"
import { busySpinnerStyle } from "@/components/shared/busySpinner"
import { colors, fontSize, radius, shadow, spacing, transition } from "@/styles/tokens"

export const HomeView = defineComponent({
  name: "HomeView",
  setup() {
    const stageManager = useStageManager()
    const { notice, clearNotice, runActive, abandonActiveRunAndStart, dismissRunActive } =
      useRunSync()
    const gameState = useGameState()
    const { ready } = useAuth()

    // The Home view appears on launch and on every return to it: show what another device did
    onMounted(() => {
      void refreshLobby()
    })

    // Feature 042: the lobby shows one card, for the stage the server holds as selected, and START
    // follows it. Other stages are browsed in the picker, which changes the selection on Select.
    const selectedStageConfig = computed(() => stageManager.getStage(gameState.state.selectedStage))
    const canStart = computed(
      () => gameState.isReady.value && stageManager.isStageUnlocked(gameState.state.selectedStage)
    )

    const pickerOpen = ref(false)
    const openPicker = (): void => {
      pickerOpen.value = true
    }
    const closePicker = (): void => {
      pickerOpen.value = false
    }
    // The picker closes first; a refused request is shown under the card by the selection chain.
    const handlePickerSelect = (stageId: StageId): void => {
      pickerOpen.value = false
      void stageManager.selectStage(stageId)
    }

    const handleDifficulty = (difficulty: Difficulty): void => {
      void stageManager.selectDifficulty(difficulty)
    }

    // Set while a start request is on its way, so a second tap starts nothing.
    const starting = ref(false)
    const startError = ref<string | null>(null)

    const handleStartBattle = async (): Promise<void> => {
      const stageId = gameState.state.selectedStage
      if (!canStart.value || starting.value) return
      starting.value = true
      startError.value = null
      try {
        // The server run, its seed and the loadout the run plays with are useRunSync's. A run
        // that is already going opens its dialog (below), not an error.
        const outcome = await startRun({
          stageId,
          difficulty: stageManager.shownDifficulty.value,
        })
        if (!outcome.ok && outcome.kind !== "run-active") startError.value = outcome.message
      } finally {
        starting.value = false
      }
    }

    // Abandon retries the start; a refusal of that retry is shown like any start refusal.
    const handleAbandon = async (): Promise<void> => {
      const outcome = await abandonActiveRunAndStart()
      if (!outcome.ok && outcome.kind !== "run-active" && runActive.value === null) {
        startError.value = outcome.message
      }
    }

    return () => {
      return (
        <div class={containerStyle} data-testid="home-root">
          {/* The resume offer waits for auth to be ready (research R13) */}
          {gameState.state.activeRun !== null && ready.value && <ResumeRunModal />}

          {pickerOpen.value && (
            <StagePickerModal
              selectedStageId={gameState.state.selectedStage}
              onSelect={handlePickerSelect}
              onClose={closePicker}
            />
          )}

          {runActive.value !== null && (
            <RunActiveElsewhereDialog
              busy={runActive.value.busy}
              error={runActive.value.error}
              onCancel={dismissRunActive}
              onAbandon={handleAbandon}
            />
          )}

          <AccountButton />

          {/* The content scrolls when it is taller than the room; Start Battle stays pinned below. */}
          <div class={contentStyle} data-testid="home-content">
            <div class={heroSelectCarouselContainerStyle} data-tutorial-target="heroes">
              <HeroSelectCarousel />
            </div>
            <div
              class={stageCardContainerStyle}
              data-testid="lobby-stage-card"
              data-tutorial-target="stage"
              data-tutorial-avoid
            >
              {selectedStageConfig.value && (
                <StageCard
                  stage={selectedStageConfig.value}
                  unlocked={stageManager.isStageUnlocked(selectedStageConfig.value.id)}
                  openable
                  hardUnlocked={stageManager.isHardUnlocked(selectedStageConfig.value.id)}
                  selectedDifficulty={stageManager.shownDifficulty.value}
                  bestStageTimeMs={bestStageTimeFor(
                    gameState.state.bestStageTimes,
                    selectedStageConfig.value.id,
                    stageManager.shownDifficulty.value
                  )}
                  onDifficulty={handleDifficulty}
                  onOpen={openPicker}
                />
              )}
              <PlayerActionNotice scope="stage" />
            </div>
          </div>
          <div class={startWrapStyle} data-tutorial-target="start" data-tutorial-avoid>
            {startError.value !== null && (
              <p class={messageStyle} role="alert" data-testid="start-error">
                {startError.value}
              </p>
            )}
            {notice.value !== null && (
              <p class={messageStyle} role="status" data-testid="run-notice" onClick={clearNotice}>
                {notice.value}
              </p>
            )}
            <button
              type="button"
              class={startBtnStyle(canStart.value, starting.value)}
              disabled={!canStart.value || starting.value}
              aria-busy={starting.value ? "true" : undefined}
              onClick={handleStartBattle}
              data-testid="start-battle"
            >
              {/* Both labels share one grid cell, so the button keeps its size while starting. */}
              <span class={startBtnLabelsStyle}>
                <span
                  class={startBtnLabelStyle(!starting.value)}
                  data-testid="start-battle-label"
                  aria-hidden={starting.value ? "true" : undefined}
                >
                  <span class={startBtnIconBoxStyle}>⚔</span>
                  START BATTLE
                </span>
                <span
                  class={startBtnLabelStyle(starting.value)}
                  data-testid="start-battle-label"
                  aria-hidden={starting.value ? undefined : "true"}
                >
                  <span class={startBtnIconBoxStyle}>
                    {starting.value ? (
                      <span
                        class={busySpinnerStyle}
                        data-testid="start-battle-spinner"
                        aria-hidden="true"
                      />
                    ) : null}
                  </span>
                  STARTING…
                </span>
              </span>
            </button>
          </div>
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const containerStyle = css({
  display: "flex",
  alignItems: "center",
  flexDirection: "column",
  justifyContent: "space-around",
  padding: `${spacing.xl} ${spacing.md} ${spacing.md}`,
  height: "100%",
  boxSizing: "border-box",
  overflow: "hidden",
  position: "relative",
})

const contentStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  // flex-start plus auto margins on the children: centred when there is room, and the top stays
  // reachable when the content overflows (space-around would push it above the scroll start).
  justifyContent: "flex-start",
  gap: spacing.sm,
  flex: "1 1 auto",
  minHeight: 0,
  width: "100%",
  overflowY: "auto",
  overscrollBehavior: "contain",
})

const stageCardContainerStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
  marginTop: "auto",
  marginBottom: "auto",
  width: "100%",
  maxWidth: "26rem",
})

const heroSelectCarouselContainerStyle = css({
  marginTop: "auto",
  width: "100%",
})

const messageStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  lineHeight: 1.5,
  color: colors.warning,
  textAlign: "center",
})

const startWrapStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.sm,
  alignSelf: "center",
  maxWidth: "100%",
  flexShrink: 0,
  // Even, thin lit frame in the tutorial; the margin keeps the lobby's vertical room (xs + xs = sm).
  // border-box keeps the padding inside max-width 100%, so it cannot overflow a narrow column.
  boxSizing: "border-box",
  padding: spacing.xs,
  marginTop: spacing.xs,
  marginBottom: spacing.xs,
})

const startBtnStyle = (enabled: boolean, busy: boolean) =>
  css({
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: `${spacing.md} ${spacing.xxl}`,
    background: enabled ? `linear-gradient(135deg, #8b4f10, ${colors.gold})` : `rgba(50,40,30,0.4)`,
    border: `0.125rem solid ${enabled ? colors.gold : colors.border}`,
    borderRadius: radius.xl,
    fontSize: fontSize.md,
    fontWeight: 900,
    letterSpacing: "0.15em",
    textTransform: "uppercase",
    color: enabled ? colors.stoneDark : colors.textDim,
    cursor: busy ? "progress" : enabled ? "pointer" : "not-allowed",
    boxShadow: enabled ? shadow.glow("rgba(212,165,72,0.5)") : "none",
    transition: `transform ${transition.fast}, box-shadow ${transition.fast}`,
    minWidth: "12.5rem",
    minHeight: "2.75rem",
    flexShrink: 0,
    "&:hover:not(:disabled)": {
      transform: "translateY(-0.125rem)",
      boxShadow: shadow.glow("rgba(212,165,72,0.7)"),
    },
    "&:active:not(:disabled)": {
      transform: "translateY(0)",
    },
  })

const startBtnLabelsStyle = css({
  display: "grid",
})

// Every label sits in the same grid cell; the inactive one is hidden but still takes its room.
const startBtnLabelStyle = (active: boolean) =>
  css({
    gridArea: "1 / 1",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    visibility: active ? "visible" : "hidden",
  })

// The icon and the spinner share one fixed box.
const startBtnIconBoxStyle = css({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: fontSize.lg,
  height: fontSize.lg,
  fontSize: fontSize.lg,
  lineHeight: 1,
})
