import { defineComponent, onMounted, onUnmounted, ref } from "vue"
import { css } from "@emotion/css"
import { deleteLegacySave, hasLegacySave } from "@/composables/usePersistence"
import { useTutorial } from "@/composables/useTutorial"
import { FRESH_START_TEXTS } from "@/data/playerMessages"
import { colors, fontSize, radius, spacing, transition, zIndex } from "@/styles/tokens"

/**
 * The one-time notice for a device that still holds a save from before feature 007 (FR-027,
 * Story 6): the beta started fresh and progress now lives in the account. The old data is never
 * read, only its presence is checked. Dismissing deletes it; if the app closes first, the notice
 * simply shows again on the next launch.
 */
export const FreshStartNotice = defineComponent({
  name: "FreshStartNotice",
  setup() {
    const { setFreshStartOpen } = useTutorial()
    const visible = ref(false)
    let unmounted = false

    // Feature 044 (research R9): the new-player guide waits for this notice. The check below is
    // asynchronous, so the notice reports "open" from setup until it knows, then the real answer.
    setFreshStartOpen(true)

    onMounted(async () => {
      const found = await hasLegacySave()
      if (unmounted) return
      visible.value = found
      setFreshStartOpen(found)
    })
    onUnmounted(() => {
      unmounted = true
      // Always false here: an account change does not reset the flag, so a stale true would hide
      // the guide for the next account.
      setFreshStartOpen(false)
    })

    const handleDismiss = (): void => {
      visible.value = false
      setFreshStartOpen(false)
      void deleteLegacySave()
    }

    return () => {
      if (!visible.value) return null
      return (
        <div
          class={backdropStyle}
          data-testid="fresh-start-notice"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="fresh-start-title"
          aria-describedby="fresh-start-text"
        >
          <div class={dialogStyle}>
            <h2 id="fresh-start-title" class={titleStyle}>
              {FRESH_START_TEXTS.title}
            </h2>
            <p id="fresh-start-text" class={textStyle} data-testid="fresh-start-text">
              {FRESH_START_TEXTS.body}
            </p>
            <button
              type="button"
              class={buttonStyle}
              onClick={handleDismiss}
              data-testid="fresh-start-dismiss"
            >
              {FRESH_START_TEXTS.dismissLabel}
            </button>
          </div>
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const backdropStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.startNotice,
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

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.lg,
  fontWeight: 900,
  color: colors.gold,
  textAlign: "center",
})

const textStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  lineHeight: 1.5,
  color: colors.parchment,
})

const buttonStyle = css({
  width: "100%",
  minHeight: "3rem",
  padding: `${spacing.md} ${spacing.xl}`,
  fontSize: fontSize.md,
  fontWeight: 800,
  color: colors.bg,
  background: colors.gold,
  border: `0.125rem solid ${colors.gold}`,
  borderRadius: radius.lg,
  cursor: "pointer",
  transition: `transform ${transition.fast}`,
  "&:active": { transform: "scale(0.98)" },
})
