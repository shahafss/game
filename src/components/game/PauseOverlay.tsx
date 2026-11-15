import { defineComponent, ref, computed, onMounted, onUnmounted } from "vue"
import { css } from "@emotion/css"
import { useBridge } from "@/composables/useBridge"
import { useRunSession } from "@/composables/useRunSession"
import { onRunOver } from "@/composables/useRunOver"
import { useGameState } from "@/composables/useGameState"
import { restartRun } from "@/composables/useRunSync"
import { ConfirmDialog } from "@/components/meta/ConfirmDialog"
import { RunItemsList } from "@/components/game/RunItemsList"
import { RunMaterialsList } from "@/components/game/RunMaterialsList"
import { materialChipLinesOf } from "@/components/game/materialChip"
import { AcquiredSkillIcons } from "@/components/game/acquiredSkills/AcquiredSkillIcons"
import { acquiredSkillsOf } from "@/components/game/acquiredSkills/acquiredSkills"
import { busySpinnerStyle } from "@/components/shared/busySpinner"
import { colors, fontSize, radius, shadow, spacing, transition, zIndex } from "@/styles/tokens"

/**
 * PauseOverlay — always mounted, shows itself when run:paused fires.
 *
 * Tracks acquired skills via run:levelup-applied events so the skill
 * list persists across multiple pause sessions within a run.
 *
 * Buttons:
 *   Resume   → cmd:resume  (Phaser unpauses, overlay hides); the Escape key does the same
 *   Restart  → restartRun() (abandons the server run, starts a new one with a new seed)
 *   Surrender → asks to confirm, then cmd:end-run (ends run with current loot, returns to lobby)
 */
export const PauseOverlay = defineComponent({
  name: "PauseOverlay",
  setup() {
    const bridge = useBridge()
    const gameState = useGameState()
    const { inRun } = useRunSession()
    const collectedItems = computed(() => gameState.state.activeRun?.collectedLoot?.items ?? [])
    const collectedMaterials = computed(
      () => gameState.state.activeRun?.collectedLoot?.materials ?? {}
    )
    // The same check the list uses, so the heading never shows above an empty list.
    const hasMaterials = computed(() => materialChipLinesOf(collectedMaterials.value).length > 0)
    const visible = ref(false)
    // Every pick of the live run (and the restored picks of a resumed run), repeats included: the
    // view model counts them into levels (feature 030 Revision 1).
    const takenKeys = ref<string[]>([])
    const acquiredSkills = computed(() => acquiredSkillsOf(takenKeys.value))
    // Surrender asks once before it ends the run; it closes whenever the overlay hides.
    const confirmingSurrender = ref(false)
    const restarting = ref(false)
    const restartError = ref<string | null>(null)

    // The run is over (run:ended, or the game left the run without it): close the menu and the
    // Surrender question, and forget a failed restart's message (feature 033, research R5).
    onRunOver(() => {
      visible.value = false
      confirmingSurrender.value = false
      restartError.value = null
    })

    onMounted(() => {
      bridge.on("run:paused", () => {
        visible.value = true
      })

      bridge.on("run:resumed", () => {
        visible.value = false
        confirmingSurrender.value = false
      })

      // Reset skill list when a fresh run starts.
      // On resume, skip the clear so the list isn't blanked before
      // run:skills-restored arrives to repopulate it.
      bridge.on("run:started", (e) => {
        visible.value = false
        confirmingSurrender.value = false
        if (!e.isResume) {
          takenKeys.value = []
        }
      })

      // Repopulate the skill list when resuming a saved run.
      // cardKeys is a flat array where multi-level picks repeat the key.
      bridge.on("run:skills-restored", (e) => {
        takenKeys.value = [...e.cardKeys]
      })

      // Track every card the player picks during the live run (picks and chest upgrades both arrive
      // here). A second pick of a skill raises its level; fallback cards are filtered by the view model.
      bridge.on("run:levelup-applied", (e) => {
        takenKeys.value = [...takenKeys.value, e.cardKey]
      })

      document.addEventListener("keydown", handleEscapeKey)
    })

    onUnmounted(() => {
      document.removeEventListener("keydown", handleEscapeKey)
    })

    const ignoreClick = (): void => undefined

    const handleResume = (): void => {
      bridge.emit("cmd:resume", {})
    }

    // Escape resumes from the Pause screen (desktop). Phaser drops keys while the scene is paused,
    // so RunScene's Esc key cannot do it. preventDefault keeps Phaser's window listener from
    // seeing the same press after the resume and pausing again; a held key's repeats are ignored.
    // An open skill tooltip closes with the overlay, so one press is enough. With the Surrender
    // confirmation open, Escape closes only that (feature 032).
    const handleEscapeKey = (event: KeyboardEvent): void => {
      if (!visible.value || event.key !== "Escape" || event.repeat) return
      event.preventDefault()
      if (confirmingSurrender.value) {
        confirmingSurrender.value = false
        return
      }
      handleResume()
    }

    const handleRestart = async (): Promise<void> => {
      if (restarting.value) return
      restarting.value = true
      restartError.value = null
      try {
        const outcome = await restartRun()
        if (!outcome.ok) {
          // The run goes on and stays paused: say why, and let the player resume or try again.
          // A failed start has already left the run (returnToLobby ran before restartRun returned,
          // and onRunOver cleared the menu), so the message is set only while the run still lasts.
          if (inRun.value) restartError.value = outcome.message
          return
        }
        // The overlay is hidden by the `run:started` handler above.
        takenKeys.value = []
      } finally {
        restarting.value = false
      }
    }

    const openSurrenderConfirm = (): void => {
      confirmingSurrender.value = true
    }

    const closeSurrenderConfirm = (): void => {
      confirmingSurrender.value = false
    }

    const handleSurrender = (): void => {
      confirmingSurrender.value = false
      visible.value = false
      takenKeys.value = []
      // cmd:end-run triggers RunScene.endRun() → run:ended → useRunSync reports it to the server
      // → RunResultModal displays it
      try {
        bridge.emit("cmd:end-run", {})
      } catch (err) {
        console.error("PauseOverlay: cmd:end-run handler threw", err)
      }
    }

    return () => {
      if (!visible.value) return null

      return (
        // The no-op click handler makes iOS Safari deliver taps on empty areas as clicks, so the
        // icon tooltip's document click listener can close it (no visual change)
        <div class={overlayStyle} onClick={ignoreClick}>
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
                <AcquiredSkillIcons skills={acquiredSkills.value} />
              )}
            </div>

            {/* ── Collected Items ── */}
            <div class={sectionStyle}>
              <h3 class={sectionTitleStyle}>Items Collected</h3>
              <RunItemsList
                items={collectedItems.value}
                emptyText="No items yet — keep exploring!"
              />
            </div>

            {/* ── Collected Materials (scrolls by rank, stones) ── */}
            {hasMaterials.value && (
              <div class={sectionStyle}>
                <h3 class={sectionTitleStyle}>Materials Collected</h3>
                <RunMaterialsList materials={collectedMaterials.value} />
              </div>
            )}

            {/* ── Actions ── */}
            <div class={actionsStyle}>
              <button
                type="button"
                class={resumeBtnStyle}
                onClick={handleResume}
                data-testid="pause-resume"
              >
                ▶ Resume
              </button>

              <button
                type="button"
                class={restartBtnStyle}
                disabled={restarting.value}
                aria-busy={restarting.value ? "true" : undefined}
                onClick={handleRestart}
                data-testid="pause-restart"
              >
                {/* Both labels share one grid cell, so the button keeps its size while restarting. */}
                <span class={restartLabelsStyle}>
                  <span
                    class={restartLabelStyle(!restarting.value)}
                    data-testid="pause-restart-label"
                    aria-hidden={restarting.value ? "true" : undefined}
                  >
                    ↺ Restart
                  </span>
                  <span
                    class={restartLabelStyle(restarting.value)}
                    data-testid="pause-restart-label"
                    aria-hidden={restarting.value ? undefined : "true"}
                  >
                    {restarting.value ? (
                      <span
                        class={busySpinnerStyle}
                        data-testid="pause-restart-spinner"
                        aria-hidden="true"
                      />
                    ) : null}
                    Restarting…
                  </span>
                </span>
              </button>
              {restartError.value !== null && (
                <p class={restartErrorStyle} role="alert" data-testid="pause-restart-error">
                  {restartError.value}
                </p>
              )}

              <button
                type="button"
                class={surrenderBtnStyle}
                onClick={openSurrenderConfirm}
                data-testid="pause-surrender"
              >
                🏳 Surrender
              </button>
            </div>
          </div>
          {confirmingSurrender.value && (
            <div class={confirmWrapStyle} data-testid="pause-surrender-confirm">
              <ConfirmDialog
                message="Surrender this run?"
                acceptLabel="Surrender"
                cancelLabel="Cancel"
                onAccept={handleSurrender}
                onCancel={closeSurrenderConfirm}
              />
            </div>
          )}
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const overlayStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.modal,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "rgba(8, 4, 2, 0.88)",
  backdropFilter: "blur(0.5rem)",
  padding: spacing.lg,
})

// Fills the overlay (position: fixed), so the dialog covers the whole pause menu.
const confirmWrapStyle = css({
  position: "absolute",
  inset: 0,
})

const panelStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xl,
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

const pauseIconStyle = css({
  fontSize: "1.75rem",
  opacity: 0.8,
})

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xxl,
  fontWeight: 900,
  color: colors.parchment,
  letterSpacing: "0.2em",
  textShadow: `0 0.125rem 1rem rgba(212,165,72,0.35)`,
})

const sectionStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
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

const emptySkillsStyle = css({
  fontSize: fontSize.sm,
  color: colors.textDim,
  textAlign: "center",
  padding: spacing.md,
  fontStyle: "italic",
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

const restartErrorStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  lineHeight: 1.4,
  color: colors.warning,
  textAlign: "center",
})

const restartBtnStyle = css(baseBtnStyle, {
  background: `rgba(36,25,15,0.8)`,
  border: `0.125rem solid ${colors.borderStrong}`,
  color: colors.text,
  "&:hover:not(:disabled)": {
    transform: "translateY(-0.125rem)",
    background: `rgba(60,45,25,0.9)`,
  },
  // No lift while busy (baseBtnStyle's hover and press lift would still apply to a disabled button).
  "&:disabled:hover, &:disabled:active": { transform: "none" },
  "&:disabled": { cursor: "progress" },
})

const restartLabelsStyle = css({
  display: "grid",
})

// Both labels sit in the same grid cell; the inactive one is hidden but still takes its room.
const restartLabelStyle = (active: boolean) =>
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
