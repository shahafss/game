import { defineComponent, ref } from "vue"
import { css } from "@emotion/css"
import { AccountCredentialsForm } from "@/components/meta/AccountCredentialsForm"
import { AuthError } from "@/components/meta/AuthError"
import { useAuth } from "@/composables/useAuth"
import type { AuthErrorKind } from "@/types/auth"
import { colors, fontSize, radius, spacing, transition, zIndex } from "@/styles/tokens"

export const WelcomeScreen = defineComponent({
  name: "WelcomeScreen",
  setup() {
    const {
      dismissWelcome,
      continueAsGuest,
      signIn,
      register,
      clearError,
      available,
      busy,
      lastError,
    } = useAuth()
    // Shown when no server is configured: no request is made (FR-005b).
    const unavailableError = ref<AuthErrorKind | null>(null)

    const handleGuest = (): void => {
      if (!available.value) {
        unavailableError.value = "disabled"
        return
      }
      unavailableError.value = null
      void continueAsGuest()
    }

    // "Sign in" and "Create account" show their form inside this screen: AccountView sits below
    // the welcome layer.
    const openForm = ref<"signin" | "register" | null>(null)
    const submittedSinceOpen = ref(false)

    const openFormFor = (mode: "signin" | "register"): void => {
      if (!available.value) {
        unavailableError.value = "disabled"
        return
      }
      unavailableError.value = null
      submittedSinceOpen.value = false
      openForm.value = mode
    }

    const closeForm = (): void => {
      openForm.value = null
      clearError()
    }

    // "Sign in instead" after EMAIL_TAKEN: the other form replaces this one.
    const switchToSignIn = (): void => {
      clearError()
      submittedSinceOpen.value = false
      openForm.value = "signin"
    }

    const handleRegister = async (email: string, password: string): Promise<boolean> => {
      submittedSinceOpen.value = true
      return register(email, password)
    }

    // No guest warning here: while a guest session exists the welcome screen is not shown.
    const handleSignIn = async (email: string, password: string): Promise<boolean> => {
      submittedSinceOpen.value = true
      return signIn(email, password)
    }

    const handleSkip = (): void => {
      void dismissWelcome()
    }

    return () => (
      <div class={overlayStyle} data-testid="welcome-screen">
        <div class={panelStyle}>
          <h1 class={titleStyle}>Welcome to Gem Survivor</h1>
          <p class={bodyStyle}>
            Play right away, or use an account. Without an account, your progress stays only on this
            device.
          </p>
          {openForm.value === "signin" && (
            <AccountCredentialsForm
              mode="signin"
              busy={busy.value === "signIn"}
              errorKind={submittedSinceOpen.value ? lastError.value : null}
              onSubmit={handleSignIn}
              onSwitchToSignIn={closeForm}
            />
          )}
          {openForm.value === "register" && (
            <AccountCredentialsForm
              mode="register"
              busy={busy.value === "register"}
              errorKind={submittedSinceOpen.value ? lastError.value : null}
              onSubmit={handleRegister}
              onSwitchToSignIn={switchToSignIn}
            />
          )}
          {openForm.value !== null && (
            <button
              type="button"
              class={skipButtonStyle}
              onClick={closeForm}
              data-testid="auth-cancel"
            >
              Back
            </button>
          )}
          {openForm.value === null && (
            <AuthError kind={unavailableError.value ?? lastError.value} />
          )}
          {openForm.value === null && (
            <button
              type="button"
              class={primaryButtonStyle}
              disabled={busy.value === "guest"}
              onClick={handleGuest}
              data-testid="welcome-guest"
            >
              {busy.value === "guest" ? "Creating guest…" : "Continue as guest"}
            </button>
          )}
          {openForm.value === null && (
            <button
              type="button"
              class={skipButtonStyle}
              onClick={() => openFormFor("signin")}
              data-testid="welcome-signin"
            >
              Sign in
            </button>
          )}
          {openForm.value === null && (
            <button
              type="button"
              class={skipButtonStyle}
              onClick={() => openFormFor("register")}
              data-testid="welcome-register"
            >
              Create account
            </button>
          )}
          {openForm.value === null && (
            <button
              type="button"
              class={skipButtonStyle}
              onClick={handleSkip}
              data-testid="welcome-skip"
            >
              Play without account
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
  zIndex: zIndex.welcome,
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
  fontSize: fontSize.xxl,
  fontWeight: 900,
  color: colors.gold,
  letterSpacing: "0.08em",
})

const bodyStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  lineHeight: 1.5,
  color: colors.textMuted,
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

const skipButtonStyle = css({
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
