import { defineComponent, ref, watch } from "vue"
import { css } from "@emotion/css"
import { useAuth } from "@/composables/useAuth"
import { useRunSession } from "@/composables/useRunSession"
import { useRunSync } from "@/composables/useRunSync"
import { useTutorial } from "@/composables/useTutorial"
import { GUEST_NOTICE } from "@/data/authMessages"
import { colors, fontSize, radius, shadow, spacing, transition, zIndex } from "@/styles/tokens"

/**
 * The one-time reminder after a guest's first victory (feature 007, FR-019b): progress is tied to
 * this device until an email is added. It waits until the player is back in the lobby, shows for a
 * guest with progress only, and `guestReminderSeen` keeps it from ever coming back. The account
 * screen shows the same text permanently for such guests.
 */
export const GuestReminder = defineComponent({
  name: "GuestReminder",
  setup() {
    const { status, hasProgress, guestReminderSeen, dismissGuestReminder, openAccountView } =
      useAuth()
    const { inRun } = useRunSession()
    const { lastRunResult } = useRunSync()
    // Feature 044: the new-player guide has the screen first (FR-029). `victoryHappened` is kept, so
    // the reminder shows as soon as the tutorial ends.
    const { active: tutorialActive } = useTutorial()

    // Set when a run is won; the reminder then shows as soon as the lobby is back.
    const victoryHappened = ref(false)
    watch(lastRunResult, (result) => {
      // Feature 033: only a victory the server confirmed counts (a refused one comes back as a death).
      if (result?.phase === "saved" && result.result?.outcome === "victory") {
        victoryHappened.value = true
      }
    })

    const handleDismiss = (): void => {
      void dismissGuestReminder()
    }

    const handleAddEmail = (): void => {
      void dismissGuestReminder()
      openAccountView({ upgrade: true })
    }

    return () => {
      const visible =
        victoryHappened.value &&
        !tutorialActive.value &&
        !inRun.value &&
        status.value === "guest" &&
        hasProgress.value &&
        !guestReminderSeen.value
      if (!visible) return null
      return (
        <div class={overlayStyle} data-testid="guest-reminder" role="alertdialog">
          <div class={panelStyle}>
            <p class={textStyle}>{GUEST_NOTICE}</p>
            <button
              type="button"
              class={primaryButtonStyle}
              onClick={handleAddEmail}
              data-testid="guest-reminder-add-email"
            >
              Add email
            </button>
            <button
              type="button"
              class={secondaryButtonStyle}
              onClick={handleDismiss}
              data-testid="guest-reminder-dismiss"
            >
              Not now
            </button>
          </div>
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const overlayStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.startNotice,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: spacing.lg,
  boxSizing: "border-box",
  background: "rgba(8, 4, 2, 0.8)",
  transform: "translateZ(0)",
})

const panelStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.lg,
  width: "100%",
  maxWidth: "26rem",
  padding: spacing.xl,
  boxSizing: "border-box",
  background: colors.bg,
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.lg,
  boxShadow: shadow.panel,
  textAlign: "center",
})

const textStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  lineHeight: 1.5,
  color: colors.parchment,
})

const primaryButtonStyle = css({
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

const secondaryButtonStyle = css({
  width: "100%",
  minHeight: "3rem",
  padding: `${spacing.md} ${spacing.xl}`,
  fontSize: fontSize.md,
  fontWeight: 800,
  color: colors.parchment,
  background: "rgba(255, 255, 255, 0.06)",
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.lg,
  cursor: "pointer",
  transition: `transform ${transition.fast}`,
  "&:active": { transform: "scale(0.98)" },
})
