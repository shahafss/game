import { computed, defineComponent, ref } from "vue"
import type { PropType } from "vue"
import { css } from "@emotion/css"
import { inputStyle } from "@/components/meta/authFormStyles"
import {
  ADMIN_TOUCH_TARGET,
  errorStyle,
  headingStyle,
  primaryButtonStyle,
  secondaryButtonStyle,
  sectionStyle,
} from "@/components/meta/adminStyles"
import { useAdmin } from "@/composables/useAdmin"
import { useAuth } from "@/composables/useAuth"
import {
  ADMIN_CURRENCIES,
  ADMIN_MAX_AMOUNT,
  ADMIN_MAX_COPIES,
  ADMIN_MAX_GRANT_LINES,
  ADMIN_NOTE_MAX_LENGTH,
} from "@/data/admin.config"
import {
  ADMIN_TEXTS,
  adminAmountPlaceholder,
  adminCurrencyName,
  adminCurrencyPartText,
  adminErrorText,
  adminGrantPartText,
  adminNoteCounterText,
  adminRemovalPartText,
  adminSlotLabel,
} from "@/data/adminMessages"
import { listItemBasesBySlot } from "@/data/items.catalog"
import { RARITY_CONFIG } from "@/data/rarity.config"
import { colors, fontSize, radius, spacing, transition, zIndex } from "@/styles/tokens"
import { EQUIP_SLOTS, MAX_ITEM_LEVEL, MIN_ITEM_LEVEL, RARITIES } from "@/types/item"
import type { EquipSlot, Rarity } from "@/types/item"

/** One line of the confirm step; `gain` colours it as something the player receives. */
export interface AdminConfirmPart {
  key: string
  text: string
  gain: boolean
}

const LEVELS = Array.from(
  { length: MAX_ITEM_LEVEL - MIN_ITEM_LEVEL + 1 },
  (_value, offset) => MIN_ITEM_LEVEL + offset
)
const COPIES = Array.from({ length: ADMIN_MAX_COPIES }, (_value, offset) => offset + 1)

/**
 * The confirm step (contracts/admin-ui.md "Layout" 5): every part of the change and the reason,
 * then Apply or Back. It fills the screen (`position: fixed` inside the non-scrolling overlay of
 * `AdminView`), so it is visible wherever the panel is scrolled.
 */
export const AdminConfirmDialog = defineComponent({
  name: "AdminConfirmDialog",
  props: {
    parts: { type: Array as PropType<AdminConfirmPart[]>, required: true },
    note: { type: String, required: true },
    busy: { type: Boolean, default: false },
  },
  emits: ["back", "apply"],
  setup(props, { emit }) {
    return () => (
      <div class={backdropStyle} data-testid="admin-confirm" role="alertdialog">
        <div class={dialogStyle}>
          <p class={dialogTitleStyle}>{ADMIN_TEXTS.confirmTitle}</p>
          <ul class={partsStyle}>
            {props.parts.map((part) => (
              <li key={part.key} class={partStyle(part.gain)}>
                {part.text}
              </li>
            ))}
          </ul>
          <p class={reasonLabelStyle}>{ADMIN_TEXTS.confirmReason}</p>
          <p class={reasonStyle} data-testid="admin-confirm-note">
            {props.note}
          </p>
          <button
            type="button"
            class={secondaryButtonStyle}
            disabled={props.busy}
            onClick={() => emit("back")}
            data-testid="admin-back"
          >
            {ADMIN_TEXTS.back}
          </button>
          <button
            type="button"
            class={primaryButtonStyle}
            disabled={props.busy}
            onClick={() => emit("apply")}
            data-testid="admin-apply"
          >
            {props.busy ? ADMIN_TEXTS.applying : ADMIN_TEXTS.apply}
          </button>
        </div>
      </div>
    )
  },
})

/**
 * The change section (contracts/admin-ui.md "Layout" 4): a Grant/Remove switch and an amount per
 * currency, the reason, and Review. After an answer that may have been lost the whole form is
 * locked and only "Apply again" and "Discard" are offered.
 */
export const AdminChangeForm = defineComponent({
  name: "AdminChangeForm",
  setup() {
    const {
      draft,
      locked,
      busy,
      request,
      canReview,
      invalidCurrencies,
      noteLength,
      lastError,
      errorSource,
      view,
      setCurrencyAmount,
      setCurrencyDirection,
      setNote,
      addGrant,
      removeGrant,
      applyChange,
      discardDraft,
    } = useAdmin()
    const { account } = useAuth()

    const confirming = ref(false)

    const ownAccountId = (): string | null => account.value?.id ?? null

    // Nothing in the draft can change while a change is being sent or waits for a retry, so a
    // retried request id never carries another body (research R12).
    const frozen = computed(() => locked.value || busy.value)

    // The grant picker. It only builds a line; the draft holds the lines.
    const slot = ref<EquipSlot>("weapon")
    const pickedBaseId = ref("")
    const rarity = ref<Rarity>("common")
    const level = ref(MIN_ITEM_LEVEL)
    const copies = ref(1)
    const slotItems = computed(() => listItemBasesBySlot(slot.value))
    // The picked item, or the first of the slot when the slot changed under it.
    const baseId = computed(() =>
      slotItems.value.some((base) => base.baseId === pickedBaseId.value)
        ? pickedBaseId.value
        : (slotItems.value[0]?.baseId ?? "")
    )
    const canAddLine = computed(
      () =>
        !frozen.value && baseId.value !== "" && draft.grants.length < ADMIN_MAX_GRANT_LINES
    )
    const handleAddLine = (): void => {
      if (!canAddLine.value) return
      addGrant({ baseId: baseId.value, rarity: rarity.value, level: level.value, copies: copies.value })
    }

    const markedItems = computed(() =>
      draft.removeItemIds.flatMap((itemId) => {
        const item = view.value?.items.find((candidate) => candidate.id === itemId)
        return item ? [item] : []
      })
    )

    // Every part of the change in display order, for the confirm step.
    const confirmParts = computed<AdminConfirmPart[]>(() => [
      ...(request.value?.currencies ?? []).map((change) => ({
        key: `currency-${change.currency}`,
        text: adminCurrencyPartText(change),
        gain: change.direction === "grant",
      })),
      ...(request.value?.grantItems ?? []).map((grant, index) => ({
        key: `grant-${index}`,
        text: adminGrantPartText(grant),
        gain: true,
      })),
      ...markedItems.value.map((item) => ({
        key: `remove-${item.id}`,
        text: adminRemovalPartText(item),
        gain: false,
      })),
    ])

    const currencyRows = computed(() =>
      ADMIN_CURRENCIES.map((currency) => ({
        currency,
        name: adminCurrencyName(currency),
        direction: draft.currencies[currency].direction,
        amount: draft.currencies[currency].amount,
        placeholder: adminAmountPlaceholder(ADMIN_MAX_AMOUNT[currency]),
        invalid: invalidCurrencies.value.includes(currency),
      }))
    )

    const noteTooLong = computed(() => noteLength.value > ADMIN_NOTE_MAX_LENGTH)

    // A refusal of the change shows here; a failed find shows in the find section.
    const refusalText = computed(() =>
      lastError.value !== null && errorSource.value === "apply" && !locked.value
        ? adminErrorText(lastError.value)
        : null
    )

    const handleApply = async (): Promise<void> => {
      await applyChange(ownAccountId())
      // Every answer ends the confirm step: a success clears the draft, a refusal shows its text
      // and a lost answer shows the retry buttons.
      confirming.value = false
    }

    const handleApplyAgain = async (): Promise<void> => {
      await applyChange(ownAccountId())
    }

    const renderCurrencyRow = (row: (typeof currencyRows.value)[number]) => (
      <div
        key={row.currency}
        class={currencyRowStyle}
        data-testid={`admin-currency-${row.currency}`}
      >
        <span class={currencyNameStyle}>{row.name}</span>
        <button
          type="button"
          class={directionStyle(row.direction === "grant")}
          disabled={frozen.value}
          onClick={() =>
            setCurrencyDirection(row.currency, row.direction === "grant" ? "remove" : "grant")
          }
          data-testid={`admin-currency-${row.currency}-direction`}
        >
          {row.direction === "grant" ? ADMIN_TEXTS.grant : ADMIN_TEXTS.remove}
        </button>
        <input
          class={[inputStyle, amountStyle, row.invalid && invalidStyle]}
          type="text"
          inputmode="numeric"
          autocomplete="off"
          placeholder={row.placeholder}
          aria-label={`${row.name} amount`}
          aria-invalid={row.invalid ? "true" : "false"}
          disabled={frozen.value}
          value={row.amount}
          onInput={(event: Event) =>
            setCurrencyAmount(row.currency, (event.target as HTMLInputElement).value)
          }
          data-testid={`admin-currency-${row.currency}-amount`}
        />
      </div>
    )

    const renderPicker = (
      name: string,
      label: string,
      value: string | number,
      options: { value: string | number; label: string }[],
      onPick: (picked: string) => void
    ) => (
      <label class={pickerLabelStyle}>
        {label}
        <select
          class={[inputStyle, pickerStyle]}
          disabled={frozen.value}
          value={value}
          onChange={(event: Event) => onPick((event.target as HTMLSelectElement).value)}
          data-testid={`admin-grant-${name}`}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    )

    const renderGrant = () => (
      <div class={subsectionStyle} data-testid="admin-grant">
        <h4 class={subheadingStyle}>{ADMIN_TEXTS.grantHeading}</h4>
        {renderPicker(
          "slot",
          ADMIN_TEXTS.slotLabel,
          slot.value,
          EQUIP_SLOTS.map((equipSlot) => ({ value: equipSlot, label: adminSlotLabel(equipSlot) })),
          (picked) => {
            slot.value = picked as EquipSlot
          }
        )}
        {renderPicker(
          "item",
          ADMIN_TEXTS.itemLabel,
          baseId.value,
          slotItems.value.map((base) => ({ value: base.baseId, label: base.displayName })),
          (picked) => {
            pickedBaseId.value = picked
          }
        )}
        <div class={pickerRowStyle}>
          {renderPicker(
            "rarity",
            ADMIN_TEXTS.rarityLabel,
            rarity.value,
            RARITIES.map((entry) => ({ value: entry, label: RARITY_CONFIG[entry].label })),
            (picked) => {
              rarity.value = picked as Rarity
            }
          )}
          {renderPicker(
            "level",
            ADMIN_TEXTS.levelLabel,
            level.value,
            LEVELS.map((entry) => ({ value: entry, label: String(entry) })),
            (picked) => {
              level.value = Number(picked)
            }
          )}
          {renderPicker(
            "copies",
            ADMIN_TEXTS.copiesLabel,
            copies.value,
            COPIES.map((entry) => ({ value: entry, label: String(entry) })),
            (picked) => {
              copies.value = Number(picked)
            }
          )}
        </div>
        <button
          type="button"
          class={secondaryButtonStyle}
          disabled={!canAddLine.value}
          onClick={handleAddLine}
          data-testid="admin-grant-add"
        >
          {ADMIN_TEXTS.add}
        </button>
        {draft.grants.length === 0 ? (
          <p class={hintStyle}>{ADMIN_TEXTS.noGrantLines}</p>
        ) : (
          <ul class={partsStyle}>
            {draft.grants.map((grant, index) => (
              <li
                key={`${index}-${grant.baseId}-${grant.rarity}-${grant.level}-${grant.copies}`}
                class={lineRowStyle}
                data-testid={`admin-grant-line-${index}`}
              >
                <span class={partStyle(true)}>{adminGrantPartText(grant)}</span>
                <button
                  type="button"
                  class={lineRemoveStyle}
                  disabled={frozen.value}
                  onClick={() => removeGrant(index)}
                  data-testid={`admin-grant-line-${index}-remove`}
                >
                  {ADMIN_TEXTS.removeLine}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    )

    const renderRemovals = () => (
      <div class={subsectionStyle} data-testid="admin-removals">
        <h4 class={subheadingStyle}>{ADMIN_TEXTS.removeItemsHeading}</h4>
        {markedItems.value.length === 0 ? (
          <p class={hintStyle}>{ADMIN_TEXTS.removeItemsHint}</p>
        ) : (
          <ul class={partsStyle}>
            {markedItems.value.map((item) => (
              <li key={item.id} class={partStyle(false)}>
                {adminRemovalPartText(item)}
              </li>
            ))}
          </ul>
        )}
      </div>
    )

    return () => (
      <section class={sectionStyle} data-testid="admin-change">
        <h3 class={headingStyle}>{ADMIN_TEXTS.changeHeading}</h3>
        {currencyRows.value.map(renderCurrencyRow)}
        {renderGrant()}
        {renderRemovals()}
        <label class={noteLabelStyle}>
          {ADMIN_TEXTS.noteLabel}
          <textarea
            class={[inputStyle, noteFieldStyle]}
            rows={3}
            placeholder={ADMIN_TEXTS.notePlaceholder}
            disabled={frozen.value}
            value={draft.note}
            onInput={(event: Event) => setNote((event.target as HTMLTextAreaElement).value)}
            data-testid="admin-note"
          />
          <span class={counterStyle(noteTooLong.value)} data-testid="admin-note-count">
            {adminNoteCounterText(noteLength.value, ADMIN_NOTE_MAX_LENGTH)}
          </span>
        </label>
        {refusalText.value !== null && (
          <p class={errorStyle} role="alert" data-testid="admin-error">
            {refusalText.value}
          </p>
        )}
        {locked.value ? (
          <div class={lostStyle} data-testid="admin-lost">
            <p class={errorStyle} role="alert">
              {ADMIN_TEXTS.noAnswer}
            </p>
            <button
              type="button"
              class={primaryButtonStyle}
              disabled={busy.value}
              onClick={() => void handleApplyAgain()}
              data-testid="admin-apply-again"
            >
              {busy.value ? ADMIN_TEXTS.applying : ADMIN_TEXTS.applyAgain}
            </button>
            <button
              type="button"
              class={secondaryButtonStyle}
              disabled={busy.value}
              onClick={discardDraft}
              data-testid="admin-discard"
            >
              {ADMIN_TEXTS.discard}
            </button>
          </div>
        ) : null}
        <button
          type="button"
          class={primaryButtonStyle}
          disabled={!canReview.value}
          onClick={() => {
            confirming.value = true
          }}
          data-testid="admin-review"
        >
          {ADMIN_TEXTS.review}
        </button>
        {confirming.value && request.value !== null && !locked.value && (
          <AdminConfirmDialog
            parts={confirmParts.value}
            note={request.value.note}
            busy={busy.value}
            onBack={() => {
              confirming.value = false
            }}
            onApply={() => void handleApply()}
          />
        )}
      </section>
    )
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const currencyRowStyle = css({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) 5.5rem 6.5rem",
  alignItems: "center",
  gap: spacing.sm,
})

const currencyNameStyle = css({
  fontSize: fontSize.md,
  color: colors.parchment,
  overflowWrap: "anywhere",
})

const directionStyle = (isGrant: boolean) =>
  css({
    minHeight: ADMIN_TOUCH_TARGET,
    padding: `${spacing.sm} ${spacing.sm}`,
    fontSize: fontSize.md,
    fontWeight: 800,
    color: isGrant ? colors.success : colors.warning,
    background: "rgba(255, 255, 255, 0.06)",
    border: `0.125rem solid ${isGrant ? colors.success : colors.warning}`,
    borderRadius: radius.lg,
    cursor: "pointer",
    transition: `transform ${transition.fast}`,
    "&:active": { transform: "scale(0.98)" },
    "&:disabled": { opacity: 0.6, cursor: "default" },
  })

const amountStyle = css({
  width: "100%",
  minHeight: ADMIN_TOUCH_TARGET,
  "&:disabled": { opacity: 0.6 },
})

const invalidStyle = css({ borderColor: colors.warning })

const noteLabelStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xs,
  fontSize: fontSize.md,
  fontWeight: 700,
  color: colors.parchment,
})

const noteFieldStyle = css({
  resize: "vertical",
  fontFamily: "inherit",
  "&:disabled": { opacity: 0.6 },
})

const counterStyle = (tooLong: boolean) =>
  css({
    alignSelf: "flex-end",
    fontSize: fontSize.sm,
    fontWeight: 600,
    color: tooLong ? colors.warning : colors.textMuted,
  })

const subsectionStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
  paddingTop: spacing.md,
  borderTop: `0.0625rem solid ${colors.border}`,
})

const subheadingStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  fontWeight: 800,
  color: colors.parchment,
})

const hintStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  color: colors.textMuted,
})

const pickerLabelStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xs,
  minWidth: 0,
  flex: 1,
  fontSize: fontSize.sm,
  fontWeight: 700,
  color: colors.parchment,
})

const pickerStyle = css({
  width: "100%",
  minHeight: ADMIN_TOUCH_TARGET,
  "&:disabled": { opacity: 0.6 },
})

const pickerRowStyle = css({
  display: "flex",
  gap: spacing.sm,
})

const lineRowStyle = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: spacing.sm,
})

const lineRemoveStyle = css({
  flexShrink: 0,
  minHeight: ADMIN_TOUCH_TARGET,
  padding: `${spacing.sm} ${spacing.md}`,
  fontSize: fontSize.md,
  fontWeight: 800,
  color: colors.parchment,
  background: "rgba(255, 255, 255, 0.06)",
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.lg,
  cursor: "pointer",
  "&:disabled": { opacity: 0.6, cursor: "default" },
})

const lostStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
})

const backdropStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.account,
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

const dialogTitleStyle = css({
  margin: 0,
  fontSize: fontSize.lg,
  fontWeight: 800,
  color: colors.gold,
})

const partsStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xs,
  margin: 0,
  padding: 0,
  listStyle: "none",
})

const partStyle = (isGrant: boolean) =>
  css({
    fontSize: fontSize.md,
    fontWeight: 800,
    color: isGrant ? colors.success : colors.warning,
  })

const reasonLabelStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  fontWeight: 700,
  color: colors.textMuted,
  textTransform: "uppercase",
  letterSpacing: "0.06em",
})

const reasonStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  lineHeight: 1.5,
  color: colors.parchment,
  overflowWrap: "anywhere",
  whiteSpace: "pre-wrap",
})
