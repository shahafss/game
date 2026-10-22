import { defineComponent, onUnmounted, ref, watch } from "vue"
import { css } from "@emotion/css"
import { useGameState } from "@/composables/useGameState"
import { useRunSync } from "@/composables/useRunSync"
import { RUN_ACTIVE_TEXTS, RUN_ELSEWHERE_TEXTS } from "@/data/playerMessages"
import {
  colors,
  fontSize,
  radius,
  RUN_ELSEWHERE_OFFSET_VARIABLE,
  RUN_ELSEWHERE_TOP_INSET_VARIABLE,
  spacing,
  transition,
  zIndex,
} from "@/styles/tokens"

/**
 * The view-only banner while a run is on another device (feature 007, FR-014b, R17). The lobby
 * stays browsable; the banner says changes are paused and offers "Abandon run", confirmed with the
 * unsaved-loot warning. App mounts it once, above every lobby view. It pushes the content down
 * through two CSS variables on the document root, set only while it shows: its measured height
 * (the text wraps on narrow phones) and a zero top inset, because the banner itself takes
 * `env(safe-area-inset-top)`.
 */
export const RunElsewhereNotice = defineComponent({
  name: "RunElsewhereNotice",
  setup() {
    const game = useGameState()
    const runSync = useRunSync()
    const bannerRef = ref<HTMLElement | null>(null)
    const confirming = ref(false)
    const busy = ref(false)
    const errorMessage = ref<string | null>(null)

    const rootStyleDeclaration = document.documentElement.style
    let observer: ResizeObserver | null = null

    const stopMeasuring = (): void => {
      observer?.disconnect()
      observer = null
      rootStyleDeclaration.removeProperty(RUN_ELSEWHERE_OFFSET_VARIABLE)
      rootStyleDeclaration.removeProperty(RUN_ELSEWHERE_TOP_INSET_VARIABLE)
    }

    const startMeasuring = (banner: HTMLElement): void => {
      const measure = (): void => {
        const height = `${banner.offsetHeight}px`
        // Idempotent: only touch the document when the height actually changed
        if (rootStyleDeclaration.getPropertyValue(RUN_ELSEWHERE_OFFSET_VARIABLE) !== height) {
          rootStyleDeclaration.setProperty(RUN_ELSEWHERE_OFFSET_VARIABLE, height)
        }
      }
      rootStyleDeclaration.setProperty(RUN_ELSEWHERE_TOP_INSET_VARIABLE, "0px")
      measure()
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(measure)
        observer.observe(banner)
      }
    }

    const stopWatchingBanner = watch(
      bannerRef,
      (banner) => {
        stopMeasuring()
        if (banner !== null) startMeasuring(banner)
      },
      { flush: "post" }
    )

    // The banner goes when the run ends: nothing left to confirm or report
    const stopWatchingVisibility = watch(game.runElsewhere, (visible) => {
      if (visible) return
      confirming.value = false
      errorMessage.value = null
    })

    onUnmounted(() => {
      stopWatchingBanner()
      stopWatchingVisibility()
      stopMeasuring()
    })

    const openConfirmation = (): void => {
      errorMessage.value = null
      confirming.value = true
    }

    const closeConfirmation = (): void => {
      if (busy.value) return
      errorMessage.value = null
      confirming.value = false
    }

    const confirmAbandon = async (): Promise<void> => {
      if (busy.value) return
      busy.value = true
      errorMessage.value = null
      try {
        const outcome = await runSync.abandonOtherDeviceRun()
        if (outcome.ok) confirming.value = false
        else errorMessage.value = outcome.message
      } finally {
        busy.value = false
      }
    }

    return () => {
      if (!game.runElsewhere.value) return null
      return (
        <div>
          <div ref={bannerRef} class={bannerStyle} role="status" data-testid="run-elsewhere-notice">
            <div class={bannerTextStyle}>
              <p class={bannerTitleStyle}>{RUN_ELSEWHERE_TEXTS.title}</p>
              <p class={bannerBodyStyle}>{RUN_ELSEWHERE_TEXTS.body}</p>
            </div>
            <button
              type="button"
              class={bannerButtonStyle}
              onClick={openConfirmation}
              data-testid="run-elsewhere-abandon"
            >
              {RUN_ELSEWHERE_TEXTS.abandonLabel}
            </button>
          </div>
          {confirming.value && (
            <div
              class={backdropStyle}
              role="alertdialog"
              aria-modal="true"
              aria-describedby="run-elsewhere-confirm-text"
              data-testid="run-elsewhere-confirm"
            >
              <div class={dialogStyle}>
                <p id="run-elsewhere-confirm-text" class={questionStyle}>
                  {RUN_ELSEWHERE_TEXTS.confirmQuestion}
                </p>
                <p class={warningStyle} data-testid="run-elsewhere-confirm-warning">
                  {RUN_ACTIVE_TEXTS.warning}
                </p>
                {errorMessage.value !== null && (
                  <p class={errorStyle} role="alert" data-testid="run-elsewhere-error">
                    {errorMessage.value}
                  </p>
                )}
                <button
                  type="button"
                  class={secondaryButtonStyle}
                  disabled={busy.value}
                  onClick={closeConfirmation}
                  data-testid="run-elsewhere-confirm-cancel"
                >
                  {RUN_ELSEWHERE_TEXTS.cancelLabel}
                </button>
                <button
                  type="button"
                  class={primaryButtonStyle}
                  disabled={busy.value}
                  onClick={() => void confirmAbandon()}
                  data-testid="run-elsewhere-confirm-abandon"
                >
                  {RUN_ELSEWHERE_TEXTS.confirmAbandonLabel}
                </button>
              </div>
            </div>
          )}
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const bannerStyle = css({
  position: "fixed",
  top: 0,
  left: 0,
  right: 0,
  zIndex: zIndex.runElsewhere,
  display: "flex",
  alignItems: "center",
  gap: spacing.md,
  boxSizing: "border-box",
  // The banner owns the top safe-area inset while it shows
  padding: `calc(${spacing.md} + env(safe-area-inset-top, 0)) ${spacing.lg} ${spacing.md}`,
  background: colors.bgElevated,
  borderBottom: `0.125rem solid ${colors.warning}`,
  transform: "translateZ(0)",
})

const bannerTextStyle = css({
  flex: 1,
  minWidth: 0,
})

const bannerTitleStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  fontWeight: 900,
  color: colors.warning,
})

const bannerBodyStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  lineHeight: 1.4,
  color: colors.parchment,
})

const buttonBase = {
  minHeight: "3rem",
  padding: `${spacing.md} ${spacing.lg}`,
  fontSize: fontSize.md,
  fontWeight: 800,
  borderRadius: radius.lg,
  cursor: "pointer",
  transition: `transform ${transition.fast}`,
  "&:active": { transform: "scale(0.98)" },
  "&:disabled": { opacity: 0.6, cursor: "default" },
} as const

const bannerButtonStyle = css({
  ...buttonBase,
  flexShrink: 0,
  color: colors.parchment,
  background: "rgba(255, 255, 255, 0.06)",
  border: `0.125rem solid ${colors.borderStrong}`,
})

const backdropStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.runElsewhereConfirm,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: spacing.lg,
  boxSizing: "border-box",
  background: "rgba(0, 0, 0, 0.7)",
  transform: "translateZ(0)",
})

const dialogStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
  width: "100%",
  maxWidth: "26rem",
  maxHeight: "100%",
  overflowY: "auto",
  padding: spacing.xl,
  boxSizing: "border-box",
  background: colors.bg,
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.lg,
})

const questionStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  fontWeight: 800,
  lineHeight: 1.5,
  color: colors.parchment,
})

const warningStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  lineHeight: 1.5,
  color: colors.warning,
})

const errorStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  lineHeight: 1.4,
  color: colors.warning,
  textAlign: "center",
})

const primaryButtonStyle = css({
  ...buttonBase,
  width: "100%",
  color: colors.bg,
  background: colors.gold,
  border: `0.125rem solid ${colors.gold}`,
})

const secondaryButtonStyle = css({
  ...buttonBase,
  width: "100%",
  color: colors.parchment,
  background: "rgba(255, 255, 255, 0.06)",
  border: `0.125rem solid ${colors.borderStrong}`,
})
