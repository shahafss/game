import { computed, defineComponent, onMounted, onUnmounted, ref, watch } from "vue"
import { css } from "@emotion/css"
import { AccountCredentialsForm } from "@/components/meta/AccountCredentialsForm"
import { AuthError } from "@/components/meta/AuthError"
import { ConfirmDialog } from "@/components/meta/ConfirmDialog"
import { ADMIN_TEXTS } from "@/data/adminMessages"
import { GUEST_LEAVE_WARNING, GUEST_NOTICE } from "@/data/authMessages"
import { PASSWORD_MAX_LENGTH } from "@/data/authValidation"
import { useAdmin } from "@/composables/useAdmin"
import { useAuth } from "@/composables/useAuth"
import { inputStyle, labelStyle } from "@/components/meta/authFormStyles"
import {
  colors,
  fontSize,
  radius,
  RUN_ELSEWHERE_OFFSET_VARIABLE,
  spacing,
  transition,
  zIndex,
} from "@/styles/tokens"

const UNAVAILABLE_TEXT = "Accounts aren't available in this version."
const EXPIRED_TEXT = "Your session expired. Sign in again."
const UNKNOWN_NOTICE = "Signed in (account details load when you're online)"
const DELETE_MESSAGE = "Permanently delete your account? Progress on this device stays."
const RESEND_SENT_TEXT = "Verification email sent."
const WAITING_TEXT = "Waiting for verification…"
// FR-015a: poll while the screen shows an unverified email, for at most 10 minutes after mount.
const VERIFICATION_POLL_MS = 3000
const VERIFICATION_POLL_WINDOW_MS = 10 * 60 * 1000

const isOnline = (): boolean => typeof navigator === "undefined" || navigator.onLine !== false

export const AccountView = defineComponent({
  name: "AccountView",
  setup() {
    const {
      status,
      account,
      hasProgress,
      endedReason,
      upgradeFormRequested,
      available,
      busy,
      lastError,
      closeAccountView,
      continueAsGuest,
      upgrade,
      signIn,
      register,
      refreshAccount,
      resendVerification,
      signOut,
      deleteAccount,
      clearError,
    } = useAuth()

    // The "Admin panel" button shows only for an admin (feature 024, FR-003). A failed check leaves
    // the button hidden. The tap closes this screen first, so one full-screen layer is open.
    const { isAdmin, refreshStatus, openAdminView } = useAdmin()
    const openAdminPanel = (): void => {
      closeAccountView()
      openAdminView()
    }

    // The verification state may have changed (the player opened the link on another device).
    // Checks run in the background: a failure is ignored and never overlaps a running check.
    let checkInFlight = false
    const checkAccount = (): void => {
      if (checkInFlight) return
      checkInFlight = true
      void refreshAccount()
        .catch(() => false)
        .finally(() => {
          checkInFlight = false
        })
    }
    onMounted(() => {
      if (status.value !== "none") checkAccount()
      if (status.value !== "none" && isOnline()) void refreshStatus()
    })

    // FR-015a: while the email is unverified, the screen re-checks every few seconds.
    const documentVisible = ref(document.visibilityState !== "hidden")
    const online = ref(isOnline())
    const pollWindowOpen = ref(true)
    const polling = computed(
      () =>
        status.value === "email" &&
        account.value?.emailVerified === false &&
        available.value &&
        documentVisible.value &&
        online.value &&
        pollWindowOpen.value
    )
    let pollTimer: ReturnType<typeof setInterval> | null = null
    const stopPolling = (): void => {
      if (pollTimer === null) return
      clearInterval(pollTimer)
      pollTimer = null
    }
    watch(
      polling,
      (active) => {
        stopPolling()
        if (active) pollTimer = setInterval(checkAccount, VERIFICATION_POLL_MS)
      },
      { immediate: true }
    )
    const handleVisibilityChange = (): void => {
      documentVisible.value = document.visibilityState !== "hidden"
    }
    const handleConnectivityChange = (): void => {
      online.value = isOnline()
    }
    document.addEventListener("visibilitychange", handleVisibilityChange)
    window.addEventListener("online", handleConnectivityChange)
    window.addEventListener("offline", handleConnectivityChange)
    const pollWindowTimer = setTimeout(() => {
      pollWindowOpen.value = false
    }, VERIFICATION_POLL_WINDOW_MS)
    onUnmounted(() => {
      stopPolling()
      clearTimeout(pollWindowTimer)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      window.removeEventListener("online", handleConnectivityChange)
      window.removeEventListener("offline", handleConnectivityChange)
    })

    const resendSent = ref(false)
    const handleResend = async (): Promise<void> => {
      // An earlier form submit must not hide this action's error line.
      formAttempted.value = false
      resendSent.value = false
      resendSent.value = await resendVerification()
    }

    const upgradeFormOpen = ref(false)
    const signInFormOpen = ref(false)
    const registerFormOpen = ref(false)
    // FR-022: where the guest warning was raised. "open" = before showing the sign-in form;
    // "submit" = on submitting it (reached through "Sign in instead").
    const warningContext = ref<"open" | "submit" | null>(null)
    const heldCredentials = ref<{ email: string; password: string } | null>(null)
    const guestWarned = ref(false)

    // A form's error belongs to the form: it is passed down only after a submit in the current
    // opening, and the account screen's own error line ignores it.
    const submittedSinceOpen = ref(false)
    const formAttempted = ref(false)

    // Leaving a guest (or a session of unknown kind) abandons it.
    const leavesGuest = computed(() => status.value === "guest" || status.value === "unknown")
    // FR-019a: the warning is skipped only for a guest known to have no progress (the unused guest
    // is still deleted in the background); an unknown value counts as progress.
    const needsGuestWarning = computed(() => leavesGuest.value && hasProgress.value)

    const openUpgradeForm = (): void => {
      submittedSinceOpen.value = false
      signInFormOpen.value = false
      registerFormOpen.value = false
      upgradeFormOpen.value = true
    }
    // "Add email" from the guest reminder opens the screen with this form already open (FR-019b).
    const stopWatchingUpgradeRequest = watch(
      upgradeFormRequested,
      (requested) => {
        if (requested && status.value === "guest") openUpgradeForm()
      },
      { immediate: true }
    )
    onUnmounted(stopWatchingUpgradeRequest)
    const closeUpgradeForm = (): void => {
      upgradeFormOpen.value = false
    }
    const openSignInForm = (warned: boolean): void => {
      submittedSinceOpen.value = false
      guestWarned.value = warned
      upgradeFormOpen.value = false
      registerFormOpen.value = false
      signInFormOpen.value = true
    }
    const closeSignInForm = (): void => {
      signInFormOpen.value = false
    }
    const openRegisterForm = (): void => {
      formAttempted.value = false
      submittedSinceOpen.value = false
      upgradeFormOpen.value = false
      signInFormOpen.value = false
      registerFormOpen.value = true
    }
    const closeRegisterForm = (): void => {
      registerFormOpen.value = false
    }
    const closeWarning = (): void => {
      warningContext.value = null
      heldCredentials.value = null
    }

    const handleUpgrade = async (email: string, password: string): Promise<boolean> => {
      submittedSinceOpen.value = true
      formAttempted.value = true
      const succeeded = await upgrade(email, password)
      if (succeeded) closeUpgradeForm()
      return succeeded
    }

    const handleRegister = async (email: string, password: string): Promise<boolean> => {
      submittedSinceOpen.value = true
      formAttempted.value = true
      const succeeded = await register(email, password)
      if (succeeded) closeRegisterForm()
      return succeeded
    }

    const runSignIn = async (email: string, password: string): Promise<boolean> => {
      submittedSinceOpen.value = true
      formAttempted.value = true
      const succeeded = await signIn(email, password)
      if (succeeded) closeSignInForm()
      return succeeded
    }

    const handleSignInSubmit = async (email: string, password: string): Promise<boolean> => {
      if (needsGuestWarning.value && !guestWarned.value) {
        heldCredentials.value = { email, password }
        warningContext.value = "submit"
        return false
      }
      return runSignIn(email, password)
    }

    const handleSignInEntry = (): void => {
      formAttempted.value = false
      if (needsGuestWarning.value) {
        warningContext.value = "open"
        return
      }
      openSignInForm(false)
    }

    const handleWarningAccept = (): void => {
      const context = warningContext.value
      const held = heldCredentials.value
      closeWarning()
      guestWarned.value = true
      if (context === "submit" && held) {
        void runSignIn(held.email, held.password)
        return
      }
      openSignInForm(true)
    }

    const handleWarningUpgradeFirst = (): void => {
      closeWarning()
      openUpgradeForm()
    }

    const handleGuest = (): void => {
      formAttempted.value = false
      void continueAsGuest()
    }

    // The delete dialog. An email account must type its password; a guest has none.
    const deleteDialogOpen = ref(false)
    const deletePassword = ref("")
    const deleteAttempted = ref(false)
    const canDelete = computed(() => status.value === "guest" || status.value === "email")
    // It follows the account state, so it closes by itself when the session ends meanwhile.
    const showDeleteDialog = computed(() => deleteDialogOpen.value && canDelete.value)
    const needsDeletePassword = computed(() => status.value === "email")

    const openDeleteDialog = (): void => {
      formAttempted.value = false
      deletePassword.value = ""
      deleteAttempted.value = false
      deleteDialogOpen.value = true
    }
    const closeDeleteDialog = (): void => {
      deleteDialogOpen.value = false
      deletePassword.value = ""
      deleteAttempted.value = false
    }
    const handleDeleteCancel = (): void => {
      closeDeleteDialog()
      clearError()
    }
    const handleDeleteAccept = async (): Promise<void> => {
      if (needsDeletePassword.value && deletePassword.value === "") return
      deleteAttempted.value = true
      const succeeded = await deleteAccount(
        needsDeletePassword.value ? deletePassword.value : undefined
      )
      if (succeeded) closeDeleteDialog()
    }

    const statusLabel = computed(() => {
      if (status.value === "guest") return "Guest"
      if (status.value === "unknown") return "Signed in"
      if (status.value === "email") return account.value?.email ?? "Signed in"
      return "No account"
    })

    // Every player has an account, so there is no notice without one (FR-019).
    const notice = computed(() => {
      if (status.value === "guest") return GUEST_NOTICE
      if (status.value === "unknown") return UNKNOWN_NOTICE
      if (status.value === "email") {
        return account.value?.emailVerified ? "Verified" : "Not verified"
      }
      return null
    })

    const showUpgradeForm = computed(() => upgradeFormOpen.value && status.value === "guest")
    const showSignInForm = computed(() => signInFormOpen.value)
    // A register only happens with no account, so the form follows the no-account state.
    const showRegisterForm = computed(() => registerFormOpen.value && status.value === "none")
    const anyFormOpen = computed(
      () => showUpgradeForm.value || showSignInForm.value || showRegisterForm.value
    )

    return () => (
      <div class={overlayStyle} data-testid="account-view">
        <div class={panelStyle}>
          <h2 class={titleStyle}>Account</h2>
          <p class={statusStyle} data-testid="account-status">
            {statusLabel.value}
          </p>
          {notice.value !== null && (
            <p class={noticeStyle} data-testid="account-notice">
              {notice.value}
            </p>
          )}
          {polling.value && (
            <p class={noticeStyle} role="status" data-testid="account-waiting">
              {WAITING_TEXT}
            </p>
          )}
          {status.value === "none" && endedReason.value === "expired" && (
            <p class={endedNoticeStyle} data-testid="account-ended-notice">
              {EXPIRED_TEXT}
            </p>
          )}
          {status.value === "none" && !available.value && (
            <p class={noticeStyle}>{UNAVAILABLE_TEXT}</p>
          )}
          {!anyFormOpen.value && !formAttempted.value && !showDeleteDialog.value && (
            <AuthError kind={lastError.value} />
          )}
          {resendSent.value && status.value === "email" && (
            <p class={noticeStyle} role="status">
              {RESEND_SENT_TEXT}
            </p>
          )}
          {showUpgradeForm.value && (
            <AccountCredentialsForm
              mode="upgrade"
              busy={busy.value === "upgrade"}
              errorKind={submittedSinceOpen.value ? lastError.value : null}
              onSubmit={handleUpgrade}
              onSwitchToSignIn={() => openSignInForm(false)}
            />
          )}
          {showUpgradeForm.value && (
            <button
              type="button"
              class={closeButtonStyle}
              onClick={closeUpgradeForm}
              data-testid="auth-cancel"
            >
              Cancel
            </button>
          )}
          {showSignInForm.value && (
            <AccountCredentialsForm
              mode="signin"
              busy={busy.value === "signIn"}
              errorKind={submittedSinceOpen.value ? lastError.value : null}
              onSubmit={handleSignInSubmit}
              onSwitchToSignIn={closeSignInForm}
            />
          )}
          {showSignInForm.value && (
            <button
              type="button"
              class={closeButtonStyle}
              onClick={closeSignInForm}
              data-testid="auth-cancel"
            >
              Cancel
            </button>
          )}
          {showRegisterForm.value && (
            <AccountCredentialsForm
              mode="register"
              busy={busy.value === "register"}
              errorKind={submittedSinceOpen.value ? lastError.value : null}
              onSubmit={handleRegister}
              onSwitchToSignIn={() => openSignInForm(false)}
            />
          )}
          {showRegisterForm.value && (
            <button
              type="button"
              class={closeButtonStyle}
              onClick={closeRegisterForm}
              data-testid="auth-cancel"
            >
              Cancel
            </button>
          )}
          {status.value === "email" && account.value?.emailVerified === false && (
            <button
              type="button"
              class={primaryButtonStyle}
              disabled={busy.value === "resend"}
              onClick={() => void handleResend()}
              data-testid="account-resend"
            >
              {busy.value === "resend" ? "Sending…" : "Resend email"}
            </button>
          )}
          {status.value === "guest" && !showUpgradeForm.value && (
            <button
              type="button"
              class={primaryButtonStyle}
              onClick={openUpgradeForm}
              data-testid="account-upgrade"
            >
              Add email
            </button>
          )}
          {/*
            Reachable: App keeps this view open when its own sign out, delete or an ended session
            leaves the device with no account (FR-019). Until the automatic guest exists, or if
            creating it failed, these two entries are the player's way forward from here.
          */}
          {status.value === "none" && available.value && (
            <button
              type="button"
              class={primaryButtonStyle}
              disabled={busy.value === "guest"}
              onClick={handleGuest}
              data-testid="account-guest"
            >
              {busy.value === "guest" ? "Creating guest…" : "Continue as guest"}
            </button>
          )}
          {status.value === "none" && available.value && !showRegisterForm.value && (
            <button
              type="button"
              class={closeButtonStyle}
              onClick={openRegisterForm}
              data-testid="account-register"
            >
              Create account
            </button>
          )}
          {status.value === "email" && (
            <button
              type="button"
              class={closeButtonStyle}
              disabled={busy.value === "signOut"}
              onClick={() => void signOut()}
              data-testid="account-signout"
            >
              {busy.value === "signOut" ? "Signing out…" : "Sign out"}
            </button>
          )}
          {available.value && status.value !== "email" && !showSignInForm.value && (
            <button
              type="button"
              class={closeButtonStyle}
              onClick={handleSignInEntry}
              data-testid="account-signin"
            >
              {leavesGuest.value ? "Sign in to another account" : "Sign in"}
            </button>
          )}
          {(status.value === "guest" || status.value === "email" || status.value === "unknown") && (
            <button
              type="button"
              class={closeButtonStyle}
              disabled={!canDelete.value || busy.value === "delete"}
              onClick={openDeleteDialog}
              data-testid="account-delete"
            >
              Delete account
            </button>
          )}
          {isAdmin.value && (
            <button
              type="button"
              class={primaryButtonStyle}
              onClick={openAdminPanel}
              data-testid="admin-entry"
            >
              {ADMIN_TEXTS.entry}
            </button>
          )}
          <button
            type="button"
            class={closeButtonStyle}
            onClick={closeAccountView}
            data-testid="account-close"
          >
            Close
          </button>
        </div>
        {warningContext.value !== null && (
          <ConfirmDialog
            message={GUEST_LEAVE_WARNING}
            extraLabel={status.value === "guest" ? "Add an email first" : undefined}
            onCancel={closeWarning}
            onAccept={handleWarningAccept}
            onExtra={handleWarningUpgradeFirst}
          />
        )}
        {showDeleteDialog.value && (
          <ConfirmDialog
            message={DELETE_MESSAGE}
            acceptLabel={busy.value === "delete" ? "Deleting…" : "Delete"}
            cancelDisabled={busy.value === "delete"}
            acceptDisabled={
              busy.value === "delete" || (needsDeletePassword.value && deletePassword.value === "")
            }
            onCancel={handleDeleteCancel}
            onAccept={() => void handleDeleteAccept()}
          >
            {needsDeletePassword.value && (
              <label class={labelStyle}>
                Password
                <input
                  class={inputStyle}
                  type="password"
                  autocomplete="current-password"
                  required
                  maxlength={PASSWORD_MAX_LENGTH}
                  value={deletePassword.value}
                  onInput={(event: Event) => {
                    deletePassword.value = (event.target as HTMLInputElement).value
                  }}
                  data-testid="delete-password"
                />
              </label>
            )}
            {deleteAttempted.value && <AuthError kind={lastError.value} context="delete" />}
          </ConfirmDialog>
        )}
      </div>
    )
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const overlayStyle = css({
  position: "fixed",
  inset: 0,
  // Pushed down by the run-elsewhere banner while it shows
  top: `var(${RUN_ELSEWHERE_OFFSET_VARIABLE}, 0px)`,
  zIndex: zIndex.account,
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
  gap: spacing.lg,
  width: "100%",
  maxWidth: "26rem",
  maxHeight: "100%",
  overflowY: "auto",
})

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xl,
  fontWeight: 900,
  color: colors.gold,
  letterSpacing: "0.1em",
  textTransform: "uppercase",
})

const statusStyle = css({
  margin: 0,
  fontSize: fontSize.lg,
  fontWeight: 700,
  color: colors.parchment,
})

const noticeStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  lineHeight: 1.5,
  color: colors.textMuted,
})

const endedNoticeStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  lineHeight: 1.5,
  color: colors.warning,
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

const closeButtonStyle = css({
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
