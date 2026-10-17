import { defineComponent, ref } from "vue"
import { css } from "@emotion/css"
import { AccountCredentialsForm } from "@/components/meta/AccountCredentialsForm"
import { AuthError } from "@/components/meta/AuthError"
import { useAuth } from "@/composables/useAuth"
import { GUEST_LOST_MESSAGE, messageFor } from "@/data/authMessages"
import { colors, fontSize, radius, spacing, transition, zIndex } from "@/styles/tokens"

/**
 * Shown when the session ended and the game must not decide for the player: an email session
 * ended (feature 007, FR-019, research R11), or the session ended during a run, which then waits
 * paused. The player signs in again, which continues a paused run when it is the same account, or
 * continues as a new guest. Nothing is created automatically while this screen is up.
 * A guest's ended session can't be restored (FR-021): that variant is honest about the lost
 * progress and offers only a new guest.
 */
export const SessionEndedScreen = defineComponent({
  name: "SessionEndedScreen",
  setup() {
    const { endedReason, continueAsGuest, signIn, clearError, busy, lastError } = useAuth()
    const signInOpen = ref(false)
    const submittedSinceOpen = ref(false)

    const openSignIn = (): void => {
      clearError()
      submittedSinceOpen.value = false
      signInOpen.value = true
    }

    const closeSignIn = (): void => {
      signInOpen.value = false
      clearError()
    }

    const handleSignIn = async (email: string, password: string): Promise<boolean> => {
      submittedSinceOpen.value = true
      return signIn(email, password)
    }

    const handleGuest = (): void => {
      void continueAsGuest()
    }

    return () =>
      endedReason.value === "guest" ? (
        <div class={overlayStyle} data-testid="session-ended" role="alertdialog">
          <div class={panelStyle}>
            <h1 class={titleStyle}>{GUEST_LOST_MESSAGE}</h1>
            <AuthError kind={lastError.value} />
            <button
              type="button"
              class={primaryButtonStyle}
              disabled={busy.value === "guest"}
              onClick={handleGuest}
              data-testid="session-ended-guest"
            >
              {busy.value === "guest" ? "Creating guest…" : "Continue as a new guest"}
            </button>
          </div>
        </div>
      ) : (
        <div class={overlayStyle} data-testid="session-ended" role="alertdialog">
          <div class={panelStyle}>
            <h1 class={titleStyle}>
              {messageFor(endedReason.value === "expired" ? "SESSION_EXPIRED" : "SESSION_INVALID")}
            </h1>
            {signInOpen.value && (
              <AccountCredentialsForm
                mode="signin"
                busy={busy.value === "signIn"}
                errorKind={submittedSinceOpen.value ? lastError.value : null}
                onSubmit={handleSignIn}
                onSwitchToSignIn={closeSignIn}
              />
            )}
            {signInOpen.value && (
              <button
                type="button"
                class={secondaryButtonStyle}
                onClick={closeSignIn}
                data-testid="auth-cancel"
              >
                Back
              </button>
            )}
            {!signInOpen.value && <AuthError kind={lastError.value} />}
            {!signInOpen.value && (
              <button
                type="button"
                class={primaryButtonStyle}
                onClick={openSignIn}
                data-testid="session-ended-signin"
              >
                Sign in again
              </button>
            )}
            {!signInOpen.value && (
              <button
                type="button"
                class={secondaryButtonStyle}
                disabled={busy.value === "guest"}
                onClick={handleGuest}
                data-testid="session-ended-guest"
              >
                {busy.value === "guest" ? "Creating guest…" : "Continue as a new guest"}
              </button>
            )}
          </div>
        </div>
      )
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const overlayStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.sessionEnded,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: spacing.lg,
  boxSizing: "border-box",
  background: colors.bg,
  transform: "translateZ(0)",
})

const panelStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xl,
  width: "100%",
  maxWidth: "26rem",
  maxHeight: "100%",
  overflowY: "auto",
  textAlign: "center",
})

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xl,
  fontWeight: 900,
  color: colors.gold,
  lineHeight: 1.3,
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
  "&:disabled": { opacity: 0.6, cursor: "default" },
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
  "&:disabled": { opacity: 0.6, cursor: "default" },
})
