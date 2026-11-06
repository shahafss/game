import { computed, defineComponent, onUnmounted, ref } from "vue"
import { css, keyframes } from "@emotion/css"
import { AdminChangeForm } from "@/components/meta/AdminChangeForm"
import { AdminHistoryList } from "@/components/meta/AdminHistoryList"
import { ItemOptionGroups } from "@/components/meta/ItemOptionsList"
import {
  ADMIN_TOUCH_TARGET,
  errorStyle,
  headingStyle,
  noticeStyle,
  primaryButtonStyle,
  sectionStyle,
} from "@/components/meta/adminStyles"
import { inputStyle, labelStyle } from "@/components/meta/authFormStyles"
import { useAdmin } from "@/composables/useAdmin"
import { ADMIN_TEXTS, adminErrorText, adminSlotLabel, adminWornByText } from "@/data/adminMessages"
import { getHeroConfig } from "@/data/heroes.config"
import { getItemBase } from "@/data/items.catalog"
import { MATERIALS } from "@/data/materials.config"
import { RARITY_CONFIG } from "@/data/rarity.config"
import {
  colors,
  fontSize,
  radius,
  RUN_ELSEWHERE_OFFSET_VARIABLE,
  rarityPalette,
  spacing,
  transition,
  zIndex,
} from "@/styles/tokens"

const COPIED_NOTICE_MS = 1500

/**
 * The admin panel (feature 024, contracts/admin-ui.md): a full-screen layer opened from the Account
 * screen. Someone who is not an admin sees only "Admins only." Otherwise it holds the find field,
 * the player, the change form (`AdminChangeForm`) and the player's history (`AdminHistoryList`).
 */
export const AdminView = defineComponent({
  name: "AdminView",
  setup() {
    const {
      isAdmin,
      view,
      notFound,
      lastError,
      errorSource,
      notice,
      locked,
      busy,
      draft,
      find,
      closeAdminView,
      toggleRemoval,
    } = useAdmin()

    const query = ref("")
    const trimmedQuery = computed(() => query.value.trim())
    const canFind = computed(() => trimmedQuery.value !== "" && !busy.value && !locked.value)

    const submitFind = async (): Promise<void> => {
      if (!canFind.value) return
      await find(trimmedQuery.value)
    }

    // Tapping the id copies it. A missing or refusing clipboard is ignored: nothing to show.
    const copied = ref(false)
    let copiedTimer: ReturnType<typeof setTimeout> | null = null
    const copyId = async (accountId: string): Promise<void> => {
      try {
        // Without a clipboard nothing was copied, so nothing is announced.
        if (!navigator.clipboard) return
        await navigator.clipboard.writeText(accountId)
        copied.value = true
        if (copiedTimer !== null) clearTimeout(copiedTimer)
        copiedTimer = setTimeout(() => {
          copied.value = false
        }, COPIED_NOTICE_MS)
      } catch {
        copied.value = false
      }
    }
    onUnmounted(() => {
      if (copiedTimer !== null) clearTimeout(copiedTimer)
    })

    // A failed find shows next to the find field; a refused change shows in the change form.
    const errorText = computed(() =>
      lastError.value !== null && errorSource.value === "find"
        ? adminErrorText(lastError.value)
        : null
    )

    const materialRows = computed(() => {
      const counts = view.value?.materials
      if (!counts) return []
      return MATERIALS.map((material) => ({
        id: material.id,
        name: material.name,
        count: counts[material.id] ?? 0,
      }))
    })

    const itemRows = computed(() =>
      (view.value?.items ?? []).map((item) => ({
        item,
        name: getItemBase(item.baseId)?.displayName ?? item.baseId,
        slotLabel: adminSlotLabel(item.slot),
        rarityLabel: RARITY_CONFIG[item.rarity].label,
        palette: rarityPalette[item.rarity],
        wornBy:
          item.equippedHeroId === null
            ? null
            : adminWornByText(getHeroConfig(item.equippedHeroId)?.name ?? item.equippedHeroId),
        isAdminGrant: item.source === "admin",
        marked: draft.removeItemIds.includes(item.id),
      }))
    )

    // A tap marks an item for removal, or unmarks it; the draft ignores it while a change is sent.
    const canMark = computed(() => !locked.value && !busy.value)

    const renderHeader = () => (
      <div class={headerStyle}>
        <h2 class={titleStyle}>{ADMIN_TEXTS.title}</h2>
        <button
          type="button"
          class={closeButtonStyle}
          onClick={closeAdminView}
          data-testid="admin-close"
        >
          {ADMIN_TEXTS.closeLabel}
        </button>
      </div>
    )

    const renderFind = () => (
      <form
        class={sectionStyle}
        onSubmit={(event: Event) => {
          event.preventDefault()
          void submitFind()
        }}
      >
        <label class={labelStyle}>
          {ADMIN_TEXTS.queryLabel}
          <input
            class={inputStyle}
            type="text"
            autocomplete="off"
            autocapitalize="off"
            spellcheck={false}
            value={query.value}
            onInput={(event: Event) => {
              query.value = (event.target as HTMLInputElement).value
            }}
            data-testid="admin-query"
          />
        </label>
        <button
          type="button"
          class={primaryButtonStyle}
          disabled={!canFind.value}
          onClick={() => void submitFind()}
          data-testid="admin-find"
        >
          {busy.value ? ADMIN_TEXTS.finding : ADMIN_TEXTS.find}
        </button>
        {notFound.value && (
          <p class={noticeStyle} role="status" data-testid="admin-not-found">
            {ADMIN_TEXTS.notFound}
          </p>
        )}
        {errorText.value !== null && (
          <p class={errorStyle} role="alert" data-testid="admin-error">
            {errorText.value}
          </p>
        )}
      </form>
    )

    const renderPlayer = () => {
      const player = view.value
      if (player === null) return null
      return (
        <section class={sectionStyle} data-testid="admin-player">
          <button
            type="button"
            class={idButtonStyle}
            title={ADMIN_TEXTS.copyHint}
            onClick={() => void copyId(player.account.id)}
            data-testid="admin-player-id"
          >
            {player.account.id}
          </button>
          {copied.value && (
            <p class={noticeStyle} role="status">
              {ADMIN_TEXTS.copied}
            </p>
          )}
          {notice.value !== null && (
            <p class={appliedStyle} role="status" data-testid="admin-notice">
              {notice.value}
            </p>
          )}
          <p class={lineStyle} data-testid="admin-player-email">
            {player.account.email ?? ADMIN_TEXTS.guest}
          </p>
          <p class={lineStyle} data-testid="admin-player-gold">
            {ADMIN_TEXTS.goldLabel}: {player.gold}
          </p>
          <p class={lineStyle} data-testid="admin-player-diamonds">
            {ADMIN_TEXTS.diamondsLabel}: {player.diamonds}
          </p>
          <h3 class={headingStyle}>{ADMIN_TEXTS.materialsHeading}</h3>
          <ul class={listStyle}>
            {materialRows.value.map((row) => (
              <li key={row.id} class={rowStyle} data-testid={`admin-material-${row.id}`}>
                <span>{row.name}</span>
                <span class={countStyle}>{row.count}</span>
              </li>
            ))}
          </ul>
          <h3 class={headingStyle}>{ADMIN_TEXTS.itemsHeading}</h3>
          {itemRows.value.length === 0 ? (
            <p class={noticeStyle}>{ADMIN_TEXTS.noItems}</p>
          ) : (
            <ul class={listStyle}>
              {itemRows.value.map((row) => (
                <li
                  key={row.item.id}
                  class={itemRowStyle(row.marked, canMark.value)}
                  role="button"
                  tabindex={0}
                  aria-pressed={row.marked ? "true" : "false"}
                  onClick={() => toggleRemoval(row.item.id)}
                  onKeydown={(event: KeyboardEvent) => {
                    if (event.key !== "Enter" && event.key !== " ") return
                    event.preventDefault()
                    toggleRemoval(row.item.id)
                  }}
                  data-testid={`admin-item-${row.item.id}`}
                >
                  <div class={itemTopStyle}>
                    <span class={itemNameStyle}>{row.name}</span>
                    <span class={itemLevelStyle}>+{row.item.level}</span>
                  </div>
                  <div class={itemTagsStyle}>
                    <span>{row.slotLabel}</span>
                    <span class={rarityStyle(row.palette.fg, row.palette.bg)}>
                      {row.rarityLabel}
                    </span>
                    {row.isAdminGrant && (
                      <span class={adminTagStyle} data-testid="admin-tag">
                        {ADMIN_TEXTS.adminTag}
                      </span>
                    )}
                  </div>
                  {row.wornBy !== null && <p class={wornStyle}>{row.wornBy}</p>}
                  {row.marked && (
                    <p class={markedStyle} data-testid={`admin-item-${row.item.id}-marked`}>
                      {ADMIN_TEXTS.markedForRemoval}
                    </p>
                  )}
                  {row.marked && row.wornBy !== null && (
                    <p class={markedStyle}>{ADMIN_TEXTS.takenOff}</p>
                  )}
                  <ItemOptionGroups dropOptions={row.item.dropOptions} options={row.item.options} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )
    }

    return () => (
      <div class={overlayStyle} data-testid="admin-view">
        <div class={scrollStyle}>
          <div class={panelStyle}>
            {renderHeader()}
            {!isAdmin.value ? (
              <p class={noticeStyle} role="alert" data-testid="admin-denied">
                {ADMIN_TEXTS.adminsOnly}
              </p>
            ) : (
              <>
                {renderFind()}
                {!notFound.value && renderPlayer()}
                {!notFound.value && view.value !== null && <AdminChangeForm />}
                {!notFound.value && view.value !== null && <AdminHistoryList />}
              </>
            )}
          </div>
        </div>
      </div>
    )
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const openAnimation = keyframes({
  from: { opacity: 0, transform: "translate3d(0, 1.5rem, 0)" },
  to: { opacity: 1, transform: "translate3d(0, 0, 0)" },
})

const overlayStyle = css({
  position: "fixed",
  inset: 0,
  // Pushed down by the run-elsewhere banner while it shows
  top: `var(${RUN_ELSEWHERE_OFFSET_VARIABLE}, 0px)`,
  zIndex: zIndex.account,
  background: colors.bg,
  transform: "translateZ(0)",
  animation: `${openAnimation} ${transition.base}`,
  "@media (prefers-reduced-motion: reduce)": { animation: "none" },
})

// The overlay itself never scrolls: the confirm dialog is fixed to it and stays in view.
const scrollStyle = css({
  height: "100%",
  padding: spacing.lg,
  boxSizing: "border-box",
  overflowY: "auto",
})

const appliedStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  fontWeight: 800,
  color: colors.success,
})

const panelStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.lg,
  width: "100%",
  maxWidth: "26rem",
  margin: "0 auto",
})

const headerStyle = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: spacing.md,
})

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xl,
  fontWeight: 900,
  color: colors.gold,
  letterSpacing: "0.1em",
  textTransform: "uppercase",
})

const lineStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  color: colors.parchment,
  overflowWrap: "anywhere",
})

const listStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
  margin: 0,
  padding: 0,
  listStyle: "none",
})

const rowStyle = css({
  display: "flex",
  justifyContent: "space-between",
  gap: spacing.md,
  fontSize: fontSize.md,
  color: colors.parchment,
})

const countStyle = css({ fontWeight: 800, color: colors.text })

const itemRowStyle = (marked: boolean, tappable: boolean) =>
  css({
    display: "flex",
    flexDirection: "column",
    gap: spacing.xs,
    minHeight: ADMIN_TOUCH_TARGET,
    padding: spacing.md,
    background: marked ? "rgba(255, 120, 80, 0.12)" : "rgba(255, 255, 255, 0.04)",
    border: `0.0625rem solid ${marked ? colors.warning : colors.border}`,
    borderRadius: radius.md,
    cursor: tappable ? "pointer" : "default",
  })

const markedStyle = css({ margin: 0, fontSize: fontSize.sm, fontWeight: 800, color: colors.warning })

const itemTopStyle = css({
  display: "flex",
  justifyContent: "space-between",
  gap: spacing.md,
})

const itemNameStyle = css({ fontWeight: 800, color: colors.text, overflowWrap: "anywhere" })

const itemLevelStyle = css({ fontWeight: 800, color: colors.gold })

const itemTagsStyle = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: spacing.sm,
  fontSize: fontSize.sm,
  color: colors.textMuted,
})

const rarityStyle = (fg: string, bg: string) =>
  css({
    padding: `${spacing.xxs} ${spacing.sm}`,
    fontWeight: 800,
    color: fg,
    background: bg,
    borderRadius: radius.sm,
  })

const adminTagStyle = css({
  padding: `${spacing.xxs} ${spacing.sm}`,
  fontWeight: 800,
  color: colors.bg,
  background: colors.accent,
  borderRadius: radius.sm,
})

const wornStyle = css({ margin: 0, fontSize: fontSize.sm, color: colors.diamond })

const idButtonStyle = css({
  minHeight: ADMIN_TOUCH_TARGET,
  padding: `${spacing.sm} ${spacing.md}`,
  fontSize: fontSize.sm,
  fontFamily: "monospace",
  textAlign: "left",
  color: colors.text,
  background: "rgba(255, 255, 255, 0.06)",
  border: `0.0625rem dashed ${colors.borderStrong}`,
  borderRadius: radius.md,
  overflowWrap: "anywhere",
  cursor: "pointer",
})

const closeButtonStyle = css({
  minWidth: "5rem",
  minHeight: ADMIN_TOUCH_TARGET,
  padding: `${spacing.sm} ${spacing.lg}`,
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
