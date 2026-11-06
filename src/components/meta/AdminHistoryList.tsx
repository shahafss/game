import { computed, defineComponent } from "vue"
import { css } from "@emotion/css"
import {
  ADMIN_TOUCH_TARGET,
  errorStyle,
  headingStyle,
  noticeStyle,
  secondaryButtonStyle,
  sectionStyle,
} from "@/components/meta/adminStyles"
import { useAdmin } from "@/composables/useAdmin"
import { useAuth } from "@/composables/useAuth"
import { ADMIN_TEXTS, adminHistoryPartTexts } from "@/data/adminMessages"
import { colors, fontSize, radius, spacing } from "@/styles/tokens"

/**
 * The player's admin history (contracts/admin-ui.md "Layout" 6): newest first, each change with
 * its time, the admin ("You" for the signed-in account, else the id), its parts worded like the
 * confirm step and the reason. "Load older" shows while another page exists.
 */
export const AdminHistoryList = defineComponent({
  name: "AdminHistoryList",
  setup() {
    const { history, historyNextBefore, historyLoading, historyError, loadHistory, loadOlderHistory } =
      useAdmin()
    const { account } = useAuth()

    const rows = computed(() => {
      const ownId = account.value?.id.toLowerCase() ?? null
      return history.value.map((change) => ({
        requestId: change.requestId,
        time: new Date(change.at).toLocaleString(),
        admin:
          ownId !== null && change.adminAccountId.toLowerCase() === ownId
            ? ADMIN_TEXTS.historyYou
            : change.adminAccountId,
        parts: adminHistoryPartTexts(change),
        note: change.note,
      }))
    })

    return () => (
      <section class={sectionStyle} data-testid="admin-history">
        <h3 class={headingStyle}>{ADMIN_TEXTS.historyHeading}</h3>
        {rows.value.length === 0 && !historyLoading.value && historyError.value === null && (
          <p class={noticeStyle}>{ADMIN_TEXTS.historyEmpty}</p>
        )}
        <ul class={listStyle}>
          {rows.value.map((row) => (
            <li key={row.requestId} class={entryStyle} data-testid="admin-history-entry">
              <div class={entryTopStyle}>
                <span data-testid="admin-history-time">{row.time}</span>
                <span class={adminStyle} data-testid="admin-history-admin">
                  {row.admin}
                </span>
              </div>
              <ul class={partsStyle}>
                {row.parts.map((part, index) => (
                  <li
                    key={`${index}-${part}`}
                    class={partStyle(part.startsWith("+"))}
                    data-testid="admin-history-part"
                  >
                    {part}
                  </li>
                ))}
              </ul>
              <p class={noteStyle} data-testid="admin-history-note">
                {row.note}
              </p>
            </li>
          ))}
        </ul>
        {historyError.value !== null && (
          <p class={errorStyle} role="alert" data-testid="admin-history-error">
            {ADMIN_TEXTS.historyFailed}
          </p>
        )}
        {historyError.value !== null && rows.value.length === 0 && (
          <button
            type="button"
            class={secondaryButtonStyle}
            disabled={historyLoading.value}
            onClick={() => void loadHistory()}
            data-testid="admin-history-retry"
          >
            {ADMIN_TEXTS.historyRetry}
          </button>
        )}
        {historyNextBefore.value !== null && (
          <button
            type="button"
            class={secondaryButtonStyle}
            disabled={historyLoading.value}
            onClick={() => void loadOlderHistory()}
            data-testid="admin-history-older"
          >
            {historyLoading.value ? ADMIN_TEXTS.historyLoading : ADMIN_TEXTS.historyOlder}
          </button>
        )}
      </section>
    )
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const listStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
  margin: 0,
  padding: 0,
  listStyle: "none",
})

const entryStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xs,
  minHeight: ADMIN_TOUCH_TARGET,
  padding: spacing.md,
  background: "rgba(255, 255, 255, 0.04)",
  border: `0.0625rem solid ${colors.border}`,
  borderRadius: radius.md,
})

const entryTopStyle = css({
  display: "flex",
  flexWrap: "wrap",
  justifyContent: "space-between",
  gap: spacing.sm,
  fontSize: fontSize.sm,
  color: colors.textMuted,
})

const adminStyle = css({ fontFamily: "monospace", overflowWrap: "anywhere" })

const partsStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xxs,
  margin: 0,
  padding: 0,
  listStyle: "none",
})

const partStyle = (isGain: boolean) =>
  css({
    fontSize: fontSize.md,
    fontWeight: 800,
    color: isGain ? colors.success : colors.warning,
  })

const noteStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  color: colors.parchment,
  overflowWrap: "anywhere",
  whiteSpace: "pre-wrap",
})
